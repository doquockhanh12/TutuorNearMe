import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const id = (value: number) => `20000000-0000-4000-8000-${value.toString().padStart(12, '0')}`;
const migration = (file: string) => readFileSync(new URL(`../../../../supabase/migrations/${file}.sql`, import.meta.url), 'utf8');

describe('Learner teaching confirmation independently of report and checkout', () => {
  let db: PGlite;
  const learner = id(81);
  const session = id(82);
  const request = id(83);
  const tutorProfile = id(84);
  const tutor = id(86);
  const tutorSession = id(87);
  const answers = { tutorOnTime: false, tutorTaughtFullDuration: false };

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      GRANT USAGE ON SCHEMA tnm_private TO tnm_backend;
      CREATE TABLE public.users(id uuid PRIMARY KEY, role text DEFAULT 'learner', status text DEFAULT 'active');
      CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY,user_id uuid);
      CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY, status text, learner_id uuid, tutor_id uuid);
      CREATE TABLE public.confirmed_schedule_slots(id uuid PRIMARY KEY, request_id uuid, learner_id uuid, tutor_id uuid,
        starts_at timestamptz, ends_at timestamptz, status text);
      CREATE TABLE public.lessons(id uuid PRIMARY KEY, request_id uuid, learner_id uuid, tutor_id uuid, confirmed_schedule_slot_id uuid,
        starts_at timestamptz, ends_at timestamptz, status text, completed_at timestamptz);
      CREATE TABLE tnm_private.request_tuition_reservations(request_id uuid PRIMARY KEY, status text, session_count int);
      CREATE TABLE tnm_private.lesson_completions(lesson_id uuid PRIMARY KEY, status text);
      CREATE TABLE tnm_private.class_appeal_cases(id uuid PRIMARY KEY, request_id uuid, lesson_id uuid, issue_kind text,
        subject_id uuid, responsible_account_id uuid, resolved_at timestamptz, reopened_at timestamptz, finalized_at timestamptz,
        original_reconsideration_deadline_at timestamptz, early_finalized_at timestamptz, revision integer DEFAULT 1);
      CREATE TABLE tnm_private.class_appeal_decisions(id uuid, case_id uuid, phase text, outcome text,
        PRIMARY KEY(case_id,phase), UNIQUE(case_id,id));
      CREATE TABLE tnm_private.class_financial_settlements(request_id uuid);
      CREATE TABLE tnm_private.lesson_attendance_effective_events(lesson_id uuid, event_type text, verification_result text);
      CREATE TABLE public.audit_logs(actor_user_id uuid, action text, entity_type text, entity_id uuid, metadata jsonb);
      CREATE FUNCTION tnm_private.lesson_workflow_access(p_actor uuid, p_lesson uuid) RETURNS boolean
        LANGUAGE sql STABLE AS $$ SELECT EXISTS(SELECT 1 FROM public.lessons l WHERE l.id=p_lesson AND l.learner_id=p_actor) $$;
      CREATE FUNCTION tnm_private.auth_v5_session_lookup(p_session uuid) RETURNS TABLE(account_id uuid, role text, expires_at timestamptz)
        LANGUAGE sql STABLE AS $$
          SELECT a.account_id,a.role,clock_timestamp()+interval '1 hour'
          FROM (VALUES ('${learner}'::uuid,'learner','${session}'::uuid),('${tutor}'::uuid,'tutor','${tutorSession}'::uuid)) a(account_id,role,session_id)
          WHERE a.session_id=p_session $$;
      CREATE FUNCTION tnm_private.canonical_teaching_appeal_read(uuid,uuid,uuid) RETURNS jsonb LANGUAGE sql AS $$
        SELECT '{}'::jsonb FROM tnm_private.class_appeal_cases c JOIN public.tutoring_requests r ON r.id=c.request_id
          JOIN public.tutor_profiles t ON t.id=r.tutor_id WHERE c.id=$2 AND $1 IN (r.learner_id,t.user_id) $$;
      CREATE FUNCTION tnm_private.class_appeal_pending_reconsideration(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
      CREATE FUNCTION tnm_private.lesson_workflow_funded(uuid, uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
      CREATE FUNCTION tnm_private.wallet_sandbox_ready() RETURNS void LANGUAGE sql AS $$ SELECT $$;
      CREATE FUNCTION tnm_private.request_tuition_lock(p_request uuid, p_authorize boolean) RETURNS public.tutoring_requests
        LANGUAGE sql AS $$ SELECT r.* FROM public.tutoring_requests r WHERE r.id=p_request FOR UPDATE $$;
    `);
    await db.exec(migration('20261127152001_lesson_completion_windows'));
    await db.exec(migration('20261127152004_learner_teaching_confirmation'));
    await db.exec(migration('20261127152007_teaching_completion_timeout'));
    await db.exec(migration('20261128107000_project_lesson_terminal_outcomes'));
    await db.exec(migration('20261129132000_lock_completion_after_canonical_decision'));
    await db.query('INSERT INTO public.users(id) VALUES ($1)', [learner]);
    await db.query("INSERT INTO public.users(id,role) VALUES ($1,'tutor')", [tutor]);
    await db.query('INSERT INTO public.tutoring_requests VALUES ($1,\'pending\',$2,$3)', [request, learner, tutorProfile]);
    await db.query('INSERT INTO tnm_private.request_tuition_reservations VALUES ($1,\'bound\',5)', [request]);
    await db.query('INSERT INTO public.tutor_profiles VALUES($1,$2)', [tutorProfile, tutor]);
    const bilateral = migration('20261128035300_bilateral_appeal_decision_acceptance');
    const bilateralCommands = bilateral.match(/CREATE TABLE tnm_private\.class_appeal_decision_acceptances[\s\S]+(?=CREATE FUNCTION tnm_private\.class_settlement_appeal_gate)/)?.[0];
    if (!bilateralCommands) throw new Error('Bilateral decision acceptance SQL not found');
    await db.exec(bilateralCommands);
    const clock = Date.now();
    for (const [lesson, start, end] of [[1, -6, -5], [2, -5, -4], [3, -4, -3], [4, 1, 2], [5, 5, 6]]) {
      const args = [id(lesson), request, learner, tutorProfile,
        new Date(clock + start * 3600000), new Date(clock + end * 3600000)];
      await db.query('INSERT INTO public.confirmed_schedule_slots VALUES ($1,$2,$3,$4,$5,$6,\'confirmed\')', args);
      await db.query('INSERT INTO public.lessons VALUES ($1,$2,$3,$4,$1,$5,$6,\'scheduled\',NULL)', args);
    }
    await db.query('UPDATE public.tutoring_requests SET status=\'accepted\' WHERE id=$1', [request]);
    await db.query('SELECT set_config(\'tnm.actor_user_id\',$1,false)', [learner]);
  });
  beforeEach(async () => { await db.exec('BEGIN'); });
  afterEach(async () => { await db.exec('ROLLBACK'); });
  afterAll(async () => { await db?.close(); });

  const apply = async (lesson: number, input: object, sessionId = session) => (await db.query<{ data: object }>(
    'SELECT tnm_private.confirm_lesson_teaching($1,$2,$3,$4) AS data', [learner, sessionId, id(lesson), {
      expectedRevision: 1, operationId: id(100 + lesson), decision: 'approve', assessment: 'My recorded assessment', ...input,
    }],
  )).rows[0].data;

  async function denied(work: () => Promise<unknown>, code: string) {
    await db.exec('SAVEPOINT denied');
    try {
      await expect(work()).rejects.toMatchObject({ code });
    } finally {
      await db.exec('ROLLBACK TO SAVEPOINT denied; RELEASE SAVEPOINT denied');
    }
  }

  it('records a valid approval without a report, attendance, or full duration', async () => {
    await denied(() => apply(1, {}, id(85)), 'TF002');
    await denied(() => apply(1, { tutorOnTime: true }), 'TF001');
    await denied(() => apply(1, { ...answers, expectedRevision: 2 }), 'TF004');
    await expect(apply(1, answers)).resolves.toMatchObject({ lessonId: id(1), status: 'completed', completionRevision: 1 });
    await denied(() => apply(1, { ...answers, operationId: id(150) }), 'TF004');
    const { rows } = await db.query('SELECT * FROM tnm_private.lesson_teaching_outcomes');
    expect(rows).toMatchObject([{ lesson_id: id(1), tutor_on_time: false, tutor_taught_full_duration: false }]);
    expect((await db.query('SELECT * FROM tnm_private.lesson_completions')).rows).toEqual([]);
    expect((await db.query('SELECT * FROM tnm_private.lesson_attendance_effective_events')).rows).toEqual([]);
  });

  it('uses the first active group Lesson check-in, requires no checkout, and rejects extra answers', async () => {
    await db.query('INSERT INTO tnm_private.lesson_attendance_effective_events VALUES ($1,\'check_in\',\'verified\')', [id(1)]);
    await denied(() => apply(2, answers), 'TF001');
    await expect(apply(2, {})).resolves.toMatchObject({ lessonId: id(2), status: 'completed' });
    await expect(apply(3, { decision: 'decline' })).resolves.toMatchObject({ lessonId: id(3), status: 'not_completed' });
    await denied(() => apply(4, {}), 'TF004');
    await db.query('UPDATE public.lessons SET status=\'cancelled\' WHERE id=$1', [id(5)]);
    await denied(() => apply(5, answers), 'TF004');
  });

  it('times out only an unanswered lesson and preserves both learner outcomes on worker replay', async () => {
    await expect(apply(1, answers)).resolves.toMatchObject({ status: 'completed' });
    await expect(apply(3, { decision: 'decline' })).resolves.toMatchObject({ status: 'not_completed' });
    const originals = () => db.query(`SELECT * FROM tnm_private.lesson_teaching_outcomes
      WHERE lesson_id=ANY($1::uuid[]) ORDER BY lesson_id`, [[id(1), id(3)]]);
    const before = (await originals()).rows;

    // Model an elapsed deadline in this isolated fixture without changing the database clock.
    await db.query(`UPDATE tnm_private.lesson_completion_windows SET deadline_at=clock_timestamp()-interval '1 minute'
      WHERE lesson_id=ANY($1::uuid[])`, [[id(1), id(2), id(3)]]);
    const finalize = () => db.query('SELECT tnm_private.finalize_due_teaching_outcomes() AS written');
    expect((await finalize()).rows).toEqual([{ written: 1 }]);
    expect((await originals()).rows).toEqual(before);
    expect((await db.query(`SELECT lesson_id,outcome,source FROM tnm_private.lesson_teaching_outcomes WHERE source='deadline'`)).rows)
      .toEqual([{ lesson_id: id(2), outcome: 'not_completed', source: 'deadline' }]);
    await denied(() => apply(2, answers), 'TF004');
    expect((await finalize()).rows).toEqual([{ written: 0 }]);
    expect((await originals()).rows).toEqual(before);
    expect((await db.query(`SELECT entity_id FROM public.audit_logs WHERE action='lesson.teaching.deadline'`)).rows)
      .toEqual([{ entity_id: id(2) }]);
  });

  it.each(['initial', 'final'])('rejects ordinary confirmation after a canonical %s ruling becomes final', async phase => {
    if (phase === 'final') {
      // The original gap until the next class can exceed the reconsideration window.
      const group = [[id(1), id(2), id(3)]];
      await db.query(`UPDATE public.lessons SET starts_at=starts_at-interval '3 days',ends_at=ends_at-interval '3 days'
        WHERE id=ANY($1::uuid[])`, group);
      await db.query(`UPDATE public.confirmed_schedule_slots SET starts_at=starts_at-interval '3 days',ends_at=ends_at-interval '3 days'
        WHERE id=ANY($1::uuid[])`, group);
      await db.query(`UPDATE tnm_private.lesson_completion_windows SET opens_at=opens_at-interval '3 days'
        WHERE lesson_id=ANY($1::uuid[])`, group);
    }
    await db.query(`INSERT INTO tnm_private.class_appeal_cases
      (id,request_id,lesson_id,issue_kind,subject_id,resolved_at,reopened_at,finalized_at,original_reconsideration_deadline_at)
      VALUES ($1,$2,$3,'teaching_outcome',$3,
        CASE WHEN $5='final' THEN clock_timestamp()-interval '2 days' ELSE clock_timestamp()-interval '2 minutes' END,
        CASE WHEN $5='final' THEN clock_timestamp()-interval '36 hours' END,
        CASE WHEN $5='final' THEN clock_timestamp() END,
        CASE WHEN $5='final' THEN clock_timestamp()-interval '1 day' ELSE clock_timestamp()+interval '1 day' END),
        ($4,$2,$6,'teaching_outcome',$6,clock_timestamp()-interval '1 minute',NULL,NULL,clock_timestamp()+interval '1 day')`,
      [id(160), request, id(1), id(161), phase, id(2)]);
    await db.query(`INSERT INTO tnm_private.class_appeal_decisions VALUES
      ($1,$2,$3,'not_completed'),($4,$5,'initial','not_completed')`, [id(162), id(160), phase, id(163), id(161)]);
    if (phase === 'initial') {
      const accept = async (actor: string, actorSession: string, operation: number) => {
        await db.query("SELECT set_config('tnm.actor_user_id',$1,true)", [actor]);
        return (await db.query<{ data: object }>('SELECT tnm_private.accept_class_appeal_decision($1,$2,$3,$4,$5) AS data',
          [actor, actorSession, id(160), id(162), id(operation)])).rows[0].data;
      };
      expect(await accept(learner, session, 164)).toMatchObject({ finalizedAt: null });
      expect(await accept(tutor, tutorSession, 165)).toMatchObject({ finalizedAt: expect.any(String),
        decisionAcceptance: { acceptedRoles: ['learner', 'tutor'], finalizedByAgreement: true } });
      await db.query("SELECT set_config('tnm.actor_user_id',$1,true)", [learner]);
    } else {
      await db.query("INSERT INTO tnm_private.class_appeal_decisions VALUES ($1,$2,'initial','completed')", [id(166), id(160)]);
    }
    expect((await db.query(`SELECT c.finalized_at<w.deadline_at AS before_deadline
      FROM tnm_private.class_appeal_cases c JOIN tnm_private.lesson_completion_windows w ON w.lesson_id=c.lesson_id
      WHERE c.id=$1`, [id(160)])).rows).toEqual([{ before_deadline: true }]);
    const status = () => db.query('SELECT outcome,physically_cancelled FROM tnm_private.lesson_participant_status($1,$2)', [learner,id(1)]);
    expect((await status()).rows).toEqual([{ outcome: 'not_completed', physically_cancelled: false }]);
    await denied(() => apply(1, answers), 'TF004');
    expect((await status()).rows).toEqual([{ outcome: 'not_completed', physically_cancelled: false }]);
    expect((await db.query('SELECT lesson_id FROM tnm_private.lesson_teaching_outcomes WHERE lesson_id=$1', [id(1)])).rows).toEqual([]);
    // A publication that can still be reconsidered does not itself make the original outcome immutable.
    await expect(apply(2, answers)).resolves.toMatchObject({ status: 'completed' });
  });
});
