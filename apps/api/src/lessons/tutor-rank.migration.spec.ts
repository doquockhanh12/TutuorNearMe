import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const original = readFileSync(new URL('../../../../supabase/migrations/20261020213228_learner_tutor_schedule_attendance_and_class_metrics.sql', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../../../../supabase/migrations/20261022032146_tutor_rank_four_week_projection.sql', import.meta.url), 'utf8');
const id = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;
const admin = id(1), tutor = id(2), other = id(3), learner = id(4), profile = id(5);
// Actual rank/evaluation tables and rank functions; class-evaluation current facts are controlled dependency fixtures.
const dependencies = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE tnm_backend;
CREATE SCHEMA tnm_private; GRANT USAGE ON SCHEMA tnm_private TO anon,authenticated,tnm_backend;
CREATE TABLE public.users(id uuid PRIMARY KEY,role text,status text);
CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY,user_id uuid);
CREATE TABLE public.commercial_offers(id uuid PRIMARY KEY,created_at timestamptz);
CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY,class_post_id uuid,offering_id uuid,commercial_offer_id uuid,source_type text DEFAULT 'offering',created_at timestamptz);
CREATE TABLE public.lessons(id uuid PRIMARY KEY,request_id uuid,tutor_id uuid,starts_at timestamptz,ends_at timestamptz,status text);
CREATE TABLE public.request_schedule_slots(request_id uuid,starts_at timestamptz,ends_at timestamptz);
CREATE TABLE public.audit_logs(actor_user_id uuid,action text,entity_type text,entity_id uuid,metadata jsonb);
CREATE TABLE tnm_private.rank_current_facts(request_id uuid PRIMARY KEY,facts jsonb);
CREATE TABLE tnm_private.rank_current_fact_calls(request_id uuid);
CREATE FUNCTION tnm_private.tutor_class_evaluate(p_actor uuid,p_request uuid,p_persist boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF p_persist THEN RAISE EXCEPTION 'Rank may only read current evaluation facts'; END IF;
 INSERT INTO tnm_private.rank_current_fact_calls VALUES(p_request);
 RETURN (SELECT facts FROM tnm_private.rank_current_facts WHERE request_id=p_request);
END $$;
CREATE TABLE tnm_private.class_post_schedule_proposals(class_post_id uuid,weekday integer,starts_local time,timezone text,created_at timestamptz,retired_at timestamptz);
CREATE TABLE tnm_private.offering_schedule_proposals(offering_id uuid,weekday integer,starts_local time,timezone text,created_at timestamptz,retired_at timestamptz);
CREATE FUNCTION tnm_private.lesson_proof_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Immutable evidence' USING ERRCODE='23514'; END $$;
`;

describe('Persistent chronological four-week Tutor rank SQL', () => {
  let db: PGlite;
  let actorId = admin;
  const actor = async (value: string) => { actorId = value; await db.query("SELECT set_config('tnm.actor_user_id',$1,false)", [value]); };
  const project = async (request = 10, persist = true) => (await db.query<{ data: any }>(
    'SELECT tnm_private.tutor_rank_projection($1,$2,$3) AS data', [actorId, id(request), persist])).rows[0].data;
  const evaluation = async (request: number, qualified = true, revision = 1) => db.query(`
    INSERT INTO tnm_private.tutor_class_evaluations(request_id,tutor_user_id,revision,total_lessons,early_lessons,materials_points,materials_max_points,friendly_badge,orderly_badge,dedicated_badge)
    VALUES($1,$2,$3,4,4,40,40,$4,true,true)`, [id(request), tutor, revision, qualified]);
  const course = async (request: number, start = '2000-01-01 09:00', qualified: boolean | null = true, zone = 'Asia/Ho_Chi_Minh') => {
    await db.query(`INSERT INTO public.tutoring_requests(id,offering_id,created_at) VALUES($1,$1,($2::timestamp AT TIME ZONE $3)-interval '1 day')`, [id(request), start, zone]);
    await db.query(`INSERT INTO tnm_private.offering_schedule_proposals(offering_id,weekday,starts_local,timezone,created_at)
      VALUES($1,extract(isodow FROM $2::timestamp),$2::timestamp::time,$3,($2::timestamp AT TIME ZONE $3)-interval '2 days')`, [id(request), start, zone]);
    for (let week = 0; week < 4; week++) await db.query(`INSERT INTO public.lessons VALUES($1,$2,$3,
      ($4::timestamp+make_interval(days=>$5::integer*7)) AT TIME ZONE $6,
      (($4::timestamp+make_interval(days=>$5::integer*7)) AT TIME ZONE $6)+interval '1 hour','completed')`,
      [id(request * 100 + week), id(request), profile, start, week, zone]);
    await db.query('INSERT INTO public.request_schedule_slots SELECT request_id,starts_at,ends_at FROM public.lessons WHERE request_id=$1', [id(request)]);
    await db.query(`INSERT INTO tnm_private.rank_current_facts VALUES($1,jsonb_build_object('totalLessons',4,'earlyLessons',4,'lateLessons',0,
      'verifiedNoShowLessons',0,'averageRating',NULL,'materialsPoints',40,'materialsMaxPoints',40,
      'friendlyBadge',$2::boolean,'orderlyBadge',true,'dedicatedBadge',true))`, [id(request), qualified ?? true]);
    if (qualified !== null) await evaluation(request, qualified);
  };
  const invalid = async (work: () => Promise<unknown>, code: string) => {
    await db.exec('SAVEPOINT invalid'); await expect(work()).rejects.toMatchObject({ code }); await db.exec('ROLLBACK TO SAVEPOINT invalid');
  };
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(dependencies);
    await db.exec(original.slice(original.indexOf('CREATE TABLE tnm_private.tutor_class_evaluations'), original.indexOf('CREATE TABLE tnm_private.tutor_class_warnings')));
    await db.exec(original.slice(original.indexOf('CREATE TABLE tnm_private.tutor_rank_history'), original.indexOf('CREATE TABLE tnm_private.tutor_annual_reward_entitlements')));
    await db.exec(migration);
    await db.query("INSERT INTO public.users VALUES($1,'admin','active'),($2,'tutor','active'),($3,'tutor','active'),($4,'learner','active')", [admin, tutor, other, learner]);
    await db.query('INSERT INTO public.tutor_profiles VALUES($1,$2)', [profile, tutor]);
  }, 60000);
  beforeEach(async () => { await db.exec('BEGIN'); await actor(admin); });
  afterEach(async () => { await db.exec('RESET ROLE; ROLLBACK'); });
  afterAll(async () => { await db?.close(); });

  it('groups equal starts together and Jan 1/Jan 5 into first/second maturity windows', async () => {
    await course(10); await course(11, '2000-01-05 09:00'); await course(12);
    const result = await project();
    expect(result).toMatchObject({ rankCode: 'elite', qualifyingWeeks: 0, totalQualifiedWeeks: 8, reconciliationRequired: false });
    expect(result.periods.map((p: any) => [p.index, p.requestIds, p.status])).toEqual([
      [0, [id(10), id(12)], 'qualified'], [1, [id(11)], 'qualified'],
    ]);
    expect(result.history.map((h: any) => h.eventType)).toEqual(['qualified_period', 'promoted']);
    expect(result.periods[0].startsAt).toMatch(/(Z|[+-]\d\d:\d\d)$/);
    expect((await db.query('SELECT * FROM public.audit_logs')).rows).toHaveLength(1);
  });

  it('waits for every cohort course evaluation and replays chronologically regardless of evaluation order', async () => {
    await course(10, '2000-01-01 09:00', null); await course(11, '2000-01-05 09:00');
    expect(await project(11)).toMatchObject({ rankCode: 'standard', qualifyingWeeks: 0, history: [] });
    await evaluation(10);
    expect(await project()).toMatchObject({ rankCode: 'elite', qualifyingWeeks: 0, totalQualifiedWeeks: 8 });
    expect((await project(11)).history).toHaveLength(2);
  });

  it('requires all three badges on every same-period course and applies only one failure to the period', async () => {
    await course(10); await course(11, '2000-01-01 09:00', false);
    const result = await project();
    expect(result).toMatchObject({ rankCode: 'standard', qualifyingWeeks: 0, totalQualifiedWeeks: 0 });
    expect(result.history).toHaveLength(1); expect(result.history[0].eventType).toBe('failed_period');
    expect(result.annualReward).toMatchObject({ completedTeachingWeeks: 4, qualifiedTeachingWeeks: 0 });
  });

  it('adds each period once and ignores identical evaluation revisions while flagging corrected facts', async () => {
    await course(10); await project(); await evaluation(10, true, 2);
    expect(await project()).toMatchObject({ rankCode: 'standard', qualifyingWeeks: 4, reconciliationRequired: false });
    expect((await project()).history).toHaveLength(1);
    expect((await db.query('SELECT * FROM public.audit_logs')).rows).toHaveLength(1);
    await evaluation(10, false, 3);
    const corrected = await project();
    expect(corrected).toMatchObject({ persisted: false, rankCode: 'standard', qualifyingWeeks: 4, reconciliationRequired: true, projectedRankCode: null });
    expect(corrected.history).toHaveLength(1);
    await invalid(() => db.exec("UPDATE tnm_private.tutor_rank_history SET rank_code='elite'"), '23514');
    await invalid(() => db.exec('DELETE FROM tnm_private.tutor_rank_history'), '23514');
  });

  it('requires reconciliation when authoritative current badges change without a new saved evaluation', async () => {
    await course(10); await course(11, '2000-01-05 09:00');
    const saved = await project();
    expect((await db.query('SELECT * FROM tnm_private.rank_current_fact_calls')).rows).toHaveLength(2);
    await db.query(`UPDATE tnm_private.rank_current_facts SET facts=facts||'{"friendlyBadge":false}' WHERE request_id=$1`, [id(10)]);
    const result = await project();
    expect(result).toMatchObject({ persisted: false, rankCode: 'elite', qualifyingWeeks: 0, reconciliationRequired: true, projectedRankCode: null });
    expect(result.periods[0]).toMatchObject({ status: 'pending', reason: 'class_evaluation_facts_changed' });
    expect(result.history).toEqual(saved.history);
    expect((await db.query('SELECT * FROM public.audit_logs')).rows).toHaveLength(1);
    expect((await db.query('SELECT * FROM tnm_private.tutor_class_evaluations')).rows).toHaveLength(2);
  });

  it('blocks initial credit when current numeric evidence differs even with unchanged saved badge flags', async () => {
    await course(10);
    await db.query(`UPDATE tnm_private.rank_current_facts SET facts=facts||'{"lateLessons":1,"materialsPoints":35,"averageRating":8.5}' WHERE request_id=$1`, [id(10)]);
    expect(await project()).toMatchObject({ persisted: false, reconciliationRequired: true, rankCode: 'standard', history: [] });
  });

  it('compares average rating at the immutable evaluation column precision', async () => {
    await course(10, '2000-01-01 09:00', null);
    await db.query(`INSERT INTO tnm_private.tutor_class_evaluations(request_id,tutor_user_id,revision,total_lessons,early_lessons,average_rating,materials_points,materials_max_points,friendly_badge,orderly_badge,dedicated_badge)
      VALUES($1,$2,1,4,4,9.3333333333333333,40,40,true,true,true)`, [id(10), tutor]);
    await db.query(`UPDATE tnm_private.rank_current_facts SET facts=facts||'{"averageRating":9.3333333333333333}' WHERE request_id=$1`, [id(10)]);
    expect(await project()).toMatchObject({ reconciliationRequired: false, qualifyingWeeks: 4 });
  });

  it('resets progress without demotion, then demotes one tier on another zero-progress failure', async () => {
    for (let n = 0; n < 5; n++) {
      const date = new Date(Date.UTC(2000, 0, 1 + 28 * n, 9)).toISOString().slice(0, 16).replace('T', ' ');
      await course(10 + n, date, n < 3);
    }
    const result = await project();
    expect(result.history.map((h: any) => [h.eventType, h.rankCode, h.qualifyingWeeks])).toEqual([
      ['qualified_period', 'standard', 4], ['promoted', 'elite', 0], ['qualified_period', 'elite', 4],
      ['streak_reset', 'elite', 0], ['demoted', 'standard', 0],
    ]);
  });

  it('requires 8 then 16 then 24 weeks and blocks monetary reward despite 48 qualified teaching weeks', async () => {
    for (let n = 0; n < 12; n++) await course(10 + n, new Date(Date.UTC(2000, 0, 1 + n * 28, 9)).toISOString().slice(0, 16).replace('T', ' '));
    const result = await project();
    expect(result).toMatchObject({ rankCode: 'tutor_of_the_year', qualifyingWeeks: 0, totalQualifiedWeeks: 48 });
    expect(result.annualReward).toMatchObject({ teachingWeeksRequired: 48, qualifiedTeachingWeeks: 48, completedTeachingWeeks: 48, eligible: false, status: 'blocked', payoutCreated: false, cycleTeachingWeeks: null });
    expect(result.history.filter((h: any) => h.eventType === 'promoted')).toHaveLength(3);
    expect(result.annualReward.rankAwardedAt).toBeTruthy(); expect(result.annualReward.nextReviewAt).toMatch(/(Z|[+-]\d\d:\d\d)$/);
  }, 15000);

  it('does not credit empty inactive periods or an unfinished/short contract', async () => {
    await course(10); await course(11, '2001-01-01 09:00');
    expect((await project()).history).toHaveLength(2);
    await db.query("UPDATE public.lessons SET status='scheduled' WHERE id=$1", [id(1103)]);
    expect(await project()).toMatchObject({ reconciliationRequired: true });
    await db.exec('ROLLBACK; BEGIN'); await actor(admin); await course(10);
    await db.query('DELETE FROM public.lessons WHERE id=$1', [id(1003)]);
    expect(await project()).toMatchObject({ rankCode: 'standard', qualifyingWeeks: 0, history: [] });
  });

  it('uses proposal history and local calendar weeks across DST, failing closed for missing timezone', async () => {
    await course(10, '2000-03-19 09:00', true, 'America/New_York');
    await db.exec("UPDATE tnm_private.offering_schedule_proposals SET retired_at='2000-05-01'; INSERT INTO tnm_private.offering_schedule_proposals VALUES('00000000-0000-4000-8000-000000000010',7,'09:00','UTC','2000-05-01',NULL)");
    expect(await project()).toMatchObject({ policyTimezone: 'America/New_York', qualifyingWeeks: 4, reconciliationRequired: false });
    await db.exec('ROLLBACK; BEGIN'); await actor(admin); await course(10);
    await db.exec('DELETE FROM tnm_private.offering_schedule_proposals');
    expect(await project()).toMatchObject({ policyTimezone: null, qualifyingWeeks: 0, history: [] });
  });

  it('fails closed on ambiguous historical calendars instead of choosing a timezone', async () => {
    await course(10);
    await db.exec("INSERT INTO tnm_private.offering_schedule_proposals SELECT offering_id,weekday,starts_local,'UTC',created_at,retired_at FROM tnm_private.offering_schedule_proposals");
    expect(await project()).toMatchObject({ policyTimezone: null, history: [] });
  });

  it('groups equal first instants together across different calendars and DST maturity offsets', async () => {
    await course(10, '2000-03-19 09:00', true, 'America/New_York');
    await course(11, '2000-03-19 14:00', true, 'UTC');
    const result = await project();
    expect(result.periods).toHaveLength(1);
    expect(result.periods[0]).toMatchObject({ index: 0, requestIds: [id(10), id(11)], status: 'qualified' });
    expect(result).toMatchObject({ totalQualifiedWeeks: 4, qualifyingWeeks: 4 });
  });

  it('rejects a missing entire weekly slot group against the immutable requested schedule', async () => {
    await course(10);
    await db.query(`INSERT INTO public.request_schedule_slots SELECT request_id,starts_at+interval '1 day',ends_at+interval '1 day'
      FROM public.request_schedule_slots WHERE request_id=$1`, [id(10)]);
    expect(await project()).toMatchObject({ rankCode: 'standard', history: [] });
    expect((await db.query('SELECT * FROM tnm_private.rank_current_fact_calls')).rows).toHaveLength(0);
  });

  it('requires a taught-course anchor and does not let an earlier wholly-cancelled course move it', async () => {
    await course(10);
    await db.query("UPDATE public.lessons SET status='cancelled' WHERE request_id=$1", [id(10)]);
    let result = await project();
    expect(result).toMatchObject({ history: [], policyTimezone: null });
    expect(result.periods[0]).toMatchObject({ status: 'pending', reason: 'first_taught_course_required' });
    await course(11, '2000-02-01 09:00');
    result = await project(11);
    expect(new Date(result.periods[0].startsAt).toISOString()).toBe('2000-02-01T02:00:00.000Z');
    expect(result.periods[0].requestIds).toEqual([id(10), id(11)]);
  });

  it('requires full 28 local calendar days even when all four official weekly lessons ended early', async () => {
    const start = (await db.query<{ start: string }>("SELECT to_char((clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')-interval '22 days','YYYY-MM-DD HH24:MI') AS start")).rows[0].start;
    await course(10, start);
    expect(await project()).toMatchObject({ history: [], totalQualifiedWeeks: 0 });
    expect((await project()).annualReward).toMatchObject({ rankAwardedAt: null, nextReviewAt: null });
    expect((await db.query('SELECT * FROM tnm_private.rank_current_fact_calls')).rows).toHaveLength(0);
  });

  it('flags a newly discovered earlier course for reconciliation without altering stored events', async () => {
    await course(10, '2000-02-01 09:00'); const saved = await project();
    await course(11);
    const result = await project();
    expect(result.reconciliationRequired).toBe(true); expect(result.history).toEqual(saved.history);
  });

  it('checks active role, class ownership, tenant context and allows backend function execution without table access', async () => {
    await course(10); await actor(tutor);
    expect(await project(10, false)).toMatchObject({ persisted: false, rankCode: 'standard', projectedQualifyingWeeks: 4, history: [] });
    await invalid(() => project(), 'TF002'); await actor(other); await invalid(() => project(10, false), 'TF003');
    await actor(learner); await invalid(() => project(10, false), 'TF002'); await actor(admin);
    await db.query("UPDATE public.users SET status='suspended' WHERE id=$1", [admin]); await invalid(() => project(), 'TF002');
    await db.query("UPDATE public.users SET status='active' WHERE id=$1", [admin]);
    await db.query("SELECT set_config('tnm.actor_user_id',$1,false)", [tutor]); await invalid(() => project(), 'TF002'); await actor(admin);
    await db.exec('SET LOCAL ROLE tnm_backend'); expect((await project()).history).toHaveLength(1);
    await invalid(() => db.exec('SELECT * FROM tnm_private.tutor_rank_history'), '42501');
    await invalid(() => db.query('SELECT tnm_private.tutor_rank_course_timezone($1)', [id(10)]), '42501');
    await db.exec('RESET ROLE; SET LOCAL ROLE anon'); await invalid(() => project(), '42501');
    await db.exec('RESET ROLE; SET LOCAL ROLE authenticated'); await invalid(() => project(), '42501');
    await db.exec('RESET ROLE');
    expect((await db.query<{ relrowsecurity: boolean }>("SELECT relrowsecurity FROM pg_class WHERE oid='tnm_private.tutor_rank_history'::regclass")).rows[0].relrowsecurity).toBe(true);
  });
});
