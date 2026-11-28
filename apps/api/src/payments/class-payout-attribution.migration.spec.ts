import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const sql = readFileSync(new URL('../../../../supabase/migrations/20261128005200_class_payout_source_attribution.sql', import.meta.url), 'utf8');
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

it('reserves whole payouts across legacy and exact class sources and validates the same sources at callback', async () => {
  const db = new PGlite();
  const [owner, cash, other, requestA, requestB, txA, txB, legacyTx, legacyLesson, legacyLot, escrow, payout, retry, failed] =
    Array.from({ length: 14 }, (_, n) => id(n + 1));
  try {
    // Actual attribution migration with minimal existing relations and sandbox provider stubs.
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      CREATE TABLE public.users(id uuid PRIMARY KEY,role text,status text);
      CREATE TABLE public.financial_account_balances(owner_user_id uuid,account_type text,currency text,balance_exact numeric);
      CREATE TABLE public.financial_accounts(id uuid PRIMARY KEY,owner_user_id uuid,account_type text,currency text);
      CREATE TABLE public.ledger_transactions(id uuid PRIMARY KEY,status text,transaction_type text,reference_type text,
        reference_id uuid,currency text,idempotency_key text,metadata jsonb);
      CREATE TABLE public.ledger_entries(transaction_id uuid,financial_account_id uuid,amount_exact numeric);
      CREATE TABLE tnm_private.class_financial_settlements(request_id uuid PRIMARY KEY,ledger_transaction_id uuid,
        tutor_user_id uuid,tutor_financial_account_id uuid,tutor_income_hundredths numeric,learner_absence_hundredths numeric,
        settled_at timestamptz DEFAULT now());
      CREATE TABLE tnm_private.wallet_sandbox_operations(id uuid PRIMARY KEY,owner_user_id uuid,beneficiary_user_id uuid,
        kind text,status text,amount_minor bigint,final_transaction_id uuid,lesson_id uuid);
      CREATE TABLE tnm_private.lesson_completions(lesson_id uuid,status text);
      CREATE TABLE tnm_private.tutor_earning_lots(id uuid PRIMARY KEY,tutor_user_id uuid,transaction_id uuid,lesson_id uuid,
        escrow_id uuid,amount_minor bigint,created_at timestamptz DEFAULT now());
      CREATE TABLE tnm_private.payout_earning_allocations(payout_id uuid,earning_lot_id uuid,amount_minor bigint,
        PRIMARY KEY(payout_id,earning_lot_id));
      CREATE FUNCTION tnm_private.wallet_sandbox_authorize(uuid) RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
      CREATE FUNCTION tnm_private.wallet_sandbox_ready() RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
      CREATE FUNCTION tnm_private.tutor_earnings(uuid) RETURNS jsonb LANGUAGE sql AS $$
        SELECT '{"settledEarningsMinor":"1","payoutPendingMinor":"0","paidEarningsMinor":"0"}'::jsonb;
      $$;
      CREATE FUNCTION tnm_private.wallet_sandbox_legacy_command(uuid,text,jsonb) RETURNS jsonb LANGUAGE sql AS $$
        INSERT INTO tnm_private.wallet_sandbox_operations(id,owner_user_id,kind,status,amount_minor)
        VALUES(($3->>'operationId')::uuid,$1,'payout','pending',($3->>'amountMinor')::bigint)
        RETURNING jsonb_build_object('id',id);
      $$;
      CREATE FUNCTION tnm_private.wallet_sandbox_legacy_event(uuid,uuid,text,text,text,text) RETURNS jsonb LANGUAGE sql AS $$
        UPDATE tnm_private.wallet_sandbox_operations SET status=CASE $4 WHEN 'succeeded' THEN 'paid' ELSE 'failed' END
        WHERE id=$1 RETURNING jsonb_build_object('status',status);
      $$;
      INSERT INTO public.users VALUES ('${owner}','tutor','active'),('${other}','tutor','active');
      INSERT INTO public.financial_account_balances VALUES ('${owner}','user_available','VND',3.00);
      INSERT INTO public.financial_accounts VALUES ('${cash}','${owner}','user_available','VND');
      INSERT INTO public.ledger_transactions
        SELECT tx::uuid,'posted','class_settlement','class_financial_closeout',r::uuid,'VND',
          'class-closeout-v1:'||r,'{"namespace":"class-closeout-v1","sandbox":true}'::jsonb
        FROM (VALUES ('${txA}','${requestA}'),('${txB}','${requestB}')) v(tx,r);
      INSERT INTO public.ledger_transactions(id,status,transaction_type) VALUES('${legacyTx}','posted','lesson_settlement');
      INSERT INTO public.ledger_entries VALUES ('${txA}','${cash}',0.50),('${txB}','${cash}',1.50);
      INSERT INTO tnm_private.class_financial_settlements
        (request_id,ledger_transaction_id,tutor_user_id,tutor_financial_account_id,tutor_income_hundredths,learner_absence_hundredths)
        VALUES ('${requestA}','${txA}','${owner}','${cash}',50,0),('${requestB}','${txB}','${owner}','${cash}',100,50);
      INSERT INTO tnm_private.lesson_completions VALUES('${legacyLesson}','resolved_release');
      INSERT INTO tnm_private.wallet_sandbox_operations VALUES('${escrow}','${other}','${owner}','escrow','settled',1,'${legacyTx}','${legacyLesson}');
      INSERT INTO tnm_private.tutor_earning_lots(id,tutor_user_id,transaction_id,lesson_id,escrow_id,amount_minor)
        VALUES('${legacyLot}','${owner}','${legacyTx}','${legacyLesson}','${escrow}',1);
    `);
    await db.exec(sql);
    const reserve = (payoutId: string, amountMinor: string) => db.query(
      "SELECT tnm_private.wallet_sandbox_before_tuition_command($1,'payout',$2::jsonb)",
      [owner, JSON.stringify({ operationId: payoutId, amountMinor })],
    );
    const callback = (payoutId: string, outcome: string) => db.query(
      "SELECT tnm_private.wallet_sandbox_event($1,$1,'fixture',$2,'3','VND')", [payoutId, outcome],
    );
    await db.query("SELECT set_config('tnm.actor_user_id',$1,false)", [owner]);
    const earnings = async () => (await db.query<{ data: object }>(
      'SELECT tnm_private.class_settlement_earnings_summary($1) AS data', [owner],
    )).rows[0].data;
    expect(await earnings()).toMatchObject({ settledTeachingIncomeExact:'1.50',settledCompensationExact:'0.50',
      payoutEligibleExact:'2.00' });
    await expect(reserve(failed, '4')).rejects.toMatchObject({ code: 'TF007' });
    expect((await db.query('SELECT id FROM tnm_private.wallet_sandbox_operations WHERE id=$1', [failed])).rows).toEqual([]);
    await reserve(payout, '3');
    expect(await earnings()).toMatchObject({ payoutPendingExact:'2.00',payoutEligibleExact:'0.00' });
    expect((await db.query(`SELECT amount_hundredths::text AS amount FROM tnm_private.class_payout_allocations
      WHERE payout_id=$1 ORDER BY request_id`, [payout])).rows).toEqual([{ amount: '50' }, { amount: '150' }]);
    await expect(reserve(retry, '1')).rejects.toMatchObject({ code: 'TF007' });
    await callback(payout, 'failed');
    expect(await earnings()).toMatchObject({ payoutPendingExact:'0.00',payoutEligibleExact:'2.00' });
    await reserve(retry, '3');
    await callback(retry, 'succeeded');
    expect(await earnings()).toMatchObject({ paidExact:'2.00',payoutEligibleExact:'0.00' });
    await expect(reserve(failed, '1')).rejects.toMatchObject({ code: 'TF007' });
  } finally {
    await db.close();
  }
}, 25_000);
