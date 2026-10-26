import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const migration = readFileSync(new URL('../../../../supabase/migrations/20261021163415_lesson_adjudication_and_class_evaluation.sql', import.meta.url), 'utf8');
const metricsMigration = readFileSync(new URL('../../../../supabase/migrations/20261020213228_learner_tutor_schedule_attendance_and_class_metrics.sql', import.meta.url), 'utf8');
const rankMigration = readFileSync(new URL('../../../../supabase/migrations/20261022032146_tutor_rank_four_week_projection.sql', import.meta.url), 'utf8');
const id = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;
const admin = id(1), tutor = id(2), learner = id(3), outsider = id(4), profile = id(5), request = id(6);
// Actual embedded PostgreSQL exercises the migration. Provider and prior workflow helpers
// are explicit stubs; these checks do not establish a full migration-chain/ledger PASS.
const dependencies = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE tnm_backend; CREATE SCHEMA tnm_private;
CREATE TABLE public.users(id uuid PRIMARY KEY,role text,status text);
CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY,user_id uuid);
CREATE TABLE public.commercial_offers(id uuid PRIMARY KEY,created_at timestamptz);
CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY,class_post_id uuid,offering_id uuid,commercial_offer_id uuid,source_type text DEFAULT 'offering',created_at timestamptz);
CREATE TABLE public.request_schedule_slots(request_id uuid,starts_at timestamptz,ends_at timestamptz);
CREATE TABLE tnm_private.class_post_schedule_proposals(class_post_id uuid,weekday integer,starts_local time,timezone text,created_at timestamptz,retired_at timestamptz);
CREATE TABLE tnm_private.offering_schedule_proposals(offering_id uuid,weekday integer,starts_local time,timezone text,created_at timestamptz,retired_at timestamptz);
CREATE TABLE public.lessons(id uuid PRIMARY KEY,request_id uuid,tutor_id uuid,learner_id uuid,status text,format text,starts_at timestamptz,ends_at timestamptz,completed_at timestamptz,fee_per_session_minor bigint DEFAULT 100000);
CREATE TABLE public.lesson_cancellations(lesson_id uuid PRIMARY KEY,policy_version_id uuid,cancelled_at timestamptz);
CREATE TABLE public.audit_logs(actor_user_id uuid,action text,entity_type text,entity_id uuid,metadata jsonb);
CREATE TABLE public.lesson_materials(lesson_id uuid,uploaded_by uuid,storage_key text,size_bytes bigint);
CREATE TABLE public.lesson_learning_records(lesson_id uuid,homework_instructions text);
CREATE TABLE public.lesson_reviews(lesson_id uuid,reviewer_id uuid,reviewee_id uuid,direction text,moderation_status text,rating integer);
CREATE TABLE tnm_private.lesson_attendance_events(id uuid PRIMARY KEY,lesson_id uuid,tutor_user_id uuid,event_type text,evidence_id uuid,recorded_at timestamptz,latitude numeric,longitude numeric,accuracy_m numeric,distance_m numeric,verification_result text,anomaly_flags jsonb,created_at timestamptz DEFAULT clock_timestamp());
CREATE TABLE tnm_private.lesson_evidence(id uuid PRIMARY KEY,lesson_id uuid,owner_user_id uuid,purpose text CONSTRAINT lesson_evidence_purpose_check CHECK(purpose IN ('attendance','completion','response')),status text DEFAULT 'pending',object_path text,sha256 text,size_bytes integer,mime_type text,uploaded_at timestamptz);
CREATE TABLE tnm_private.lesson_completions(lesson_id uuid PRIMARY KEY,status text);
CREATE TABLE tnm_private.wallet_sandbox_operations(lesson_id uuid,kind text,status text,beneficiary_user_id uuid,owner_user_id uuid);
CREATE TABLE tnm_private.tutor_earning_lots(lesson_id uuid,tutor_user_id uuid,transaction_id uuid,amount_minor bigint);
CREATE TABLE public.financial_accounts(id uuid,owner_user_id uuid,account_type text,currency text);
CREATE TABLE public.ledger_transactions(id uuid,status text);
CREATE TABLE public.ledger_entries(transaction_id uuid,financial_account_id uuid,amount_minor bigint);
CREATE TABLE tnm_private.tutor_class_evaluations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid,tutor_user_id uuid,revision integer,total_lessons integer,early_lessons integer,late_lessons integer,verified_no_show_lessons integer,average_rating numeric,materials_points integer,materials_max_points integer,friendly_badge boolean,orderly_badge boolean,dedicated_badge boolean);
CREATE TABLE tnm_private.tutor_class_warnings(request_id uuid,tutor_user_id uuid,trigger_lesson_id uuid,warning_type text,window_started_at timestamptz,window_ended_at timestamptz,observed_count integer,UNIQUE(request_id,warning_type,trigger_lesson_id));
CREATE FUNCTION tnm_private.lesson_proof_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Immutable evidence' USING ERRCODE='23514'; END $$;
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON tnm_private.lesson_attendance_events FOR EACH ROW EXECUTE FUNCTION tnm_private.lesson_proof_immutable();
CREATE FUNCTION tnm_private.class_teaching_ended_at(uuid) RETURNS timestamptz LANGUAGE sql AS $$ SELECT NULL::timestamptz $$;
CREATE FUNCTION tnm_private.lesson_workflow_access(p_actor uuid,p_lesson uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
 SELECT current_setting('tnm.actor_user_id',true)=p_actor::text AND EXISTS(SELECT 1 FROM public.users u JOIN public.lessons l ON l.id=p_lesson JOIN public.tutor_profiles t ON t.id=l.tutor_id
 WHERE u.id=p_actor AND u.status='active' AND ((u.role='learner' AND l.learner_id=u.id) OR (u.role='tutor' AND t.user_id=u.id) OR u.role='admin')) $$;
CREATE FUNCTION tnm_private.wallet_sandbox_authorize(uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION tnm_private.lesson_workflow_funded(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION tnm_private.lesson_evidence_access(uuid,uuid,uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;
CREATE FUNCTION tnm_private.lesson_workflow(p_actor uuid,p_lesson uuid,p_action text,p_body jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN
 IF p_action='review' THEN UPDATE tnm_private.lesson_completions SET status='completion_confirmed' WHERE lesson_id=p_lesson; END IF;
 RETURN jsonb_build_object('lessonId',p_lesson);
END $$;
CREATE FUNCTION tnm_private.lesson_attendance_summary(uuid,p_lesson uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT jsonb_agg(verification_result) FROM tnm_private.lesson_attendance_events WHERE lesson_id=p_lesson $$;
CREATE FUNCTION tnm_private.finalize_due_lesson_escrows(integer) RETURNS integer LANGUAGE sql AS $$ SELECT count(*)::integer FROM tnm_private.lesson_attendance_events WHERE verification_result='verified' $$;
CREATE FUNCTION tnm_private.lesson_escrow_finalize_before_v3(uuid,uuid,text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION tnm_private.lesson_escrow_finalize(uuid,uuid,text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
`;

describe('Attendance adjudication, immutable class deadline and per-class evaluation SQL', () => {
  let db: PGlite;
  const actor = (value: string) => db.query("SELECT set_config('tnm.actor_user_id',$1,false)", [value]);
  const lesson = async (n: number, starts = '2000-01-01T09:00:00Z') => {
    await db.query(`INSERT INTO public.lessons(id,request_id,tutor_id,learner_id,status,format,starts_at,ends_at,completed_at) VALUES($1,$2,$3,$4,'scheduled','in_person',$5::timestamptz,$5::timestamptz+interval '1 hour',NULL)`, [id(n), request, profile, learner, starts]);
    await db.query("INSERT INTO tnm_private.lesson_completions VALUES($1,'awaiting_learner_confirmation')", [id(n)]);
  };
  const event = async (n: number, eventNumber: number, offsetSeconds: number, state = 'review_required') => {
    await db.query("INSERT INTO tnm_private.lesson_evidence(id,lesson_id,owner_user_id,purpose,status) VALUES($1,$2,$3,'attendance','ready')", [id(eventNumber + 1000), id(n), tutor]);
    await db.query(`INSERT INTO tnm_private.lesson_attendance_events(id,lesson_id,tutor_user_id,event_type,evidence_id,recorded_at,latitude,longitude,accuracy_m,verification_result,anomaly_flags)
      SELECT $1,id,$3,'check_in',$4,starts_at+($5::numeric*interval '1 second'),10.8,106.7,12,$6,'["geofence_review_required"]' FROM public.lessons WHERE id=$2`, [id(eventNumber), id(n), tutor, id(eventNumber + 1000), offsetSeconds, state]);
  };
  const decide = (n: number, eventNumber: number, decision = 'verified', revision = 0) => db.query('SELECT tnm_private.lesson_attendance_adjudicate($1,$2,$3,$4,$5::jsonb) AS data', [admin, id(n), id(eventNumber), 'attendance-decision', JSON.stringify({ operationId: id(900), decision, evidenceId: id(eventNumber + 1000), expectedRevision: revision, reason: 'Photo and measured location reviewed' })]);
  const evaluate = (persist = false) => db.query<{ data: any }>('SELECT tnm_private.tutor_class_evaluate($1,$2,$3) AS data', [admin, request, persist]);
  beforeAll(async () => {
    db = new PGlite(); await db.exec(dependencies); await db.exec(migration);
    await db.exec(metricsMigration.slice(metricsMigration.indexOf('CREATE TABLE tnm_private.tutor_rank_history'), metricsMigration.indexOf('CREATE TABLE tnm_private.tutor_annual_reward_entitlements')));
    await db.exec(rankMigration);
    await db.query("INSERT INTO public.users VALUES($1,'admin','active'),($2,'tutor','active'),($3,'learner','active'),($4,'learner','active')", [admin, tutor, learner, outsider]);
    await db.query('INSERT INTO public.tutor_profiles VALUES($1,$2)', [profile, tutor]);
    await db.query('INSERT INTO public.tutoring_requests(id) VALUES($1)', [request]);
  }, 60000);
  beforeEach(async () => { await db.exec('BEGIN'); await actor(admin); });
  afterEach(async () => { await db.exec('ROLLBACK'); });
  afterAll(async () => { await db?.close(); });

  it('requires active Admin and original private photo; effective verification leaves raw capture unchanged', async () => {
    await lesson(10); await event(10, 100, 0);
    await actor(tutor);
    await expect(db.query('SELECT tnm_private.lesson_attendance_adjudicate($1,$2,$3,$4,$5::jsonb)', [tutor, id(10), id(100), 'attendance-decision', '{}'])).rejects.toMatchObject({ code: 'TF002' });
    await db.exec('ROLLBACK'); await db.exec('BEGIN'); await actor(admin); await lesson(10); await event(10, 100, 0);
    await decide(10, 100);
    expect((await db.query('SELECT verification_result FROM tnm_private.lesson_attendance_events')).rows).toEqual([{ verification_result: 'review_required' }]);
    expect((await db.query('SELECT verification_result FROM tnm_private.lesson_attendance_effective_events')).rows).toEqual([{ verification_result: 'verified' }]);
    expect((await db.query('SELECT * FROM public.audit_logs')).rows).toHaveLength(1);
    expect((await db.query<{ data: string[] }>('SELECT tnm_private.lesson_attendance_summary($1,$2) AS data', [admin, id(10)])).rows[0].data).toEqual(['verified']);
  });

  it('retains rejection/appeal history, rejects stale decisions and prevents edits to captured evidence', async () => {
    await lesson(10); await event(10, 100, 0); await decide(10, 100, 'rejected');
    await actor(tutor);
    await db.query('SELECT tnm_private.lesson_attendance_adjudicate($1,$2,$3,$4,$5::jsonb)', [tutor, id(10), id(100), 'attendance-appeal', JSON.stringify({ operationId: id(901), reason: 'Please review the original private evidence again' })]);
    await actor(admin); await decide(10, 100, 'verified', 1);
    expect((await db.query('SELECT decision FROM tnm_private.lesson_attendance_decisions ORDER BY revision')).rows).toEqual([{ decision: 'rejected' }, { decision: 'verified' }]);
    expect((await db.query('SELECT * FROM tnm_private.lesson_attendance_appeals')).rows).toHaveLength(1);
    await db.exec('SAVEPOINT stale'); await expect(decide(10, 100, 'rejected', 0)).rejects.toMatchObject({ code: 'TF004' }); await db.exec('ROLLBACK TO SAVEPOINT stale');
    await expect(db.query("UPDATE tnm_private.lesson_attendance_events SET verification_result='verified'")).rejects.toMatchObject({ code: '23514' });
  });

  it('rejects forged photos, inactive Admins, unrelated appeals and duplicate verified events', async () => {
    await lesson(10); await event(10, 100, 0); await event(10, 101, 1);
    const invalid = async (work: () => Promise<unknown>, code: string) => {
      await db.exec('SAVEPOINT invalid'); await expect(work()).rejects.toMatchObject({ code }); await db.exec('ROLLBACK TO SAVEPOINT invalid');
    };
    await invalid(() => db.query('SELECT tnm_private.lesson_attendance_adjudicate($1,$2,$3,$4,$5::jsonb)', [admin, id(10), id(100), 'attendance-decision', JSON.stringify({ decision: 'verified', evidenceId: id(9999), expectedRevision: 0, reason: 'Reviewed a different photo without ownership' })]), 'TF001');
    await db.query("UPDATE public.users SET status='suspended' WHERE id=$1", [admin]);
    await invalid(() => decide(10, 100), 'TF002'); await db.query("UPDATE public.users SET status='active' WHERE id=$1", [admin]);
    await actor(outsider);
    await invalid(() => db.query('SELECT tnm_private.lesson_attendance_adjudicate($1,$2,$3,$4,$5::jsonb)', [outsider, id(10), id(100), 'attendance-appeal', JSON.stringify({ reason: 'Unrelated account must not see or appeal this evidence' })]), 'TF003');
    await actor(admin); await decide(10, 100);
    await invalid(() => decide(10, 101), 'TF004');
    expect((await db.query('SELECT * FROM tnm_private.lesson_attendance_decisions')).rows).toHaveLength(1);
  });

  it('starts the server deadline only when every official lesson is terminal and never moves it on dispute', async () => {
    await lesson(10); await lesson(11);
    await actor(learner);
    await db.query("SELECT tnm_private.lesson_workflow($1,$2,'review','{\"decision\":\"approve\"}'::jsonb)", [learner, id(10)]);
    expect((await db.query('SELECT * FROM tnm_private.class_teaching_closeouts')).rows).toHaveLength(0);
    await db.query("SELECT tnm_private.lesson_workflow($1,$2,'review','{\"decision\":\"approve\"}'::jsonb)", [learner, id(11)]);
    const before = (await db.query('SELECT * FROM tnm_private.class_teaching_closeouts')).rows;
    expect(before).toHaveLength(1);
    expect((await db.query<{ seconds: number }>('SELECT extract(epoch FROM dispute_deadline_at-teaching_ended_at)::int AS seconds FROM tnm_private.class_teaching_closeouts')).rows[0].seconds).toBe(86400);
    await db.exec("UPDATE tnm_private.lesson_completions SET status='disputed'; UPDATE public.lessons SET completed_at=clock_timestamp()+interval '2 days'");
    expect((await db.query('SELECT * FROM tnm_private.class_teaching_closeouts')).rows).toEqual(before);
    await expect(lesson(12)).rejects.toMatchObject({ code: 'TF004' });
  });

  it('uses exact seconds, strict early/late ratios and the fixed denominator including cancelled slots', async () => {
    for (let i = 0; i < 10; i++) { await lesson(10 + i); await event(10 + i, 100 + i, i < 8 ? -1 : i === 8 ? 600 : 600.001, 'verified'); }
    let result = (await evaluate()).rows[0].data;
    expect(result).toMatchObject({ totalLessons: 10, earlyLessons: 8, lateLessons: 1, orderlyBadge: false });
    await db.exec("UPDATE tnm_private.lesson_completions SET status='completion_confirmed'; UPDATE public.lessons SET status='completed',completed_at=clock_timestamp()");
    result = (await evaluate(true)).rows[0].data;
    expect(result).toMatchObject({ persisted: true, orderlyBadge: false, totalLessons: 10 });
    expect((await db.query('SELECT * FROM tnm_private.tutor_class_evaluations')).rows).toHaveLength(1);
  });

  it('calculates material/homework 10/5/0 points and approved learner ratings on ten-point scale', async () => {
    for (let i = 0; i < 10; i++) {
      await lesson(10 + i); await event(10 + i, 100 + i, -1, 'verified');
      if (i < 9) await db.query('INSERT INTO public.lesson_materials VALUES($1,$2,$3,1)', [id(10 + i), tutor, 'private-material']);
      if (i < 9) await db.query('INSERT INTO public.lesson_learning_records VALUES($1,$2)', [id(10 + i), 'Assigned practice']);
      await db.query("INSERT INTO public.lesson_reviews VALUES($1,$2,$3,'learner_to_tutor','approved',$4)", [id(10 + i), learner, tutor, i < 5 ? 8 : 9]);
    }
    await db.exec("UPDATE tnm_private.lesson_completions SET status='completion_confirmed'; UPDATE public.lessons SET status='completed',completed_at=clock_timestamp()");
    const result = (await evaluate(true)).rows[0].data;
    expect(result).toMatchObject({ materialsPoints: 90, materialsMaxPoints: 100, dedicatedBadge: true, averageRating: 8.5, friendlyBadge: false, orderlyBadge: true });
  });

  it('uses five local calendar days for the warning rather than a rolling 120-hour threshold', async () => {
    const starts = ['2000-01-01T00:01:00+07:00', '2000-01-03T12:00:00+07:00', '2000-01-05T23:59:00+07:00', '2000-01-06T12:00:00+07:00'];
    for (let i = 0; i < starts.length; i++) { await lesson(10 + i, starts[i]); await event(10 + i, 100 + i, 601, 'verified'); }
    await db.exec("UPDATE tnm_private.lesson_completions SET status='completion_confirmed'; UPDATE public.lessons SET status='completed',completed_at=clock_timestamp()");
    await evaluate(true); await evaluate(true);
    const rows = (await db.query<{ warning_type: string; trigger_lesson_id: string; observed_count: number; day: string }>("SELECT warning_type,trigger_lesson_id,observed_count,to_char(window_started_at AT TIME ZONE 'Asia/Ho_Chi_Minh','YYYY-MM-DD') AS day FROM tnm_private.tutor_class_warnings ORDER BY warning_type")).rows;
    expect(rows).toHaveLength(2);
    expect(rows.find(row => row.warning_type === 'late_3_within_5_days')).toMatchObject({ trigger_lesson_id: id(12), observed_count: 3, day: '2000-01-01' });
  });

  it.each([[3, false], [4, true]])('warns only above 30%% late: %i of ten sessions', async (lateCount, finalLateWarning) => {
    for (let i = 0; i < 10; i++) { await lesson(10 + i); await event(10 + i, 100 + i, i < Number(lateCount) ? 601 : -1, 'verified'); }
    await db.exec("UPDATE tnm_private.lesson_completions SET status='completion_confirmed'; UPDATE public.lessons SET status='completed',completed_at=clock_timestamp()");
    expect((await evaluate(true)).rows[0].data).toMatchObject({ finalLateWarning });
  });

  it('retains cancelled official slots in badge denominators and avoids counting unverified attendance', async () => {
    await lesson(10); await lesson(11); await event(10, 100, -1); await event(11, 101, -1, 'verified');
    await db.query("UPDATE tnm_private.lesson_completions SET status='completion_confirmed' WHERE lesson_id=$1", [id(11)]);
    await db.query("UPDATE public.lessons SET status='completed',completed_at=clock_timestamp() WHERE id=$1", [id(11)]);
    await db.query("UPDATE public.lessons SET status='cancelled' WHERE id=$1", [id(10)]);
    await db.query('INSERT INTO public.lesson_cancellations VALUES($1,$2,clock_timestamp())', [id(10), id(800)]);
    expect((await evaluate(true)).rows[0].data).toMatchObject({ totalLessons: 2, earlyLessons: 1, orderlyBadge: false, evaluationComplete: false, verifiedNoShowLessons: 0, rankEligible: null });
  });

  it('does not release an in-person escrow on review-required attendance, including Admin decisions', async () => {
    await lesson(10); await event(10, 100, 0);
    await db.exec("UPDATE tnm_private.lesson_completions SET status='completion_confirmed'; UPDATE public.lessons SET status='completed',completed_at='2000-01-01T10:00Z'");
    await expect(db.query("SELECT tnm_private.lesson_escrow_finalize($1,$2,'release')", [admin, id(10)])).rejects.toMatchObject({ code: 'TF014' });
  });

  it('lets a learner submit immutable private no-show evidence without a tutor completion report', async () => {
    await lesson(10); await actor(learner);
    const intent = (await db.query<{ data: { evidenceId: string } }>("SELECT tnm_private.lesson_workflow($1,$2,'no-show-upload-intent','{}'::jsonb) AS data", [learner, id(10)])).rows[0].data;
    await db.query("SELECT tnm_private.lesson_workflow($1,$2,'record',$3::jsonb)", [learner, id(10), JSON.stringify({ evidenceId: intent.evidenceId, sha256: 'a'.repeat(64), size: 100 })]);
    const record = (await db.query<{ purpose: string; status: string; uploaded_at: Date }>('SELECT purpose,status,uploaded_at FROM tnm_private.lesson_evidence WHERE id=$1', [intent.evidenceId])).rows[0];
    expect(record).toMatchObject({ purpose: 'no_show', status: 'ready' }); expect(record.uploaded_at).toBeInstanceOf(Date);
    await actor(admin);
    const signed = (await db.query<{ data: { object_path: string } }>('SELECT tnm_private.lesson_evidence_access($1,$2,$3) AS data', [admin, id(10), intent.evidenceId])).rows[0].data;
    expect(signed.object_path).toBe(`${id(10)}/${intent.evidenceId}.png`);
  });

  it('reconciles saved rank when current approved review facts change without a new evaluation revision (actual evaluation SQL)', async () => {
    await db.query("UPDATE public.tutoring_requests SET offering_id=id,created_at='1999-12-31T09:00Z' WHERE id=$1", [request]);
    await db.query("INSERT INTO tnm_private.offering_schedule_proposals(offering_id,weekday,starts_local,timezone,created_at) VALUES($1,6,'09:00','UTC','1999-12-30')", [request]);
    for (let week = 0; week < 4; week++) {
      await lesson(10 + week, new Date(Date.UTC(2000, 0, 1 + 7 * week, 9)).toISOString());
      await event(10 + week, 100 + week, -1, 'verified');
      await db.query('INSERT INTO public.lesson_materials VALUES($1,$2,$3,1)', [id(10 + week), tutor, 'private-material']);
      await db.query('INSERT INTO public.lesson_learning_records VALUES($1,$2)', [id(10 + week), 'Practice assigned']);
      await db.query("INSERT INTO public.lesson_reviews VALUES($1,$2,$3,'learner_to_tutor','approved',10)", [id(10 + week), learner, tutor]);
    }
    await db.exec("INSERT INTO public.request_schedule_slots SELECT request_id,starts_at,ends_at FROM public.lessons; UPDATE tnm_private.lesson_completions SET status='completion_confirmed'; UPDATE public.lessons SET status='completed',completed_at=clock_timestamp()");
    expect((await evaluate(true)).rows[0].data).toMatchObject({ friendlyBadge: true, orderlyBadge: true, dedicatedBadge: true });
    const project = () => db.query<{ data: any }>('SELECT tnm_private.tutor_rank_projection($1,$2,true) AS data', [admin, request]);
    expect((await project()).rows[0].data).toMatchObject({ qualifyingWeeks: 4, reconciliationRequired: false });
    const originalHistory = (await db.query('SELECT * FROM tnm_private.tutor_rank_history')).rows;
    await db.exec("UPDATE public.lesson_reviews SET moderation_status='rejected'");
    expect((await evaluate()).rows[0].data.friendlyBadge).toBe(false);
    expect((await project()).rows[0].data).toMatchObject({ persisted: false, reconciliationRequired: true, projectedRankCode: null });
    expect((await db.query('SELECT * FROM tnm_private.tutor_rank_history')).rows).toEqual(originalHistory);
    expect((await db.query('SELECT * FROM tnm_private.tutor_class_evaluations')).rows).toHaveLength(1);
  });

  it.each([90000, 90001])('counts only verified no-shows, quotes an exact or fractional penalty on %i minor units and never posts it', async income => {
    const adjudicate = (n: number, revision = 0, decision = 'verified') => db.query('SELECT tnm_private.lesson_no_show_adjudicate($1,$2,$3,$4::jsonb)', [admin, id(n), 'no-show-decision', JSON.stringify({ operationId: id(n + 900), decision, expectedRevision: revision, evidenceIds: [id(n + 1000)], reason: 'Participant photo and absence evidence reviewed' })]);
    for (let i = 10; i < 15; i++) {
      await lesson(i);
      await db.query("INSERT INTO tnm_private.lesson_evidence(id,lesson_id,owner_user_id,purpose,status) VALUES($1,$2,$3,'no_show','ready')", [id(i + 1000), id(i), learner]);
      await adjudicate(i);
    }
    let result = (await evaluate()).rows[0].data;
    expect(result).toMatchObject({ verifiedNoShowLessons: 5, newClassAllowed: false, accountRestrictionDeferred: true, noShowPenaltyTotalRateBps: 5000, noShowPenaltyBaseMinor: '0', noShowPenaltyNumeratorMinor: '0', penaltyPosted: false });
    await lesson(20);
    await db.query("UPDATE public.lessons SET status='completed' WHERE id=$1", [id(20)]);
    await db.query("UPDATE tnm_private.lesson_completions SET status='completion_confirmed' WHERE lesson_id=$1", [id(20)]);
    await db.query("INSERT INTO public.financial_accounts VALUES($1,$2,'user_available','VND'),($3,NULL,'escrow_liability','VND')", [id(9901), tutor, id(9902)]);
    await db.query("INSERT INTO public.ledger_transactions VALUES($1,'posted'),($2,'posted'),($3,'pending')", [id(9903), id(9904), id(9905)]);
    await db.query('INSERT INTO public.ledger_entries VALUES($1,$4,$6::bigint),($1,$5,-($6::bigint)),($2,$4,30000000),($2,$5,-30000000),($3,$4,1000000),($3,$5,-1000000)', [id(9903), id(9904), id(9905), id(9901), id(9902), String(income)]);
    await db.query('INSERT INTO tnm_private.tutor_earning_lots VALUES($1,$3,$4,$6::bigint),($2,$3,$5,1000000)', [id(20), id(10), tutor, id(9903), id(9905), String(income)]);
    const beforeLedger = (await db.query('SELECT * FROM public.ledger_entries ORDER BY transaction_id,financial_account_id')).rows;
    expect((await evaluate()).rows[0].data).toMatchObject({ noShowPenaltyBasis: 'posted_tutor_earnings', noShowPenaltyBaseMinor: String(income), noShowPenaltyNumeratorMinor: (BigInt(income)*5000n).toString(), noShowPenaltyExactAmountMinor: income === 90000 ? '45000' : null, noShowPenaltyBeneficiaryUserId: learner, penaltyPosted: false,
      rankPolicy: { contractWeeks: 4, allCoursesRequireAllBadges: true, failureWithProgress: 'reset_progress', failureWithoutProgress: 'demote_one_tier' },
      annualRewardPolicy: { incomePeriod: 'qualified_48_teaching_weeks', qualifyingWeeks: 48, rateBps: 2000, wholeCoursesOnly: true, reviewMonthDays: ['01-01','03-01','06-01','09-01'] },
      unresolvedPolicies: ['penalty_posting_and_fractional_minor_units','reward_funding_and_cycle_receipt'] });
    expect((await db.query('SELECT * FROM public.ledger_entries ORDER BY transaction_id,financial_account_id')).rows).toEqual(beforeLedger);
    await actor(tutor);
    await db.query('SELECT tnm_private.lesson_no_show_adjudicate($1,$2,$3,$4::jsonb)', [tutor, id(14), 'no-show-appeal', JSON.stringify({ operationId: id(850), reason: 'Please review the original attendance evidence again' })]);
    await actor(admin);
    for (let i = 10; i < 15; i++) {
      await db.query("UPDATE public.lessons SET status='cancelled' WHERE id=$1", [id(i)]);
      await db.query('INSERT INTO public.lesson_cancellations VALUES($1,$2,clock_timestamp())', [id(i), id(800)]);
    }
    result = (await evaluate(true)).rows[0].data;
    expect(result).toMatchObject({ newClassAllowed: false, accountRestrictionDeferred: false, penaltyPosted: false });
    expect((await db.query('SELECT warning_type FROM tnm_private.tutor_class_warnings ORDER BY warning_type')).rows).toEqual([{ warning_type: 'verified_no_show_3' }, { warning_type: 'verified_no_show_5' }]);
    await adjudicate(14, 1, 'rejected');
    expect((await evaluate()).rows[0].data).toMatchObject({ verifiedNoShowLessons: 4, newClassAllowed: true, noShowPenaltyTotalRateBps: 1000 });
    expect((await db.query('SELECT * FROM tnm_private.lesson_no_show_decisions WHERE lesson_id=$1', [id(14)])).rows).toHaveLength(2);
    expect((await db.query('SELECT * FROM tnm_private.wallet_sandbox_operations')).rows).toHaveLength(0);
  });

  it('does not grant private raw tables or mutation RPCs to public clients', async () => {
    expect((await db.query<{ allowed: boolean }>("SELECT has_table_privilege('authenticated','tnm_private.lesson_attendance_decisions','SELECT') AS allowed")).rows[0].allowed).toBe(false);
    expect((await db.query<{ allowed: boolean }>("SELECT has_function_privilege('anon','tnm_private.lesson_attendance_adjudicate(uuid,uuid,uuid,text,jsonb)','EXECUTE') AS allowed")).rows[0].allowed).toBe(false);
  });

  it.each(['lesson_no_show_adjudicate(uuid,uuid,text,jsonb)', 'lesson_attendance_adjudicate(uuid,uuid,uuid,text,jsonb)', 'lesson_workflow(uuid,uuid,text,jsonb)'])('uses one sorted participant lock set, reloads the lesson and reauthorizes in %s (source contract)', async signature => {
    const definition = (await db.query<{ source: string }>('SELECT pg_get_functiondef($1::regprocedure) AS source', [`tnm_private.${signature}`])).rows[0].source;
    expect(definition).not.toContain('WHERE id=p_actor FOR UPDATE');
    const users = definition.indexOf('WHERE id IN(p_actor,l.tutor_user_id,l.learner_id) ORDER BY id FOR UPDATE');
    const lessonLock = definition.indexOf('WHERE x.id=p_lesson FOR UPDATE OF x');
    const reauthorize = signature.startsWith('lesson_workflow')
      ? definition.indexOf('lesson_workflow_access(p_actor,p_lesson)', users)
      : definition.indexOf('lesson_adjudication_access(p_actor,p_lesson,p_action)', users);
    expect(users).toBeGreaterThan(0); expect(lessonLock).toBeGreaterThan(users); expect(reauthorize).toBeGreaterThan(lessonLock);
    if (signature.startsWith('lesson_no_show_adjudicate')) expect(reauthorize).toBeLessThan(definition.indexOf('INSERT INTO tnm_private.lesson_no_show_decisions'));
  });

  it('returns the official request ID only in an authorized Admin attendance case', async () => {
    await lesson(10);
    expect((await db.query<{ data: { lessonId: string; requestId: string } }>('SELECT tnm_private.lesson_attendance_case($1,$2) AS data', [admin, id(10)])).rows[0].data).toMatchObject({ lessonId: id(10), requestId: request });
    await actor(learner);
    await expect(db.query('SELECT tnm_private.lesson_attendance_case($1,$2)', [learner, id(10)])).rejects.toMatchObject({ code: 'TF002' });
  });

  it('locks actor and Tutor together before evaluation request/FK locks and rechecks authorization (source contract)', async () => {
    const definition = (await db.query<{ source: string }>("SELECT pg_get_functiondef('tnm_private.tutor_class_evaluate(uuid,uuid,boolean)'::regprocedure) AS source")).rows[0].source;
    expect(definition).not.toContain('WHERE id=p_actor FOR UPDATE');
    const users = definition.indexOf('WHERE id IN(p_actor,v_tutor) ORDER BY id FOR UPDATE');
    const requestLock = definition.indexOf('WHERE id=p_request FOR UPDATE');
    const reload = definition.indexOf('SELECT t.user_id INTO v_tutor', requestLock);
    const reauthorize = definition.indexOf("current_setting('tnm.actor_user_id',true)", requestLock);
    expect(users).toBeGreaterThan(0); expect(requestLock).toBeGreaterThan(users);
    expect(reload).toBeGreaterThan(requestLock); expect(reauthorize).toBeGreaterThan(reload);
    expect(reauthorize).toBeLessThan(definition.indexOf('INSERT INTO tnm_private.tutor_class_evaluations'));
  });

  it('keeps evaluation reads owned and persistence Admin-only after the sorted lock change', async () => {
    await lesson(10); await actor(tutor);
    expect((await db.query<{ data: { requestId: string } }>('SELECT tnm_private.tutor_class_evaluate($1,$2,false) AS data', [tutor, request])).rows[0].data.requestId).toBe(request);
    await db.exec('SAVEPOINT denied');
    await expect(db.query('SELECT tnm_private.tutor_class_evaluate($1,$2,true)', [tutor, request])).rejects.toMatchObject({ code: 'TF002' });
    await db.exec('ROLLBACK TO SAVEPOINT denied'); await actor(outsider);
    await expect(db.query('SELECT tnm_private.tutor_class_evaluate($1,$2,false)', [outsider, request])).rejects.toMatchObject({ code: 'TF002' });
  });
});
