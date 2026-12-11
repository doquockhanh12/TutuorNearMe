import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { ConfigService } from '@nestjs/config';
import { PayOS, type Webhook } from '@payos/node';
import { describe, expect, it, vi } from 'vitest';
import { PaymentsController } from '../../src/payments/payments.controller.js';
import { PayosProvider } from '../../src/payments/payos-provider.js';
import { PayosTopupService } from '../../src/payments/payos-topup.service.js';

const migration = (name: string) =>
  readFileSync(new URL(`../../../../supabase/migrations/${name}`, import.meta.url), 'utf8');
const section = (source: string, start: string, end: string) =>
  source.slice(source.indexOf(start), source.indexOf(end));

const actor = '00000000-0000-4000-8000-000000000001';
const operation = '00000000-0000-4000-8000-000000000002';
const project = 'x'.repeat(20);
const checksumKey = 'fixture-checksum-key';
const link = 'a'.repeat(32);

// Synthetic config values only; network fetch is forbidden and no external URL is contacted.
const createConfig = () => new ConfigService({
  PAYOS_DEPOSITS_ENABLED: 'true',
  PAYOS_PROJECT_REF: project,
  NODE_ENV: 'production',
  SUPABASE_URL: `https://${project}.supabase.co`,
  DATABASE_URL: `postgres://tnm_backend.${project}:unused@aws-test.pooler.supabase.com:6543/postgres?sslmode=verify-full`,
  PAYOS_CLIENT_ID: 'fixture-client-ident',
  PAYOS_API_KEY: 'fixture-api-key-unused',
  PAYOS_CHECKSUM_KEY: checksumKey,
  PAYOS_RETURN_URL: 'https://test.invalid/learner/wallet',
  PAYOS_TUTOR_RETURN_URL: '',
});

type QueryExecutor = {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; affectedRows?: number }>;
};
type TaggedSql = TemplateStringsArray | { strings: readonly string[]; values: readonly unknown[] };
type Intent = { id: string; orderCode: string; status: string; ledgerTransactionId: string | null };
type Receipt = { eventId: string } & Record<string, unknown>;

const isSqlObject = (v: TaggedSql): v is { strings: readonly string[]; values: readonly unknown[] } =>
  !Array.isArray(v);
const normalizeParam = (value: unknown) => {
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'number' && Number.isInteger(value) && Math.abs(value) > 2_147_483_647) {
    return String(value);
  }
  return value;
};
const compileTaggedSql = (input: TaggedSql, rest: unknown[]) => {
  const strings = isSqlObject(input) ? input.strings : input;
  const values = (isSqlObject(input) ? [...input.values] : rest).map(normalizeParam);
  const sql = strings.reduce((acc, part, idx) => (idx === 0 ? part : `${acc}$${idx}${part}`), '');
  return { sql, values };
};

const createPglitePrismaAdapter = (db: PGlite, receipts: Receipt[]) => {
  const makeQueryRaw = (executor: QueryExecutor) => async (input: TaggedSql, ...rest: unknown[]) => {
    const { sql, values } = compileTaggedSql(input, rest);
    const result = await executor.query(sql, values);
    for (const row of result.rows as Array<{ data?: { eventId?: unknown } }>) {
      if (row.data && typeof row.data.eventId === 'string') receipts.push(row.data as Receipt);
    }
    return result.rows;
  };
  const makeExecuteRaw = (executor: QueryExecutor) => async (input: TaggedSql, ...rest: unknown[]) => {
    const { sql, values } = compileTaggedSql(input, rest);
    const result = await executor.query(sql, values);
    return result.affectedRows ?? 0;
  };
  return {
    $transaction: async <T>(
      fn: (tx: { $queryRaw: ReturnType<typeof makeQueryRaw>; $executeRaw: ReturnType<typeof makeExecuteRaw> }) => Promise<T>,
    ): Promise<T> => db.transaction((tx) => fn({ $queryRaw: makeQueryRaw(tx), $executeRaw: makeExecuteRaw(tx) })),
    $queryRaw: makeQueryRaw(db),
    $executeRaw: makeExecuteRaw(db),
  };
};

const setupIsolatedDb = async () => {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE tnm_backend;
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
  await db.query('INSERT INTO tnm_private.payos_runtime_settings(project_ref, deposits_enabled) VALUES ($1, true)', [project]);
  await db.exec('UPDATE tnm_private.payos_runtime_settings SET real_class_funding_ready = true, external_payout_ready = true');
  return db;
};

