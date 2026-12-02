import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const load = (name: string) => readFileSync(new URL(`../../../../supabase/migrations/${name}`, import.meta.url), 'utf8');
const history = load('20261020213228_learner_tutor_schedule_attendance_and_class_metrics.sql');
const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;
const tutor = uuid(1), admin = uuid(2), other = uuid(3), cycle = uuid(700), next = uuid(701);
const pool = 'tutor_of_the_year_reward';

describe('Qualified Weeks Pool SQL against isolated Rank and fee-evidence fixtures', () => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      GRANT USAGE ON SCHEMA tnm_private TO anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
      CREATE TABLE public.users(id uuid PRIMARY KEY, role text, status text);
      CREATE TABLE public.ledger_transactions(id uuid PRIMARY KEY);
      CREATE TABLE public.audit_logs(actor_user_id uuid, action text, entity_type text, entity_id uuid, reason text, metadata jsonb);
      CREATE TABLE tnm_private.tutor_class_evaluations(id uuid PRIMARY KEY);
      CREATE TABLE tnm_private.tutor_annual_reward_entitlements(tutor_user_id uuid);
      CREATE TABLE tnm_private.class_financial_settlements(request_id uuid PRIMARY KEY, tutor_user_id uuid);
      CREATE TABLE tnm_private.test_fee_evidence(request_id uuid PRIMARY KEY, tutor_user_id uuid, evidence jsonb);
      CREATE FUNCTION tnm_private.tutor_rank_fee_evidence(p_request uuid, p_tutor uuid) RETURNS jsonb
        LANGUAGE sql STABLE AS $$ SELECT evidence FROM tnm_private.test_fee_evidence
          WHERE request_id = p_request AND tutor_user_id = p_tutor $$;
      CREATE FUNCTION tnm_private.lesson_proof_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'Immutable evidence' USING ERRCODE = '23514'; END $$;
    `);
    await db.exec(history.slice(history.indexOf('CREATE TABLE tnm_private.tutor_rank_history'), history.indexOf('CREATE TABLE tnm_private.tutor_annual_reward_entitlements')));
    await db.exec(`ALTER TABLE tnm_private.tutor_rank_history ADD COLUMN period_snapshot jsonb NOT NULL DEFAULT '{}';
      ALTER TABLE tnm_private.tutor_rank_history DROP CONSTRAINT tutor_rank_history_event_type_check;
      ALTER TABLE tnm_private.tutor_rank_history ADD CHECK (event_type IN ('qualified_period','promoted','demoted'));
      CREATE TABLE tnm_private.test_verified_legacy(event_key text PRIMARY KEY, snapshot jsonb);
      CREATE FUNCTION tnm_private.tutor_rank_current_history_state(p_tutor uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$
        SELECT jsonb_build_object('reconciliationRequired',coalesce(current_setting('test.rank_stale',true)='on',false),
          'officialPeriodEvidence',coalesce(jsonb_object_agg(h.event_key,coalesce(l.snapshot,h.period_snapshot)), '{}'))
        FROM tnm_private.tutor_rank_history h LEFT JOIN tnm_private.test_verified_legacy l USING(event_key)
        WHERE h.tutor_user_id=p_tutor AND (h.period_snapshot->>'officialQualifiedPeriod'='true' OR l.event_key IS NOT NULL)
      $$;`);
    await db.exec(load('20261130101000_tutor_rewards_qualified_weeks_pool.sql'));
    await db.query("INSERT INTO public.users VALUES ($1,'tutor','active'),($2,'admin','active'),($3,'tutor','active')", [tutor, admin, other]);
  }, 60_000);

  beforeEach(async () => { await db.exec('BEGIN'); });
  afterEach(async () => { await db.exec('ROLLBACK'); });
  afterAll(async () => { await db?.close(); });

  async function seed(count: number, start = 0, courseFor = (n: number) => n, sandbox = true) {
    for (let i = start; i < start + count; i += 1) {
      const n = courseFor(i), course = uuid(2000 + n), ledger = uuid(3000 + n);
      const ref = { requestId: course, ledgerTransactionId: ledger, platformFeeHundredths: '12345', platformFeeEntryIds: [uuid(4000 + n)], sandbox };
      await db.query('INSERT INTO public.ledger_transactions VALUES ($1) ON CONFLICT DO NOTHING', [ledger]);
      await db.query('INSERT INTO tnm_private.class_financial_settlements VALUES ($1,$2) ON CONFLICT DO NOTHING', [course, tutor]);
      await db.query('INSERT INTO tnm_private.test_fee_evidence VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [course, tutor, ref]);
      await db.query(`INSERT INTO tnm_private.tutor_rank_history(id,tutor_user_id,rank_code,event_type,event_key,period_snapshot)
        VALUES ($1,$2,'tutor_of_the_year',$3,$4,$5)`, [uuid(1000 + i), tutor, i === 11 ? 'promoted' : 'qualified_period', `period:${i}`, {
        officialQualifiedPeriod: true, weeksIncrement: 4, reconciliationRequired: false,
        periodIndex: i, requestIds: [course], ledgerRefs: [ref],
      }]);
    }
  }

  async function status(owner = tutor) {
    return (await db.query<{ data: Record<string, number> }>('SELECT tnm_private.tutor_rewards_pool_status($1,$2) AS data', [owner, pool])).rows[0].data;
  }

  async function reserve(id = cycle) {
    return (await db.query<{ data: { periodIds: string[]; eventIds: string[]; feeHundredths: string; priorCycleIds: string[] } | null }>(
      'SELECT tnm_private.tutor_rewards_reserve($1,$2,$3) AS data', [tutor, pool, id],
    )).rows[0].data;
  }

  async function close(consume: boolean) {
    await db.query('SELECT tnm_private.tutor_rewards_close_reservation($1,$2)', [cycle, consume]);
  }

  it.each([[12, 0], [14, 8], [24, 48], [25, 52]])('keeps the %i-period balance after one exact consumption', async (count, available) => {
    await seed(count);
    const snapshot = await reserve();
    expect(snapshot?.eventIds).toHaveLength(12);
    expect(snapshot?.periodIds).toEqual(Array.from({ length: 12 }, (_, i) => `period:${i}`));
    expect(snapshot?.feeHundredths).toBe('148140');
    expect(await reserve()).toEqual(snapshot);
    expect(await reserve(next)).toBeNull();
    expect(await status()).toMatchObject({ totalQualifiedWeeks: count * 4, reservedQualifiedWeeks: 48, consumedQualifiedWeeks: 0 });
    await close(true);
    await close(true);
    expect(await status()).toMatchObject({ totalQualifiedWeeks: count * 4, reservedQualifiedWeeks: 0, consumedQualifiedWeeks: 48, availableQualifiedWeeks: available });
    expect(await status(other)).toMatchObject({ totalQualifiedWeeks: 0, reservedQualifiedWeeks: 0 });
  }, 30_000);

  it('accumulates periods while reserved, excludes ineligible courses, and preserves prior draw lineage after release', async () => {
    await seed(12);
    const original = await reserve();
    await seed(2, 12);
    expect(await status()).toMatchObject({ totalQualifiedWeeks: 56, availableQualifiedWeeks: 8 });
    await db.query("SELECT set_config('tnm.actor_user_id',$1,true)", [admin]);
    const command = "SELECT tnm_private.tutor_rewards_decide_course($1,$2,$3,$4,'ineligible','Confirmed scoped review','case-1') AS data";
    const args = [admin, tutor, uuid(2000), uuid(5000)];
    const decision = await db.query(command, args);
    expect((await db.query(command, args)).rows).toEqual(decision.rows);
    expect((await db.query('SELECT * FROM public.audit_logs')).rows).toHaveLength(1);
    const evidence = await db.query('SELECT tnm_private.tutor_rewards_snapshot_evidence($1) AS data', [cycle]);
    expect(evidence.rows[0]).toMatchObject({ data: { status: 'invalid', reason: 'INELIGIBLE_CONFIRMED' } });
    await close(false);
    expect(await status()).toMatchObject({ totalQualifiedWeeks: 56, reservedQualifiedWeeks: 0, consumedQualifiedWeeks: 0, availableQualifiedWeeks: 52 });
    const replacement = await reserve(next);
    expect(replacement?.priorCycleIds).toEqual([cycle]);
    expect(replacement?.eventIds).not.toContain(original?.eventIds[0]);
    expect(replacement?.eventIds).toContain(original?.eventIds[11]);
  }, 30_000);

  it('keeps historical and non-sandbox periods out of new sandbox reservations', async () => {
    await seed(11);
    await seed(1, 11, n => n, false);
    await db.query(`INSERT INTO tnm_private.tutor_rank_history(tutor_user_id,rank_code,event_type,event_key,period_snapshot)
      VALUES($1,'tutor_of_the_year','promoted','legacy-period','{"periodIndex":15}')`, [tutor]);
    expect(await reserve()).toBeNull();
    expect(await status()).toMatchObject({ totalQualifiedWeeks: 52, eligibleQualifiedWeeks: 44, legacyQualifiedWeeksAwaitingEvidence: 4 });
  });

  it('stops reconciliation when one course appears in two candidate periods', async () => {
    await seed(12, 0, n => n === 1 ? 0 : n);
    await db.exec('SAVEPOINT duplicate');
    await expect(reserve()).rejects.toMatchObject({ code: 'TF006' });
    await db.exec('ROLLBACK TO SAVEPOINT duplicate');
    expect((await db.query('SELECT * FROM tnm_private.tutor_rewards_pool_reservations')).rows).toHaveLength(0);
  });

  it('retains history and reserved claims while Rank evidence requires reconciliation', async () => {
    await seed(12);
    await reserve();
    await db.exec("SET LOCAL test.rank_stale = 'on'");
    expect(await status()).toMatchObject({ totalQualifiedWeeks: 48, availableQualifiedWeeks: 0, reservedQualifiedWeeks: 48, reconciliationRequired: true });
    const evidence = await db.query('SELECT tnm_private.tutor_rewards_snapshot_evidence($1) AS data', [cycle]);
    expect(evidence.rows[0]).toMatchObject({ data: { status: 'hold', reason: 'SOURCE_RECONCILIATION_REQUIRED' } });
    await close(false);
    expect(await reserve(next)).toBeNull();
    expect(await status()).toMatchObject({ totalQualifiedWeeks: 48, reservedQualifiedWeeks: 0, consumedQualifiedWeeks: 0 });
  });

  it('uses a proven legacy period without duplicating its history, then fences an unattributed historical entitlement', async () => {
    await seed(11);
    const course = uuid(2011), ledger = uuid(3011);
    await db.query('INSERT INTO public.ledger_transactions VALUES ($1)', [ledger]);
    await db.query('INSERT INTO tnm_private.class_financial_settlements VALUES ($1,$2)', [course, tutor]);
    await db.query(`INSERT INTO tnm_private.tutor_rank_history(tutor_user_id,rank_code,event_type,event_key,period_snapshot)
      VALUES($1,'tutor_of_the_year','promoted','legacy:11','{"periodIndex":11}')`, [tutor]);
    await db.query(`INSERT INTO tnm_private.test_verified_legacy VALUES ('legacy:11',$1)`, [{
      officialQualifiedPeriod: true, weeksIncrement: 4, reconciliationRequired: false, periodIndex: 11,
      requestIds: [course], ledgerRefs: [{ requestId: course, ledgerTransactionId: ledger, platformFeeHundredths: '10', sandbox: true }],
    }]);
    expect(await reserve()).toMatchObject({ periodIds: [...Array.from({ length: 11 }, (_, i) => `period:${i}`), 'legacy:11'] });
    expect(await status()).toMatchObject({ totalQualifiedWeeks: 48, legacyQualifiedWeeksAwaitingEvidence: 0 });
    await close(false);
    await db.query('INSERT INTO tnm_private.tutor_annual_reward_entitlements VALUES ($1)', [tutor]);
    expect(await reserve(next)).toBeNull();
    expect(await status()).toMatchObject({ totalQualifiedWeeks: 48, availableQualifiedWeeks: 0, legacyEntitlementReconciliationRequired: true });
  });
});
