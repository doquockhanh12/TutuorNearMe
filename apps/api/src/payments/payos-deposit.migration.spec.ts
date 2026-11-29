import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { STAGING_PROJECT } from './sandbox-provider.js';

const migration = (name: string) => readFileSync(new URL(`../../../../supabase/migrations/${name}`, import.meta.url), 'utf8');
const section = (source: string, start: string, end: string) => source.slice(source.indexOf(start), source.indexOf(end));
const actor = '00000000-0000-4000-8000-000000000001';
const operation = '00000000-0000-4000-8000-000000000002';
const link = 'a'.repeat(32);
const project = 'x'.repeat(20);

// Real migration excerpts, wallet SQL and posting trigger run against a disposable local database.
describe('payOS escrow admission and deposit posting SQL', () => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      CREATE TABLE public.users(id uuid PRIMARY KEY, role text, status text, identity_verification_status text);
      CREATE TABLE public.account_restrictions(user_id uuid, lifted_at timestamptz, starts_at timestamptz, ends_at timestamptz, restriction_type text);
      CREATE TABLE public.audit_logs(actor_user_id uuid, action text, entity_type text, entity_id uuid, metadata jsonb);
      CREATE TABLE public.escrows(id uuid PRIMARY KEY);
      INSERT INTO public.users VALUES ('${actor}', 'learner', 'active', 'verified');
    `);
    const base = migration('20261006043000_tutornearme_schema.sql');
    await db.exec(section(base, 'create table public.financial_accounts (', 'create table public.escrows ('));
    const finance = migration('20261007182000_database_v3_finance_hardening.sql');
    await db.exec(section(finance, 'create table public.payment_provider_events (', 'alter table public.payout_requests'));
    const exact = migration('20261127092623_exact_vnd_ledger.sql');
    await db.exec(section(exact, 'ALTER TABLE public.ledger_entries', 'CREATE OR REPLACE FUNCTION tnm_private.wallet_sandbox_post('));
    for (const file of [
      '20261026161339_payos_wallet_topups.sql',
      '20261026161848_payos_receipt_retry_fairness.sql',
      '20261026162735_payos_close_credited_receipts.sql',
      '20261026171104_payos_late_payment_reconciliation.sql',
      '20261129135000_payos_deposit_runtime.sql',
    ]) {
      await db.exec(migration(file));
    }
    await db.query("SELECT set_config('tnm.actor_user_id', $1, false)", [actor]);
  }, 60000);

  afterAll(async () => { await db?.close(); });

  it('requires explicit capability and blocks copied Staging wallet data', async () => {
    await expect(db.query('SELECT tnm_private.payos_assert_deposit_runtime($1)', [project])).rejects.toMatchObject({ code: 'TP005' });
    await expect(db.query('INSERT INTO tnm_private.payos_runtime_settings(project_ref) VALUES ($1)', [STAGING_PROJECT])).rejects.toMatchObject({ code: '23514' });
    await db.query('INSERT INTO tnm_private.payos_runtime_settings(project_ref, deposits_enabled) VALUES ($1, true)', [project]);
    await expect(db.query('SELECT tnm_private.payos_assert_deposit_runtime($1)', [project])).resolves.toBeDefined();
    await expect(db.query('SELECT tnm_private.payos_assert_deposit_admission($1)', [project])).rejects.toMatchObject({ code: 'TP005' });
    await db.exec('UPDATE tnm_private.payos_runtime_settings SET real_class_funding_ready = true, external_payout_ready = true');
    await expect(db.query('SELECT tnm_private.payos_assert_deposit_admission($1)', [project])).resolves.toBeDefined();
    await db.exec('CREATE TABLE tnm_private.wallet_sandbox_config(id int)');
    await expect(db.query('SELECT tnm_private.payos_assert_deposit_runtime($1)', [project])).rejects.toMatchObject({ code: 'TP005' });
    await db.exec('DROP TABLE tnm_private.wallet_sandbox_config');
    const rights = await db.query("SELECT has_table_privilege('tnm_backend', 'tnm_private.payos_runtime_settings', 'INSERT, UPDATE') AS granted");
    expect(rights.rows).toEqual([{ granted: false }]);
  });

  it('keeps the same order and receipt on replay and credits a single balanced posting', async () => {
    type Intent = { id: string; orderCode: string; status: string; ledgerTransactionId: string | null;
      createdAt: string; expiresAt: string; checkoutState: string; checkoutUrl: string | null };
    const prepare = () => db.query<{ result: Intent }>(
      "SELECT tnm_private.payos_topup_prepare($1, $2, '10000', 'VND') AS result", [actor, operation]);
    const intent = (await prepare()).rows[0].result;
    expect((await prepare()).rows[0].result).toMatchObject({ id: intent.id, orderCode: intent.orderCode, status: 'created' });
    expect(Date.parse(intent.expiresAt) / 1000 - Math.floor(Date.parse(intent.createdAt) / 1000)).toBe(15 * 60);
    await expect(db.query("SELECT tnm_private.payos_topup_prepare($1, $2, '11000', 'VND')", [actor, operation]))
      .rejects.toMatchObject({ code: 'TP004' });
    const claim = () => db.query('SELECT tnm_private.payos_topup_checkout_claim($1, $2, $3) AS acquired', [project, actor, intent.id]);
    expect((await claim()).rows).toEqual([{ acquired: true }]);
    expect((await claim()).rows).toEqual([{ acquired: false }]);
    await db.query("SELECT tnm_private.payos_topup_lookup_observe($1, $2, $3, $4, 'UNDERPAID', '10000')", [project, intent.id, intent.orderCode, link]);
    expect((await prepare()).rows[0].result).toMatchObject({ checkoutState: 'available' });
    await db.query("SELECT tnm_private.payos_topup_lookup_observe($1, $2, $3, $4, 'CANCELLED', '10000')", [project, intent.id, intent.orderCode, link]);
    expect((await prepare()).rows[0].result).toMatchObject({ id: intent.id, checkoutState: 'closed', checkoutUrl: null });
    await db.query("SELECT tnm_private.payos_topup_lookup_observe($1, $2, $3, $4, 'PENDING', '10000')", [project, intent.id, intent.orderCode, link]);
    expect((await prepare()).rows[0].result).toMatchObject({ id: intent.id, checkoutState: 'closed', checkoutUrl: null, providerStatus: 'CANCELLED' });
    await db.query("UPDATE public.payment_intents SET expires_at = clock_timestamp() - interval '1 second' WHERE id = $1", [intent.id]);
    expect((await prepare()).rows[0].result).toMatchObject({ id: intent.id, checkoutState: 'closed', checkoutUrl: null });
    expect((await claim()).rows).toEqual([{ acquired: false }]);

    type Receipt = { eventId: string };
    const record = () => db.query<{ result: Receipt }>(
      "SELECT tnm_private.payos_topup_event($1, $2, 'bank-fixture', '10000', $3) AS result", [intent.orderCode, link, '0'.repeat(64)]);
    const receipt = (await record()).rows[0].result;
    expect((await record()).rows[0].result).toMatchObject(receipt);
    const post = (status: string, totalPaid: string) => db.query<{ result: Intent }>(
      "SELECT tnm_private.payos_topup_post($1, $2, $3, $4, '10000', $5, '10000') AS result",
      [receipt.eventId, status, link, intent.orderCode, totalPaid],
    );
    const journal = () => db.query(`
      SELECT a.account_type, e.amount_minor::text AS delta, t.reference_id::text AS reference
      FROM public.ledger_entries e JOIN public.ledger_transactions t ON t.id = e.transaction_id
      JOIN public.financial_accounts a ON a.id = e.financial_account_id
      WHERE t.status = 'posted' ORDER BY a.account_type
    `);
    expect((await post('UNDERPAID', '9000')).rows[0].result).toMatchObject({ status: 'pending', ledgerTransactionId: null });
    expect((await journal()).rows).toEqual([]);
    const posted = (await post('PAID', '10000')).rows[0].result;
    expect(posted).toMatchObject({ status: 'succeeded', ledgerTransactionId: expect.any(String) });
    expect((await post('PAID', '10000')).rows[0].result).toMatchObject({ ledgerTransactionId: posted.ledgerTransactionId });
    expect((await journal()).rows).toEqual([
      { account_type: 'payment_clearing', delta: '-10000', reference: intent.id },
      { account_type: 'user_available', delta: '10000', reference: intent.id },
    ]);
  });
});
