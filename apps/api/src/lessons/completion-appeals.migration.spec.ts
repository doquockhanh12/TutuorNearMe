import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const id = (value: number) => `30000000-0000-4000-8000-${value.toString().padStart(12, '0')}`;
const migration = (file: string) => readFileSync(new URL(`../../../../supabase/migrations/${file}.sql`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

describe('early teaching appeals and class HOLD', () => {
  let db: PGlite;
  const learner = id(1), tutor = id(2), request = id(3), lesson = id(4), allocation = id(5), profile = id(6), admin = id(7);

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      GRANT USAGE ON SCHEMA tnm_private TO tnm_backend;
      CREATE TABLE public.users(id uuid PRIMARY KEY, status text DEFAULT 'active', role text);
      CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY, user_id uuid);
      CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY, status text, learner_id uuid, tutor_id uuid);
      CREATE TABLE public.confirmed_schedule_slots(id uuid PRIMARY KEY, request_id uuid, learner_id uuid,
        tutor_id uuid, starts_at timestamptz, ends_at timestamptz, status text);
      CREATE TABLE public.lessons(id uuid PRIMARY KEY, request_id uuid, learner_id uuid, tutor_id uuid,
        confirmed_schedule_slot_id uuid, starts_at timestamptz, ends_at timestamptz, status text);
      CREATE TABLE tnm_private.request_tuition_reservations(request_id uuid PRIMARY KEY, status text, session_count int);
      CREATE TABLE tnm_private.request_tuition_allocations(request_id uuid, lesson_id uuid PRIMARY KEY, escrow_id uuid);
      CREATE TABLE tnm_private.wallet_sandbox_operations(id uuid PRIMARY KEY, status text, final_transaction_id uuid);
      CREATE TABLE tnm_private.lesson_disputes(lesson_id uuid PRIMARY KEY, status text);
      CREATE TABLE tnm_private.lesson_evidence(id uuid PRIMARY KEY, lesson_id uuid, owner_user_id uuid, status text, sha256 char(64),
        object_path text DEFAULT 'fixture.png', watermark_object_path text);
      CREATE TABLE tnm_private.lesson_teaching_outcomes(lesson_id uuid PRIMARY KEY, outcome text);
      CREATE TABLE public.notifications(recipient_id uuid, type text, title text, body text);
      CREATE TABLE public.audit_logs(actor_user_id uuid, action text, entity_type text, entity_id uuid, metadata jsonb);
      CREATE FUNCTION tnm_private.lesson_workflow_access(p_actor uuid,p_lesson uuid) RETURNS boolean LANGUAGE sql AS $$
        SELECT p_actor IN ('${learner}'::uuid,'${tutor}'::uuid,'${admin}'::uuid) AND p_lesson='${lesson}'::uuid $$;
      CREATE FUNCTION tnm_private.admin_actor_ready() RETURNS boolean LANGUAGE sql AS
        $$ SELECT current_setting('tnm.actor_user_id',true) = '${admin}' $$;
      CREATE FUNCTION tnm_private.wallet_sandbox_ready() RETURNS void LANGUAGE plpgsql AS $$ BEGIN RETURN; END $$;
      CREATE FUNCTION tnm_private.auth_v5_session_lookup(p_session uuid) RETURNS TABLE(account_id uuid, role text, expires_at timestamptz)
        LANGUAGE sql AS $$ SELECT id,role,'infinity'::timestamptz FROM public.users WHERE id=p_session $$;
      CREATE FUNCTION tnm_private.request_tuition_lock(p_request uuid, p_authorize boolean) RETURNS public.tutoring_requests
        LANGUAGE sql AS $$ SELECT r.* FROM public.tutoring_requests r WHERE r.id=p_request FOR UPDATE $$;
      CREATE FUNCTION tnm_private.lesson_workflow_funded(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
      CREATE FUNCTION tnm_private.lesson_workflow_before_camera_capture(uuid,uuid,text,jsonb) RETURNS jsonb
        LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;
      CREATE FUNCTION tnm_private.lesson_workflow(p_actor uuid,p_lesson uuid,p_action text,p_body jsonb) RETURNS jsonb
        LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
      BEGIN
       RETURN tnm_private.lesson_workflow_before_camera_capture(p_actor,p_lesson,p_action,p_body);
      END $$;
    `);
    for (const file of ['20261127152001_lesson_completion_windows', '20261127152003_canonical_lesson_appeal_holds',
      '20261127152006_early_teaching_appeal_intake', '20261127191207_canonical_appeal_admin_lifecycle',
      '20261127191414_canonical_appeal_admin_projection']) await db.exec(migration(file));

    await db.query("INSERT INTO public.users(id,role) VALUES ($1,'learner'),($2,'tutor'),($3,'admin')", [learner, tutor, admin]);
    await db.query('INSERT INTO public.tutor_profiles VALUES ($1,$2)', [profile, tutor]);
    await db.query('INSERT INTO public.tutoring_requests VALUES ($1,\'pending\',$2,$3)', [request, learner, profile]);
    await db.query('INSERT INTO tnm_private.request_tuition_reservations VALUES ($1,\'bound\',1)', [request]);
    await db.query(`INSERT INTO public.confirmed_schedule_slots VALUES ($1,$2,$3,$4,now()-interval '2 hours',now()-interval '1 hour','confirmed')`, [lesson, request, learner, profile]);
    await db.query(`INSERT INTO public.lessons SELECT id,request_id,learner_id,tutor_id,id,starts_at,ends_at,'scheduled' FROM public.confirmed_schedule_slots`);
    await db.query('INSERT INTO tnm_private.request_tuition_allocations VALUES ($1,$2,$3)', [request, lesson, allocation]);
    await db.query('INSERT INTO tnm_private.wallet_sandbox_operations VALUES ($1,\'held\',NULL)', [allocation]);
    await db.query('INSERT INTO tnm_private.lesson_evidence(id,lesson_id,owner_user_id,status,sha256) VALUES ($1,$2,$3,\'ready\',$4)', [id(10), lesson, learner, 'f'.repeat(64)]);
    await db.query('UPDATE public.tutoring_requests SET status=\'accepted\' WHERE id=$1', [request]);
  });

  afterAll(async () => { await db?.close(); });

  async function submit(actor: string, operation: number, reason: string, evidenceIds?: string[], session = actor) {
    await db.query('SELECT set_config(\'tnm.actor_user_id\',$1,false)', [actor]);
    return (await db.query<{ data: { canonicalCaseId: string; queuedAt: string; reviewDeadlineAt: string } }>(
      'SELECT tnm_private.submit_early_teaching_appeal($1,$2,$3,$4) AS data', [actor, session, lesson, {
        operationId: id(operation), expectedRevision: 1, reason, evidenceIds,
      }],
    )).rows[0].data;
  }

  it('queues once, attributes two submissions, and places an immediate hold without changing escrow', async () => {
    await expect(submit(tutor, 20, 'Independent reason', [id(10)])).rejects.toMatchObject({ code: 'TF001' });
    await expect(submit(tutor, 20, 'Independent reason', undefined, learner)).rejects.toMatchObject({ code: 'TF002' });
    const first = await submit(learner, 21, 'Learner evidence-backed reason', [id(10)]);
    const second = await submit(tutor, 22, 'Independent Tutor reason');
    expect(second.canonicalCaseId).toBe(first.canonicalCaseId);
    expect(second.queuedAt).toBe(first.queuedAt);
    expect(Date.parse(first.reviewDeadlineAt) - Date.parse(first.queuedAt)).toBe(86400000);
    await expect(submit(learner, 23, 'Learner evidence-backed reason', [id(10)])).rejects.toMatchObject({ code: 'TF004' });
    const hold = await db.query('SELECT tnm_private.lesson_settlement_has_appeal_hold($1,$2) AS holds', [request, lesson]);
    expect(hold.rows).toEqual([{ holds: true }]);
    const notified = await db.query('SELECT recipient_id FROM public.notifications');
    expect(notified.rows).toEqual([{ recipient_id: tutor }]);
    expect((await db.query('SELECT status,final_transaction_id FROM tnm_private.wallet_sandbox_operations')).rows)
      .toEqual([{ status: 'held', final_transaction_id: null }]);
    await db.exec('SET ROLE tnm_backend');
    try {
      await expect(db.query('SELECT * FROM tnm_private.class_appeal_cases')).rejects.toMatchObject({ code: '42501' });
      await expect(db.query('SELECT tnm_private.lesson_workflow($1,$2,\'dispute\',\'{}\'::jsonb)', [tutor, lesson]))
        .rejects.toMatchObject({ code: 'TF004' });
    } finally { await db.exec('RESET ROLE'); }
  });

  it('maintains both actors’ original reconsideration window and holds until a final decision', async () => {
    const { canonicalCaseId } = (await db.query<{ canonicalCaseId: string }>(
      'SELECT id AS "canonicalCaseId" FROM tnm_private.class_appeal_cases',
    )).rows[0];
    type Case = { revision: number; submissionId: string | null; queuedAt: string; reviewDeadlineAt: string;
      reconsiderationDeadlineAt: string | null; reopenedAt: string | null; finalizedAt: string | null };
    async function command(actor: string, action: string, operation: number, expectedRevision: number, body: object = {}) {
      await db.query('SELECT set_config(\'tnm.actor_user_id\',$1,false)', [actor]);
      return (await db.query<{ data: Case }>('SELECT tnm_private.canonical_teaching_appeal_mutate($1,$1,$2,$3,$4) AS data',
        [actor, canonicalCaseId, action, { operationId: id(operation), expectedRevision, ...body }])).rows[0].data;
    }
    const onHold = async () => (await db.query<{ held: boolean }>(
      'SELECT tnm_private.lesson_settlement_has_appeal_hold($1,$2) AS held', [request, lesson],
    )).rows[0].held;
    const reasons = { reason: 'Reason for the decision' };
    const initial = await command(admin, 'initial', 25, 2, { ...reasons, outcome: 'not_completed', evidenceIds: [id(10)] });
    expect(Date.parse(initial.reconsiderationDeadlineAt!)).toBeGreaterThan(Date.parse(initial.reviewDeadlineAt));
    expect(await onHold()).toBe(true);
    await expect(command(learner, 'reconsider', 26, 3, { ...reasons, evidenceIds: [id(10)] })).rejects.toMatchObject({ code: 'TF001' });
    await db.query('INSERT INTO tnm_private.lesson_evidence(id,lesson_id,owner_user_id,status,sha256) VALUES ($1,$2,$3,\'ready\',$4),($5,$2,$6,\'ready\',$7)',
      [id(30), lesson, learner, 'a'.repeat(64), id(31), tutor, 'b'.repeat(64)]);
    const one = await command(learner, 'reconsider', 27, 3, { ...reasons, evidenceIds: [id(30)] });
    const reopen = await command(admin, 'review_reconsideration', 28, 4, { ...reasons, submissionId: one.submissionId, accepted: true });
    expect(reopen.reopenedAt).not.toBeNull();
    expect(reopen.reconsiderationDeadlineAt).toBe(initial.reconsiderationDeadlineAt);
    await expect(command(admin, 'final', 29, 5, { ...reasons, outcome: 'completed' })).rejects.toMatchObject({ code: 'TF004' });
    const two = await command(tutor, 'reconsider', 32, 5, { ...reasons, evidenceIds: [id(31)] });
    expect(two.queuedAt).toBe(initial.queuedAt);
    await db.query(`UPDATE tnm_private.class_appeal_cases SET resolved_at=now()-interval '25 hours',
      original_reconsideration_deadline_at=now()-interval '1 hour' WHERE id=$1`, [canonicalCaseId]);
    await expect(command(tutor, 'reconsider', 33, 6, reasons)).rejects.toMatchObject({ code: 'TF004' });
    await expect(command(admin, 'final', 34, 6, { ...reasons, outcome: 'completed' })).rejects.toMatchObject({ code: 'TF004' });
    const reviewed = await command(admin, 'review_reconsideration', 35, 6, { ...reasons, submissionId: two.submissionId, accepted: true });
    expect(reviewed.reopenedAt).toBe(reopen.reopenedAt);
    const closed = await command(admin, 'final', 36, 7, { ...reasons, outcome: 'completed' });
    expect(closed.finalizedAt).not.toBeNull();
    expect(await onHold()).toBe(false);
    expect((await db.query('SELECT tnm_private.lesson_adjudicated_teaching_outcome($1) AS outcome', [lesson])).rows)
      .toEqual([{ outcome: 'completed' }]);
    const projection = await db.query<{ data: object }>('SELECT tnm_private.canonical_teaching_appeal_read($1,$2,NULL) AS data', [admin, canonicalCaseId]);
    expect(projection.rows[0].data).toMatchObject({ status: 'finalized', decisions: [{ phase: 'initial' }, { phase: 'final' }] });
    await expect(command(admin, 'initial', 37, 8, { ...reasons, outcome: 'not_completed' })).rejects.toMatchObject({ code: 'TF004' });
  });

  it('provides only scoped and linked ready case evidence', async () => {
    await db.query('SELECT set_config(\'tnm.actor_user_id\',$1,false)', [tutor]);
    const access = async (actor: string, evidence: number) => (await db.query<{ data: object | null }>(
      'SELECT tnm_private.canonical_teaching_appeal_evidence($1,$2,$3) AS data', [actor, lesson, id(evidence)],
    )).rows[0].data;
    expect(await access(tutor, 10)).toEqual({ object_path: 'fixture.png', watermark_object_path: null });
    expect(await access(tutor, 90)).toBeNull();
    expect(await access(learner, 10)).toBeNull();
  });

  describe('bilateral closure before the appeal deadlines', () => {
    let caseId: string;
    let decisionId: string;

    beforeAll(async () => {
      await db.exec(`CREATE TABLE tnm_private.class_financial_settlements(request_id uuid PRIMARY KEY);
        CREATE FUNCTION tnm_private.class_settlement_post_clean(p_request uuid) RETURNS uuid LANGUAGE plpgsql AS $$
          DECLARE v_closed timestamptz := now(); BEGIN PERFORM true;
          IF NOT FOUND OR clock_timestamp() <= v_closed + interval '24 hours' THEN RETURN NULL; END IF;
          RETURN p_request; END $$;
        CREATE FUNCTION tnm_private.try_settle_next_sandbox_class(uuid) RETURNS boolean LANGUAGE sql AS $$
          SELECT c.closed_at<v_observed-interval '24 hours' FROM (SELECT now() AS closed_at, now() AS v_observed, NULL::uuid request_id) c $$;
        CREATE FUNCTION tnm_private.class_evaluation_settled_at(p_request uuid) RETURNS boolean LANGUAGE sql AS $$
          SELECT tx.posted_at>closeout.closed_at+interval '24 hours'
          FROM (SELECT now() AS posted_at) tx CROSS JOIN (SELECT now() AS closed_at) closeout $$;`);
      await db.exec(migration('20261128035300_bilateral_appeal_decision_acceptance'));
      await db.exec(migration('20261128102000_keep_published_appeal_open_for_responses'));
      const row = (await db.query<{ case_id: string; id: string }>(
        "SELECT case_id,id FROM tnm_private.class_appeal_decisions WHERE phase='initial'",
      )).rows[0];
      caseId = row.case_id;
      decisionId = row.id;
      await db.exec(`DELETE FROM tnm_private.class_appeal_reconsideration_reviews;
        DELETE FROM tnm_private.class_appeal_submission_evidence WHERE submission_id IN
          (SELECT id FROM tnm_private.class_appeal_submissions WHERE submission_kind='reconsideration');
        DELETE FROM tnm_private.class_appeal_submissions WHERE submission_kind='reconsideration';
        DELETE FROM tnm_private.class_appeal_decisions WHERE phase='final';
        UPDATE tnm_private.class_appeal_cases SET resolved_at=now()-interval '1 minute',
          original_reconsideration_deadline_at=now()+interval '23 hours 59 minutes',reopened_at=NULL,finalized_at=NULL;`);
    }, 30_000);

    async function accept(actor: string, operation: number, decision = decisionId, session = actor) {
      await db.query("SELECT set_config('tnm.actor_user_id',$1,false)", [actor]);
      return (await db.query<{ data: object }>(
        'SELECT tnm_private.accept_class_appeal_decision($1,$2,$3,$4,$5) AS data',
        [actor, session, caseId, decision, id(operation)],
      )).rows[0].data;
    }

    const gate = async () => (await db.query<{ ready: boolean }>(
      "SELECT tnm_private.class_settlement_appeal_gate($1,now()-interval '1 minute',now()) AS ready", [request],
    )).rows[0].ready;
    async function respond(actor: string, operation: number, evidenceIds: string[]) {
      await db.query("SELECT set_config('tnm.actor_user_id',$1,false)", [actor]);
      const [{ revision }] = (await db.query<{ revision: number }>(
        'SELECT revision FROM tnm_private.class_appeal_cases WHERE id=$1', [caseId],
      )).rows;
      return (await db.query<{ data: object }>(
        "SELECT tnm_private.canonical_teaching_appeal_mutate($1,$1,$2,'respond',$3) AS data",
        [actor, caseId, { operationId: id(operation), expectedRevision: revision,
          reason: 'Additional explanation regarding the published decision', evidenceIds }],
      )).rows[0].data;
    }

    it('keeps one confirmation on HOLD and rejects an unbound decision or wrong actor', async () => {
      await expect(accept(admin, 40)).rejects.toMatchObject({ code: 'TF003' });
      await expect(accept(learner, 40, decisionId, tutor)).rejects.toMatchObject({ code: 'TF002' });
      await expect(accept(learner, 40, id(90))).rejects.toMatchObject({ code: 'TF004' });
      expect(await accept(learner, 40)).toMatchObject({ finalizedAt: null,
        decisionAcceptance: { acceptedRoles: ['learner'], finalizedByAgreement: false } });
      expect(await gate()).toBe(false);
    });

    it('accepts the other party’s ordinary response after publication and keeps the original reconsideration window', async () => {
      const readState = async () => (await db.query(`SELECT queued_at,original_reconsideration_deadline_at,reopened_at,finalized_at
        FROM tnm_private.class_appeal_cases WHERE id=$1`, [caseId])).rows[0];
      const state = await readState();
      await expect(respond(tutor, 45, [id(10)])).rejects.toMatchObject({ code:'TF001' });
      const response = await respond(tutor, 45, [id(31)]);
      expect(response).toMatchObject({ canonicalCaseId:caseId, submissionId:expect.any(String) });
      expect(await readState()).toEqual(state);
      expect((await db.query(`SELECT submission_kind,actor_account_id FROM tnm_private.class_appeal_submissions WHERE operation_id=$1`,
        [id(45)])).rows).toEqual([{submission_kind:'response',actor_account_id:tutor}]);
      expect(await gate()).toBe(false);
      await expect(respond(tutor, 46, [id(31)])).rejects.toMatchObject({ code:'TF004' });
    });

    it('rejects confirmation during reconsideration, then allows early closure and checks other case HOLD', async () => {
      await db.query(`INSERT INTO tnm_private.class_appeal_submissions(case_id,actor_account_id,actor_role,operation_id,
        submission_kind,submitted_at,reason) VALUES($1,$2,'tutor',$3,'reconsideration',now(),'New evidence requires review')`,
        [caseId, tutor, id(42)]);
      await expect(accept(tutor, 43)).rejects.toMatchObject({ code: 'TF004' });
      await db.query("DELETE FROM tnm_private.class_appeal_submissions WHERE operation_id=$1", [id(42)]);
      const confirmed = await accept(tutor, 43);
      expect(confirmed).toMatchObject({ finalizedAt: expect.any(String),
        decisionAcceptance: { acceptedRoles: ['learner', 'tutor'], finalizedByAgreement: true } });
      expect(await accept(tutor, 43)).toEqual(confirmed);
      expect(await gate()).toBe(true);
      await expect(respond(tutor, 47, [])).rejects.toMatchObject({ code:'TF004' });
      await db.query(`INSERT INTO tnm_private.class_appeal_cases(id,request_id,lesson_id,issue_kind,subject_id,affects_class_totals,
        queued_at,review_deadline_at) VALUES($1,$2,$3,'financial_calculation',$1,true,now(),now()+interval '24 hours')`,
        [id(44), request, lesson]);
      expect(await gate()).toBe(false);
    });

    it('still auto-finalizes silence after 24 hours and keeps the cutoff for classes without appeals', async () => {
      await db.query('DELETE FROM tnm_private.class_appeal_decision_acceptances WHERE case_id=$1', [caseId]);
      await db.query(`UPDATE tnm_private.class_appeal_cases SET finalized_at=NULL,early_finalized_at=NULL,
        resolved_at=now()-interval '25 hours',original_reconsideration_deadline_at=now()-interval '1 hour' WHERE id=$1`, [caseId]);
      await expect(respond(tutor, 48, [])).rejects.toMatchObject({ code:'TF004' });
      const result = await db.query('SELECT tnm_private.finalize_due_teaching_appeals() AS written');
      expect(result.rows).toEqual([{ written: 1 }]);
      expect((await db.query(`SELECT finalized_at IS NOT NULL AS finalized,early_finalized_at IS NULL AS auto
        FROM tnm_private.class_appeal_cases WHERE id=$1`, [caseId])).rows).toEqual([{ finalized: true, auto: true }]);
      expect((await db.query(`SELECT tnm_private.class_settlement_appeal_gate($1,now()-interval '1 minute',now()) AS ready`,
        [id(99)])).rows).toEqual([{ ready: false }]);
    });
  });
});
