import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const migration = readFileSync(new URL('../../../supabase/migrations/20261020214738_api_spec_contract_alignment.sql', import.meta.url), 'utf8');
const learner = '00000000-0000-4000-8000-000000000001';
const tutor = '00000000-0000-4000-8000-000000000002';
const outsider = '00000000-0000-4000-8000-000000000003';
const profile = '00000000-0000-4000-8000-000000000004';
const post = '00000000-0000-4000-8000-000000000005';
const request = '00000000-0000-4000-8000-000000000006';
const lesson = '00000000-0000-4000-8000-000000000007';
const administrator = '00000000-0000-4000-8000-000000000008';

// Minimal prior-migration schema. External helper stubs below isolate the new SQL;
// this is actual embedded PostgreSQL execution, not a full migration-chain or financial integration test.
const dependencies = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE tnm_backend;
CREATE SCHEMA tnm_private;
CREATE TABLE public.users(id uuid PRIMARY KEY,role text,status text,identity_verification_status text);
CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY,user_id uuid,moderation_status text);
CREATE TABLE public.class_posts(id uuid PRIMARY KEY,learner_id uuid,status text,moderation_status text,session_minutes integer);
CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY,class_post_id uuid,status text);
CREATE TABLE public.lessons(id uuid PRIMARY KEY,request_id uuid,tutor_id uuid,learner_id uuid,status text,format text,starts_at timestamptz,ends_at timestamptz,latitude numeric,longitude numeric,fee_per_session_minor bigint,currency text);
CREATE TABLE public.lesson_cancellations(lesson_id uuid PRIMARY KEY,policy_version_id uuid,cancelled_at timestamptz,refund_amount_minor bigint,tutor_compensation_minor bigint,cancelled_by_user_id uuid);
CREATE TABLE public.audit_logs(actor_user_id uuid,action text,entity_type text,entity_id uuid,metadata jsonb);
CREATE TABLE public.financial_accounts(id uuid PRIMARY KEY,owner_user_id uuid,account_type text,currency text);
CREATE TABLE public.ledger_transactions(id uuid PRIMARY KEY,status text,transaction_type text);
CREATE TABLE public.ledger_entries(transaction_id uuid,financial_account_id uuid,amount_minor bigint);
CREATE TABLE tnm_private.wallet_sandbox_operations(id uuid PRIMARY KEY,lesson_id uuid,owner_user_id uuid,beneficiary_user_id uuid,kind text,status text,amount_minor bigint,currency text,initial_transaction_id uuid,final_transaction_id uuid,updated_at timestamptz);
CREATE TABLE tnm_private.request_tuition_allocations(lesson_id uuid,escrow_id uuid,request_id uuid,amount_minor bigint);
CREATE TABLE tnm_private.request_tuition_reservations(request_id uuid,status text,initial_transaction_id uuid);
CREATE TABLE tnm_private.lesson_evidence(id uuid PRIMARY KEY,lesson_id uuid,owner_user_id uuid,purpose text,object_path text,status text DEFAULT 'pending',sha256 text,size_bytes integer,mime_type text,uploaded_at timestamptz);
CREATE TABLE tnm_private.lesson_completions(lesson_id uuid PRIMARY KEY,status text);
CREATE TABLE tnm_private.lesson_completion_assessments(lesson_id uuid PRIMARY KEY,learner_user_id uuid,decision text,created_at timestamptz);
CREATE TABLE tnm_private.lesson_disputes(id uuid PRIMARY KEY,lesson_id uuid,status text);
CREATE TABLE tnm_private.lesson_dispute_decisions(dispute_id uuid PRIMARY KEY,admin_user_id uuid,outcome text,created_at timestamptz);
CREATE TABLE tnm_private.lesson_completion_evidence(evidence_id uuid);
CREATE TABLE tnm_private.lesson_dispute_evidence(evidence_id uuid);
CREATE TABLE tnm_private.lesson_attendance_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),lesson_id uuid,tutor_user_id uuid,event_type text,evidence_id uuid UNIQUE,recorded_at timestamptz DEFAULT clock_timestamp(),latitude numeric,longitude numeric,accuracy_m numeric,distance_m numeric,verification_result text,anomaly_flags jsonb);
CREATE FUNCTION tnm_private.validate_lesson_attendance_event() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
CREATE TRIGGER attendance_validate BEFORE INSERT ON tnm_private.lesson_attendance_events FOR EACH ROW EXECUTE FUNCTION tnm_private.validate_lesson_attendance_event();
-- Prior access predicate fixture: actor binding, active role, and actual lesson ownership.
CREATE FUNCTION tnm_private.lesson_workflow_access(p_actor uuid,p_lesson uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
 SELECT current_setting('tnm.actor_user_id',true)=p_actor::text AND EXISTS(SELECT 1 FROM public.users u JOIN public.lessons l ON l.id=p_lesson JOIN public.tutor_profiles t ON t.id=l.tutor_id
 WHERE u.id=p_actor AND u.status='active' AND ((u.role='learner' AND l.learner_id=u.id) OR (u.role='tutor' AND t.user_id=u.id) OR u.role='admin')) $$;
-- Explicit dependency stubs: no provider, ledger posting, or historical workflow success is established here.
CREATE FUNCTION tnm_private.wallet_sandbox_ready() RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION tnm_private.wallet_sandbox_authorize(uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION tnm_private.request_tuition_valid(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION tnm_private.lesson_workflow_funded(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION tnm_private.lesson_workflow(uuid,uuid,text,jsonb) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"dependencyStub":true}'::jsonb $$;
CREATE FUNCTION tnm_private.lesson_escrow_finalize_before_v3(uuid,uuid,text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE TABLE tnm_private.stub_post_calls(operation_id uuid);
CREATE FUNCTION tnm_private.wallet_sandbox_post(text,uuid,uuid,uuid,bigint,text) RETURNS uuid LANGUAGE plpgsql AS $$ BEGIN INSERT INTO tnm_private.stub_post_calls VALUES($2); RETURN gen_random_uuid(); END $$;
`;

describe('API spec migration in embedded PostgreSQL (external dependencies stubbed)', () => {
  let db: PGlite;
  const actor = async (id: string) => { await db.query("SELECT set_config('tnm.actor_user_id',$1,false)", [id]); };
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(dependencies);
    await db.exec(migration);
    await db.query(`INSERT INTO public.users VALUES($1,'learner','active','verified'),($2,'tutor','active','verified'),($3,'learner','active','verified'),($4,'admin','active','verified')`, [learner, tutor, outsider, administrator]);
    await db.query("INSERT INTO public.tutor_profiles VALUES($1,$2,'approved')", [profile, tutor]);
    await db.query("INSERT INTO public.class_posts VALUES($1,$2,'open','approved',90)", [post, learner]);
    await db.query("INSERT INTO public.tutoring_requests VALUES($1,$2,'draft')", [request, post]);
    await db.query("INSERT INTO public.lessons VALUES($1,$2,$3,$4,'scheduled','in_person','2000-01-01T09:00Z','2000-01-01T10:30Z',10.8,106.7,100000,'VND')", [lesson, request, profile, learner]);
  }, 60000);
  beforeEach(async () => { await db.exec('BEGIN'); await actor(learner); });
  afterEach(async () => { await db.exec('ROLLBACK'); });
  afterAll(async () => { await db?.close(); });

  it('executes proposal revisions, preserves history, and rejects weekly wraparound overlaps', async () => {
    const schedule = { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday: 1, startsAt: '09:00' }] };
    await db.query('SELECT tnm_private.set_class_post_schedule($1,$2::jsonb)', [post, JSON.stringify(schedule)]);
    await db.query('SELECT tnm_private.set_class_post_schedule($1,$2::jsonb)', [post, JSON.stringify({ ...schedule, slots: [{ weekday: 2, startsAt: '10:00' }] })]);
    const history = await db.query<{ revision: number; retired: boolean }>('SELECT revision,retired_at IS NOT NULL AS retired FROM tnm_private.class_post_schedule_proposals ORDER BY revision');
    expect(history.rows).toEqual([{ revision: 1, retired: true }, { revision: 2, retired: false }]);
    const summary = await db.query<{ data: any }>('SELECT tnm_private.class_post_schedule_public($1) AS data', [post]);
    expect(summary.rows[0].data).toMatchObject({ sessionsPerWeek: 1, totalLessons: 4, weeklySlots: [{ weekday: 2, startsAt: '10:00' }] });
    await db.exec('SAVEPOINT overlap');
    await expect(db.query('SELECT tnm_private.set_class_post_schedule($1,$2::jsonb)', [post, JSON.stringify({ ...schedule, slots: [{ weekday: 7, startsAt: '23:30' }, { weekday: 1, startsAt: '00:15' }] })])).rejects.toMatchObject({ code: 'TF001' });
    await db.exec('ROLLBACK TO SAVEPOINT overlap');
    expect((await db.query('SELECT * FROM tnm_private.class_post_schedule_proposals')).rows).toHaveLength(2);
  });

  it('executes attendance capture and an actor-scoped summary without raw GPS or storage paths', async () => {
    await actor(tutor);
    for (const eventType of ['check_in', 'check_out']) {
      const evidenceId = crypto.randomUUID();
      await db.query("INSERT INTO tnm_private.lesson_evidence(id,lesson_id,owner_user_id,purpose,object_path,status,sha256,size_bytes,mime_type,uploaded_at) VALUES($1,$2,$3,'attendance','private/photo.png','ready',repeat('a',64),100,'image/png',clock_timestamp())", [evidenceId, lesson, tutor]);
      const captured = await db.query<{ data: any }>("SELECT tnm_private.lesson_workflow($1,$2,'attendance',$3::jsonb) AS data", [tutor, lesson, JSON.stringify({ operationId: crypto.randomUUID(), eventType, evidenceId, latitude: 10.81, longitude: 106.71, accuracyM: 15 })]);
      expect(captured.rows[0].data).toMatchObject({ eventType, verificationResult: 'review_required' });
      expect(captured.rows[0].data.distanceM).toBeGreaterThan(0);
    }
    await actor(learner);
    const summary = await db.query<{ data: any }>('SELECT tnm_private.lesson_attendance_summary($1,$2) AS data', [learner, lesson]);
    expect(summary.rows[0].data).toMatchObject({ format: 'in_person', events: [{ verificationResult: 'review_required' }, { verificationResult: 'review_required' }] });
    const response = JSON.stringify(summary.rows[0].data);
    for (const privateField of ['latitude', 'longitude', 'accuracy_m', 'private/photo.png', 'object_path']) expect(response).not.toContain(privateField);
    await actor(outsider);
    expect((await db.query<{ data: any }>('SELECT tnm_private.lesson_attendance_summary($1,$2) AS data', [outsider, lesson])).rows[0].data).toBeNull();
  });

  it('keeps the original class deadline after an approved lesson is later disputed and resolved', async () => {
    await db.query("INSERT INTO tnm_private.lesson_completion_assessments VALUES($1,$2,'approve','2000-01-01T11:00Z')", [lesson, learner]);
    await db.query("INSERT INTO tnm_private.lesson_completions VALUES($1,'completion_confirmed')", [lesson]);
    const ended = async () => (await db.query<{ ended: Date }>('SELECT tnm_private.class_teaching_ended_at($1) AS ended', [request])).rows[0].ended;
    const original = await ended();
    await db.query("UPDATE tnm_private.lesson_completions SET status='disputed' WHERE lesson_id=$1", [lesson]);
    const dispute = crypto.randomUUID();
    await db.query("INSERT INTO tnm_private.lesson_disputes VALUES($1,$2,'open')", [dispute, lesson]);
    expect(await ended()).toEqual(original);
    await db.query("INSERT INTO tnm_private.lesson_dispute_decisions VALUES($1,$2,'refund','2000-01-03T11:00Z')", [dispute, administrator]);
    expect(await ended()).toEqual(original);
  });

  it('skips non-refundable cancellations before LIMIT so an eligible later refund reaches its posting stub', async () => {
    const available = crypto.randomUUID(), escrow = crypto.randomUUID();
    await db.query("INSERT INTO public.financial_accounts VALUES($1,$2,'user_available','VND'),($3,NULL,'escrow_liability','VND')", [available, learner, escrow]);
    const operations: string[] = [];
    for (const [index, refund] of [0, 100000].entries()) {
      const id = index ? crypto.randomUUID() : lesson, op = crypto.randomUUID(), tx = crypto.randomUUID(); operations.push(op);
      if (index) await db.query("INSERT INTO public.lessons SELECT $1,request_id,tutor_id,learner_id,'cancelled',format,starts_at+interval '1 day',ends_at+interval '1 day',latitude,longitude,fee_per_session_minor,currency FROM public.lessons WHERE id=$2", [id, lesson]);
      else await db.query("UPDATE public.lessons SET status='cancelled' WHERE id=$1", [id]);
      await db.query("INSERT INTO public.lesson_cancellations VALUES($1,$2,'2000-01-04T10:00Z',$3,0,$4)", [id, crypto.randomUUID(), refund, learner]);
      await db.query("INSERT INTO public.ledger_transactions VALUES($1,'posted','escrow_hold')", [tx]);
      await db.query('INSERT INTO public.ledger_entries VALUES($1,$2,-100000),($1,$3,100000)', [tx, available, escrow]);
      await db.query("INSERT INTO tnm_private.wallet_sandbox_operations VALUES($1,$2,$3,$4,'escrow','held',100000,'VND',$5,NULL,NULL)", [op, id, learner, tutor, tx]);
    }
    expect((await db.query<{ count: number }>('SELECT tnm_private.finalize_due_lesson_escrows(1) AS count')).rows[0].count).toBe(1);
    expect((await db.query('SELECT operation_id FROM tnm_private.stub_post_calls')).rows).toEqual([{ operation_id: operations[1] }]);
    expect((await db.query('SELECT status FROM tnm_private.wallet_sandbox_operations WHERE id=$1', [operations[0]])).rows).toEqual([{ status: 'held' }]);
  });
});