describe('V4.3 S4 PayOS webhook controller-to-PGlite isolated flow', () => {
  // Local in-process simulator only: no real worker lookup, no network, no external PayOS calls.
  it('rejects bad signature, deduplicates signed webhook receipt, and posts one balanced journal only after exact SQL reconciliation', async () => {
    const forbiddenFetch = vi.fn(() => {
      throw new Error('Network fetch is forbidden in isolated S4 PayOS webhook test');
    });
    vi.stubGlobal('fetch', forbiddenFetch);
    let db: PGlite | undefined;
    try {
      db = await setupIsolatedDb();
      const receipts: Receipt[] = [];
      const provider = new PayosProvider(createConfig());
      const topupService = new PayosTopupService(createPglitePrismaAdapter(db, receipts) as never, provider);
      const controller = new PaymentsController({} as never, topupService);
      const sdk = new PayOS({ clientId: 'unused', apiKey: 'unused', checksumKey, logLevel: 'off' });

      const intent = (await db.query<{ result: Intent }>(
        "SELECT tnm_private.payos_topup_prepare($1, $2, '10000', 'VND') AS result",
        [actor, operation],
      )).rows[0].result;
      await db.query('SELECT tnm_private.payos_topup_checkout_claim($1, $2, $3)', [project, actor, intent.id]);
      await db.query(
        "SELECT tnm_private.payos_topup_lookup_observe($1, $2, $3, $4, 'PENDING', '10000')",
        [project, intent.id, intent.orderCode, link],
      );

      const data: Webhook['data'] = {
        orderCode: Number(intent.orderCode), amount: 10000, paymentLinkId: link,
        reference: 'fixture-bank-reference', code: '00', currency: 'VND', desc: 'OK',
        description: 'fixture', accountNumber: '0000', transactionDateTime: '2026-11-29 10:00:00',
      };
      const signature = await sdk.crypto.createSignatureFromObj(data, checksumKey);
      const validEvent: Webhook = { code: '00', desc: 'OK', success: true, data, signature: signature ?? '' };
      const rawReq = (body: unknown) => ({ rawBody: Buffer.from(JSON.stringify(body), 'utf8') }) as never;
      const eventCount = async () =>
        (await db!.query<{ count: number }>('SELECT count(*)::int AS count FROM public.payment_provider_events')).rows[0].count;
      const journal = () => db!.query(
        `SELECT a.account_type, e.amount_minor::text AS delta, t.reference_id::text AS reference
         FROM public.ledger_entries e JOIN public.ledger_transactions t ON t.id = e.transaction_id
         JOIN public.financial_accounts a ON a.id = e.financial_account_id
         WHERE t.status = 'posted' ORDER BY a.account_type`,
      );

      const badEvent: Webhook = { ...validEvent, data: { ...data, amount: 20000 } };
      await expect(controller.payosWebhook(badEvent, rawReq(badEvent))).rejects.toThrow('Invalid payment provider signature');
      expect(receipts).toHaveLength(0);
      expect(await eventCount()).toBe(0);
      expect((await journal()).rows).toEqual([]);

      const first = await controller.payosWebhook(validEvent, rawReq(validEvent));
      const second = await controller.payosWebhook(validEvent, rawReq(validEvent));
      expect(first).toBeDefined();
      expect(second).toEqual(first);
      expect(receipts).toHaveLength(2);
      expect(receipts[1]).toEqual(receipts[0]);
      expect(await eventCount()).toBe(1);
      expect((await journal()).rows).toEqual([]);

      const post = (status: string, totalPaid: string) => db!.query<{ result: Intent }>(
        "SELECT tnm_private.payos_topup_post($1, $2, $3, $4, '10000', $5, '10000') AS result",
        [receipts[0].eventId, status, link, intent.orderCode, totalPaid],
      );
      expect((await post('UNDERPAID', '9000')).rows[0].result).toMatchObject({ status: 'pending', ledgerTransactionId: null });
      await post('PAID', '9000').then(
        (res) => expect(res.rows[0].result).toMatchObject({ ledgerTransactionId: null }),
        () => undefined,
      );
      expect((await journal()).rows).toEqual([]);

      const posted = (await post('PAID', '10000')).rows[0].result;
      expect(posted).toMatchObject({ status: 'succeeded', ledgerTransactionId: expect.any(String) });
      expect((await post('PAID', '10000')).rows[0].result).toMatchObject({ ledgerTransactionId: posted.ledgerTransactionId });
      expect((await journal()).rows).toEqual([
        { account_type: 'payment_clearing', delta: '-10000', reference: intent.id },
        { account_type: 'user_available', delta: '10000', reference: intent.id },
      ]);
      expect(forbiddenFetch).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      await db?.close();
    }
  }, 60000);
});
