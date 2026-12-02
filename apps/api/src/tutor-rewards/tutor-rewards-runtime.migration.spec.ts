import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const load = (name: string) => readFileSync(new URL(`../../../../supabase/migrations/${name}.sql`, import.meta.url), 'utf8');
const uuid = (value: number) => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const tutor = uuid(1), clearing = uuid(2), revenue = uuid(3), sandboxWallet = uuid(4), agedCycle = uuid(5), admin = uuid(6);
const pool = 'tutor_of_the_year_reward';

describe('Tutor Rewards V2 sandbox SQL with an isolated PostgreSQL Ledger', () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      CREATE TABLE public.users(id uuid PRIMARY KEY, role text, status text, identity_verification_status text,
        identity_verified_at timestamptz,date_of_birth date);
      CREATE TABLE public.tutor_profiles(user_id uuid PRIMARY KEY, moderation_status text);
      CREATE TABLE public.audit_logs(actor_user_id uuid,action text,entity_type text,entity_id uuid,reason text,metadata jsonb);
      CREATE TABLE tnm_private.tutor_class_evaluations(id uuid PRIMARY KEY);
      CREATE TABLE tnm_private.wallet_sandbox_config(singleton boolean PRIMARY KEY,enabled boolean,project_ref text);
      CREATE TABLE tnm_private.wallet_sandbox_users(user_id uuid PRIMARY KEY);
      CREATE FUNCTION tnm_private.class_party_onboarding_ready(uuid,text,timestamptz) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
      CREATE FUNCTION tnm_private.auth_v5_session_lookup(uuid) RETURNS TABLE(account_id uuid) LANGUAGE sql AS $$ SELECT $1 $$;
      CREATE FUNCTION tnm_private.lesson_proof_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Immutable evidence'; END $$;
    `);
    const schema = load('20261006043000_tutornearme_schema');
    const ledgerStart = schema.indexOf('create table public.financial_accounts');
    const ledgerEndToken = 'for each row execute function public.guard_ledger_transaction_posting();';
    await db.exec(schema.slice(ledgerStart, schema.indexOf(ledgerEndToken, ledgerStart) + ledgerEndToken.length));
    await db.exec(`CREATE TABLE tnm_private.class_financial_settlements(request_id uuid PRIMARY KEY,
      tutor_user_id uuid NOT NULL,ledger_transaction_id uuid NOT NULL,platform_fee_hundredths numeric(30,0) NOT NULL);
      CREATE TABLE tnm_private.test_fee_evidence(request_id uuid PRIMARY KEY,tutor_user_id uuid,evidence jsonb);
      CREATE FUNCTION tnm_private.tutor_rank_fee_evidence(p_request uuid,p_tutor uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$
        SELECT evidence FROM tnm_private.test_fee_evidence WHERE request_id=p_request AND tutor_user_id=p_tutor $$;`);
    const exactLedger = load('20261127092623_exact_vnd_ledger');
    await db.exec(exactLedger.slice(0, exactLedger.indexOf('CREATE OR REPLACE FUNCTION tnm_private.wallet_sandbox_post')));
    const settlement = load('20261127192143_class_settlement_atomic_base');
    await db.exec(settlement.slice(settlement.indexOf('DO $migration$'), settlement.indexOf('CREATE FUNCTION tnm_private.guard_class_settlement_ledger_reference')));
    const history = load('20261020213228_learner_tutor_schedule_attendance_and_class_metrics');
    await db.exec(history.slice(history.indexOf('CREATE TABLE tnm_private.tutor_rank_history'), history.indexOf('CREATE TABLE tnm_private.tutor_annual_reward_entitlements')));
    await db.exec(`ALTER TABLE tnm_private.tutor_rank_history ADD COLUMN period_snapshot jsonb NOT NULL DEFAULT '{}';
      ALTER TABLE tnm_private.tutor_rank_history DROP CONSTRAINT tutor_rank_history_event_type_check;
      ALTER TABLE tnm_private.tutor_rank_history ADD CHECK (event_type IN ('qualified_period','promoted','demoted','streak_reset'));
      CREATE TABLE tnm_private.tutor_annual_reward_entitlements(tutor_user_id uuid NOT NULL REFERENCES public.users(id));
      CREATE FUNCTION tnm_private.tutor_rank_current_history_state(p_tutor uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$
        SELECT jsonb_build_object('reconciliationRequired',false,'officialPeriodEvidence',
          coalesce(jsonb_object_agg(h.event_key,h.period_snapshot || jsonb_build_object('officialQualifiedPeriod',true,
            'weeksIncrement',4,'reconciliationRequired',false,'ledgerRefs', (
              SELECT jsonb_agg(e.evidence ORDER BY e.request_id)
              FROM tnm_private.test_fee_evidence e
              WHERE e.tutor_user_id=p_tutor AND e.request_id::text IN (SELECT jsonb_array_elements_text(h.period_snapshot->'requestIds'))
            ))),'{}'::jsonb))
        FROM tnm_private.tutor_rank_history h WHERE h.tutor_user_id=p_tutor AND h.event_type IN ('qualified_period','promoted');
      $$;`);
    for (const migration of [
      '20261130101000_tutor_rewards_qualified_weeks_pool', '20261130102000_tutor_rewards_v2_policy_math',
      '20261130102400_tutor_rewards_v2_storage', '20261130102500_tutor_rewards_v2_sandbox_ledger',
      '20261130102600_tutor_rewards_v2_runtime', '20261130102700_tutor_rewards_v2_api',
      '20261130102800_tutor_rewards_worker_failure_backoff',
    ]) await db.exec(load(migration));
    await db.query(`INSERT INTO public.users VALUES ($1,'tutor','active','verified','2000-01-01','1970-01-01')`, [tutor]);
    await db.query(`INSERT INTO public.users(id,role,status) VALUES ($1,'admin','active')`, [admin]);
    await db.query(`INSERT INTO public.tutor_profiles VALUES ($1,'approved');`, [tutor]);
    await db.query(`INSERT INTO public.financial_accounts(id,account_type,owner_user_id)
      VALUES ($1,'payment_clearing',NULL),($2,'platform_revenue',NULL),($3,'user_available',$4)`, [clearing, revenue, sandboxWallet, tutor]);
  }, 60_000);
  beforeEach(async () => { await db.exec('BEGIN'); });
  afterEach(async () => { await db.exec('ROLLBACK'); });
  afterAll(async () => { await db?.close(); });

  async function enableSandbox(budget = '10000000000') {
    await db.exec(`INSERT INTO tnm_private.wallet_sandbox_config VALUES (true,true,'gxplhjprdiomwdrmjwge');`);
    await db.query(`INSERT INTO tnm_private.wallet_sandbox_users VALUES ($1)`, [tutor]);
    await db.query(`INSERT INTO tnm_private.tutor_rewards_sandbox_policy(effective_at,legal_policy_version,approval_reference,budget_hundredths)
      VALUES ('2000-01-01','local-v2-test','isolated-test-fixture',$1)`, [budget]);
  }

  async function seedPeriods(feeHundredths: number, legacy = false, count = 12) {
    for (let n = 0; n < count; n++) {
      const course = uuid(100 + n), ledger = uuid(200 + n), platformEntry = uuid(300 + n);
      await db.query(`INSERT INTO public.ledger_transactions(id,transaction_type,reference_type,reference_id,idempotency_key,metadata)
        VALUES ($1,'class_settlement','class_financial_closeout',$2,$3,'{"namespace":"class-closeout-v1","sandbox":true}')`, [ledger, course, `class-closeout-v1:${course}`]);
      const cents = feeHundredths || 100;
      await db.query(`INSERT INTO public.ledger_entries(id,transaction_id,financial_account_id,amount_minor,fraction_hundredths)
        VALUES ($1,$2,$3,$4,$5),($6,$2,$7,-$4::bigint,-$5::smallint)`,
        [platformEntry, ledger, feeHundredths ? revenue : sandboxWallet, Math.trunc(cents / 100), cents % 100, uuid(400 + n), clearing]);
      await db.query(`UPDATE public.ledger_transactions SET status='posted' WHERE id=$1`, [ledger]);
      await db.query(`INSERT INTO tnm_private.class_financial_settlements VALUES ($1,$2,$3,$4)`, [course, tutor, ledger, feeHundredths]);
      const evidence = { requestId: course, ledgerTransactionId: ledger, platformFeeHundredths: String(feeHundredths),
        platformFeeEntryIds: feeHundredths ? [platformEntry] : [], sandbox: true };
      await db.query(`INSERT INTO tnm_private.test_fee_evidence VALUES ($1,$2,$3)`, [course, tutor, evidence]);
      const period = { periodIndex: n, rankBefore: 'tutor_of_the_year', rankAfter: 'tutor_of_the_year', requestIds: [course] };
      await db.query(`INSERT INTO tnm_private.tutor_rank_history(id,tutor_user_id,rank_code,event_type,event_key,period_snapshot)
        VALUES ($1,$2,'tutor_of_the_year',$3,$4,$5)`, [uuid(500 + n), tutor, n === 11 ? 'promoted' : 'qualified_period', `period:${n}`,
        legacy ? period : { ...period, officialQualifiedPeriod: true, weeksIncrement: 4, reconciliationRequired: false, ledgerRefs: [evidence] }]);
    }
  }

  async function seedDueSnapshot(cycleId = agedCycle) {
    await db.query('SELECT tnm_private.tutor_rewards_reserve($1,$2,$3)', [tutor, pool, cycleId]);
    await db.query(`INSERT INTO tnm_private.tutor_rewards_cycles(id,tutor_account_id,policy_id,policy_version,pool_id,
      legal_policy_version,qualified_at,next_review_at,rank_code,rank_event_key,event_ids,period_ids,course_ids,
      ledger_refs,prior_cycle_ids,fee_hundredths,updated_at)
      SELECT cycle_id,tutor_user_id,pool_id,'V2.0',pool_id,'local-v2-test','2001-01-01','2001-03-01',evidence->>'rankCode',
        evidence->>'rankEventKey',ARRAY(SELECT jsonb_array_elements_text(evidence->'eventIds')::uuid),
        ARRAY(SELECT jsonb_array_elements_text(evidence->'periodIds')),ARRAY(SELECT jsonb_array_elements_text(evidence->'courseIds')::uuid),
        evidence->'ledgerRefs',ARRAY(SELECT jsonb_array_elements_text(evidence->'priorCycleIds')::uuid),
        (evidence->>'feeHundredths')::numeric,'2001-01-01'
      FROM tnm_private.tutor_rewards_pool_reservations WHERE cycle_id=$1`, [cycleId]);
  }

  async function tick(newSweep = false) {
    if (newSweep) await db.exec('DELETE FROM tnm_private.tutor_rewards_worker_sweeps');
    return (await db.query<{ state: string }>('SELECT tnm_private.tutor_rewards_tick($1) AS state', [tutor])).rows[0].state;
  }

  async function postedRewards() {
    return (await db.query<{ amount_exact: string; account_type: string }>(`SELECT e.amount_exact::text,a.account_type
      FROM public.ledger_entries e JOIN public.ledger_transactions lt ON lt.id=e.transaction_id
      JOIN public.financial_accounts a ON e.financial_account_id=a.id
      WHERE lt.transaction_type='tutor_reward_sandbox_allocation' AND lt.status='posted' ORDER BY a.account_type`)).rows;
  }

  it('qualifies only an explicitly enabled sandbox Tutor and reserves the oldest 12 canonically evidenced periods', async () => {
    await seedPeriods(12_345);
    expect(await tick()).toBe('sandbox_disabled');
    await enableSandbox();
    expect(await tick()).toBe('qualified');
    expect(await tick()).toBe('already_swept');
    const result = await db.query(`SELECT status,fee_hundredths::text,cardinality(event_ids) AS periods FROM tnm_private.tutor_rewards_cycles`);
    expect(result.rows).toEqual([{ status: 'waiting_for_review', fee_hundredths: '148140', periods: 12 }]);
    expect(await postedRewards()).toEqual([]);
  }, 45_000);

  it('queues nonempty v1 rank periods but blocks qualification if there is a legacy entitlement without attribution', async () => {
    await seedPeriods(12_345, true);
    await enableSandbox();
    expect((await db.query('SELECT * FROM tnm_private.tutor_rewards_review_queue_internal(20)')).rows)
      .toEqual([{ tutor_account_id: tutor }]);
    await db.query(`INSERT INTO tnm_private.tutor_annual_reward_entitlements VALUES ($1)`, [tutor]);
    expect(await tick()).toBe('waiting_for_qualified_weeks');
    expect((await db.query('SELECT * FROM tnm_private.tutor_rewards_cycles')).rows).toHaveLength(0);
    expect((await db.query('SELECT tnm_private.tutor_rewards_pool_status($1,$2) AS data', [tutor, pool])).rows[0])
      .toMatchObject({ data: { legacyEntitlementReconciliationRequired: true, availableQualifiedWeeks: 0 } });
  }, 45_000);

  it('qualifies revalidated v1 evidence using the existing Staging onboarding capability', async () => {
    await seedPeriods(12_345, true);
    await enableSandbox();
    expect(await tick()).toBe('qualified');
    expect((await db.query('SELECT cardinality(event_ids) AS periods,fee_hundredths::text FROM tnm_private.tutor_rewards_cycles')).rows)
      .toEqual([{ periods: 12, fee_hundredths: '148140' }]);
  }, 45_000);

  it('reserves maximum exposure, then credits a segregated Tutor liability once and consumes 48 weeks atomically', async () => {
    await seedPeriods(12_345);
    await enableSandbox('100');
    await seedDueSnapshot();
    expect(await tick()).toBe('reconciliation_required');
    expect((await db.query('SELECT * FROM tnm_private.tutor_rewards_draws')).rows).toHaveLength(0);
    await db.exec('UPDATE tnm_private.tutor_rewards_sandbox_policy SET budget_hundredths=10000000000');
    expect(await tick(true)).toBe('draw_recorded');
    expect(await tick()).toBe('already_swept');
    expect(await postedRewards()).toEqual([]);
    const draw = await db.query<{ rate_bps: number }>('SELECT rate_bps FROM tnm_private.tutor_rewards_draws');
    expect(draw.rows[0].rate_bps).toBeGreaterThanOrEqual(3000);
    expect(await tick(true)).toBe('completed');
    expect(await tick(true)).toBe('waiting_for_qualified_weeks');
    const legs = await postedRewards();
    expect(legs[0].account_type).toBe('platform_revenue');
    expect(legs[1].account_type).toBe('tutor_reward_sandbox_credit');
    expect(legs.map(leg => Math.round(Number(leg.amount_exact) * 100)).reduce((a, b) => a + b)).toBe(0);
    expect((await db.query('SELECT rate_bps FROM tnm_private.tutor_rewards_draws')).rows).toEqual(draw.rows);
    expect((await db.query('SELECT tnm_private.tutor_rewards_pool_status($1,$2) AS data', [tutor, pool])).rows[0])
      .toMatchObject({ data: { consumedQualifiedWeeks: 48, reservedQualifiedWeeks: 0 } });
  }, 45_000);

  it('closes zero without a fabricated payout, random rate or posted allocation', async () => {
    await seedPeriods(0);
    await enableSandbox();
    await seedDueSnapshot();
    expect(await tick()).toBe('draw_recorded');
    expect(await tick(true)).toBe('completed');
    expect((await db.query('SELECT resolution,ledger_transaction_id FROM tnm_private.tutor_rewards_closeouts')).rows)
      .toEqual([{ resolution: 'zero_obligation', ledger_transaction_id: null }]);
    expect((await db.query('SELECT rate_bps FROM tnm_private.tutor_rewards_draws')).rows).toEqual([{ rate_bps: null }]);
    expect(await postedRewards()).toEqual([]);
  }, 45_000);

  it('preserves a streak reset but revokes on an official demotion before credit without consuming weeks', async () => {
    await seedPeriods(12_345);
    await enableSandbox();
    await seedDueSnapshot();
    await db.query(`INSERT INTO tnm_private.tutor_rank_history(tutor_user_id,rank_code,event_type,event_key,period_snapshot)
      VALUES ($1,'tutor_of_the_year','streak_reset','reset-after-qualification','{"periodIndex":12,"rankBefore":"tutor_of_the_year","rankAfter":"tutor_of_the_year"}')`, [tutor]);
    expect(await tick()).toBe('draw_recorded');
    await db.query(`INSERT INTO tnm_private.tutor_rank_history(tutor_user_id,rank_code,event_type,event_key,period_snapshot)
      VALUES ($1,'inspiring','demoted','actual-demotion','{"periodIndex":13,"rankBefore":"tutor_of_the_year","rankAfter":"inspiring"}')`, [tutor]);
    expect(await tick(true)).toBe('revoked');
    expect(await tick(true)).toBe('waiting_for_rank_recovery');
    expect((await db.query('SELECT resolution,reason,rank_event_key FROM tnm_private.tutor_rewards_closeouts')).rows)
      .toEqual([{ resolution: 'revoked', reason: 'DEMOTED', rank_event_key: 'actual-demotion' }]);
    expect((await db.query('SELECT tnm_private.tutor_rewards_pool_status($1,$2) AS data', [tutor, pool])).rows[0])
      .toMatchObject({ data: { consumedQualifiedWeeks: 0, availableQualifiedWeeks: 48 } });
    expect(await postedRewards()).toEqual([]);
  }, 45_000);

  it('keeps an unresolved external outcome on hold even after demotion, without another draw or posting', async () => {
    await seedPeriods(12_345);
    await enableSandbox();
    await seedDueSnapshot();
    expect(await tick()).toBe('draw_recorded');
    // The real external rail is disabled. This isolated fixture models only the
    // presence of a previously dispatched obligation with unknown outcome.
    await db.exec("UPDATE tnm_private.tutor_rewards_cycles SET status='payout_unknown'");
    await db.query(`INSERT INTO tnm_private.tutor_rank_history(tutor_user_id,rank_code,event_type,event_key,period_snapshot)
      VALUES ($1,'inspiring','demoted','actual-demotion','{"periodIndex":12,"rankBefore":"tutor_of_the_year","rankAfter":"inspiring"}')`, [tutor]);
    expect(await tick(true)).toBe('payout_unknown');
    expect((await db.query('SELECT * FROM tnm_private.tutor_rewards_closeouts')).rows).toHaveLength(0);
    expect((await db.query('SELECT * FROM tnm_private.tutor_rewards_draws')).rows).toHaveLength(1);
    expect((await db.query('SELECT tnm_private.tutor_rewards_pool_status($1,$2) AS data', [tutor, pool])).rows[0])
      .toMatchObject({ data: { consumedQualifiedWeeks: 0, reservedQualifiedWeeks: 48 } });
    expect(await postedRewards()).toEqual([]);
  }, 45_000);

  it('holds a disputed course, then revokes before posting and preserves the draw across replacement periods', async () => {
    const excludedCourse = uuid(100), newCourse = uuid(112), replacement = uuid(7);
    await seedPeriods(12_345, false, 13);
    await enableSandbox();
    await seedDueSnapshot();
    expect(await tick()).toBe('draw_recorded');
    const draws = () => db.query<{ cycle_id: string; origin_cycle_id: string | null; rate_bps: number; algorithm: string }>(
      'SELECT cycle_id,origin_cycle_id,rate_bps,algorithm FROM tnm_private.tutor_rewards_draws ORDER BY cycle_id');
    const originalDraw = (await draws()).rows[0];

    await db.query("SELECT set_config('tnm.actor_user_id',$1,true)", [admin]);
    const decide = (op: number, state: string) => db.query<{ data: { decisionId: string } }>(
      'SELECT tnm_private.tutor_rewards_finance_decide_course($1,$1,$2,$3,$4,$5,$6,$7) AS data',
      [admin, tutor, excludedCourse, uuid(op), state, 'Scoped case decision', 'isolated-evidence-case']);
    await decide(901, 'hold');
    expect(await tick(true)).toBe('held');
    expect((await draws()).rows).toEqual([originalDraw]);
    expect(await postedRewards()).toEqual([]);
    const disposition = (await decide(902, 'ineligible')).rows[0].data;
    expect(await tick(true)).toBe('revoked');
    expect((await db.query('SELECT reason,decision_id,ledger_transaction_id FROM tnm_private.tutor_rewards_closeouts')).rows)
      .toEqual([{ reason: 'INELIGIBLE_CONFIRMED', decision_id: disposition.decisionId, ledger_transaction_id: null }]);
    expect(await postedRewards()).toEqual([]);

    await seedDueSnapshot(replacement);
    const replacementCourses = (await db.query<{ course_ids: string[] }>('SELECT course_ids FROM tnm_private.tutor_rewards_cycles WHERE id=$1', [replacement])).rows[0].course_ids;
    expect(replacementCourses).toHaveLength(12);
    expect(replacementCourses).toContain(newCourse);
    expect(replacementCourses).not.toContain(excludedCourse);
    expect(await tick(true)).toBe('draw_recorded');
    expect((await draws()).rows).toEqual([originalDraw, { cycle_id: replacement, origin_cycle_id: agedCycle,
      rate_bps: originalDraw.rate_bps, algorithm: 'inherited_record' }]);
    expect(await tick(true)).toBe('completed');
    expect((await db.query("SELECT reference_id FROM public.ledger_transactions WHERE transaction_type='tutor_reward_sandbox_allocation'")).rows)
      .toEqual([{ reference_id: replacement }]);
    expect((await db.query('SELECT tnm_private.tutor_rewards_pool_status($1,$2) AS data', [tutor, pool])).rows[0])
      .toMatchObject({ data: { consumedQualifiedWeeks: 48, reservedQualifiedWeeks: 0, availableQualifiedWeeks: 0 } });
  }, 45_000);

  it('rotates beyond a full batch of failed ticks after their financial transactions roll back', async () => {
    await seedPeriods(12_345);
    await enableSandbox();
    // These fixture IDs sort before the successful Tutor. An invalid historic
    // period index forces each tick to fail after inserting its sweep marker.
    const failingTutors = Array.from({ length: 20 }, (_, index) => uuid(1000 + index).replace('-4000-', '-3000-'));
    await db.query(`INSERT INTO public.users
      SELECT id,'tutor','active','verified','2000-01-01','1970-01-01' FROM unnest($1::uuid[]) id`, [failingTutors]);
    await db.query("INSERT INTO public.tutor_profiles SELECT id,'approved' FROM unnest($1::uuid[]) id", [failingTutors]);
    await db.query('INSERT INTO tnm_private.wallet_sandbox_users SELECT unnest($1::uuid[])', [failingTutors]);
    await db.query(`INSERT INTO tnm_private.tutor_rank_history(tutor_user_id,rank_code,event_type,event_key,period_snapshot)
      SELECT id,'tutor_of_the_year','qualified_period','failed-fixture:'||id||':'||period,'{"periodIndex":"invalid"}'::jsonb
      FROM unnest($1::uuid[]) id CROSS JOIN generate_series(1,12) period`, [failingTutors]);
    const queue = async () => (await db.query<{ tutor_account_id: string }>(
      'SELECT * FROM tnm_private.tutor_rewards_review_queue_internal(20)')).rows.map(row => row.tutor_account_id);
    const defer = async (id: string) => (await db.query<{ applied: boolean }>(
      'SELECT tnm_private.tutor_rewards_defer_failed_sweep($1) AS applied', [id])).rows[0].applied;
    expect(await queue()).toEqual(failingTutors);
    for (const failingTutor of failingTutors) {
      await db.exec('SAVEPOINT failed_tick');
      await expect(db.query('SELECT tnm_private.tutor_rewards_tick($1)', [failingTutor])).rejects.toThrow(/invalid input syntax/);
      await db.exec('ROLLBACK TO SAVEPOINT failed_tick; RELEASE SAVEPOINT failed_tick');
      expect(await defer(failingTutor)).toBe(true);
    }
    expect(await defer(admin)).toBe(false);
    expect(await defer(failingTutors[0])).toBe(false);
    expect(await queue()).toEqual([tutor]);
    expect(await tick()).toBe('qualified');
    expect((await db.query('SELECT tutor_account_id FROM tnm_private.tutor_rewards_cycles')).rows).toEqual([{ tutor_account_id: tutor }]);
    expect(await postedRewards()).toEqual([]);
  }, 45_000);
});
