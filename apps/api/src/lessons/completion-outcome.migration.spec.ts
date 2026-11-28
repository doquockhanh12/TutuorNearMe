import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const id = (value: number) => `20000000-0000-4000-8000-${value.toString().padStart(12, '0')}`;
const migration = (file: string) => readFileSync(new URL(`../../../../supabase/migrations/${file}.sql`, import.meta.url), 'utf8');

describe('Learner teaching confirmation independently of report and checkout', () => {
  let db: PGlite;
  const learner = id(81);
  const session = id(82);
  const request = id(83);
  const answers = { tutorOnTime: false, tutorTaughtFullDuration: false };

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      GRANT USAGE ON SCHEMA tnm_private TO tnm_backend;
      CREATE TABLE public.users(id uuid PRIMARY KEY);
      CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY, status text, learner_id uuid);
      CREATE TABLE public.confirmed_schedule_slots(id uuid PRIMARY KEY, request_id uuid, learner_id uuid, tutor_id uuid,
        starts_at timestamptz, ends_at timestamptz, status text);
      CREATE TABLE public.lessons(id uuid PRIMARY KEY, request_id uuid, learner_id uuid, tutor_id uuid, confirmed_schedule_slot_id uuid,
        starts_at timestamptz, ends_at timestamptz, status text);
      CREATE TABLE tnm_private.request_tuition_reservations(request_id uuid PRIMARY KEY, status text, session_count int);
      CREATE TABLE tnm_private.lesson_completions(lesson_id uuid PRIMARY KEY, status text);
      CREATE TABLE tnm_private.lesson_attendance_effective_events(lesson_id uuid, event_type text, verification_result text);
      CREATE TABLE public.audit_logs(actor_user_id uuid, action text, entity_type text, entity_id uuid, metadata jsonb);
      CREATE FUNCTION tnm_private.lesson_workflow_access(p_actor uuid, p_lesson uuid) RETURNS boolean
        LANGUAGE sql STABLE AS $$ SELECT EXISTS(SELECT 1 FROM public.lessons l WHERE l.id=p_lesson AND l.learner_id=p_actor) $$;
      CREATE FUNCTION tnm_private.auth_v5_session_lookup(p_session uuid) RETURNS TABLE(account_id uuid, role text)
        LANGUAGE sql STABLE AS $$ SELECT '${learner}'::uuid, 'learner' WHERE p_session='${session}'::uuid $$;
      CREATE FUNCTION tnm_private.lesson_workflow_funded(uuid, uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
      CREATE FUNCTION tnm_private.request_tuition_lock(p_request uuid, p_authorize boolean) RETURNS public.tutoring_requests
        LANGUAGE sql AS $$ SELECT r.* FROM public.tutoring_requests r WHERE r.id=p_request FOR UPDATE $$;
    `);
    await db.exec(migration('20261127152001_lesson_completion_windows'));
    await db.exec(migration('20261127152004_learner_teaching_confirmation'));
    await db.query('INSERT INTO public.users VALUES ($1)', [learner]);
    await db.query('INSERT INTO public.tutoring_requests VALUES ($1,\'pending\',$2)', [request, learner]);
    await db.query('INSERT INTO tnm_private.request_tuition_reservations VALUES ($1,\'bound\',5)', [request]);
    const tutor = id(84);
    const clock = Date.now();
    for (const [lesson, start, end] of [[1, -6, -5], [2, -5, -4], [3, -4, -3], [4, 1, 2], [5, 5, 6]]) {
      const args = [id(lesson), request, learner, tutor,
        new Date(clock + start * 3600000), new Date(clock + end * 3600000)];
      await db.query('INSERT INTO public.confirmed_schedule_slots VALUES ($1,$2,$3,$4,$5,$6,\'confirmed\')', args);
      await db.query('INSERT INTO public.lessons VALUES ($1,$2,$3,$4,$1,$5,$6,\'scheduled\')', args);
    }
    await db.query('UPDATE public.tutoring_requests SET status=\'accepted\' WHERE id=$1', [request]);
    await db.query('SELECT set_config(\'tnm.actor_user_id\',$1,false)', [learner]);
  });
  afterAll(async () => { await db?.close(); });

  const apply = async (lesson: number, input: object, sessionId = session) => (await db.query<{ data: object }>(
    'SELECT tnm_private.confirm_lesson_teaching($1,$2,$3,$4) AS data', [learner, sessionId, id(lesson), {
      expectedRevision: 1, operationId: id(100 + lesson), decision: 'approve', assessment: 'My recorded assessment', ...input,
    }],
  )).rows[0].data;

  it('records a valid approval without a report, attendance, or full duration', async () => {
    await expect(apply(1, {}, id(85))).rejects.toMatchObject({ code: 'TF002' });
    await expect(apply(1, { tutorOnTime: true })).rejects.toMatchObject({ code: 'TF001' });
    await expect(apply(1, { ...answers, expectedRevision: 2 })).rejects.toMatchObject({ code: 'TF004' });
    await expect(apply(1, answers)).resolves.toMatchObject({ lessonId: id(1), status: 'completed', completionRevision: 1 });
    await expect(apply(1, { ...answers, operationId: id(150) })).rejects.toMatchObject({ code: 'TF004' });
    const { rows } = await db.query('SELECT * FROM tnm_private.lesson_teaching_outcomes');
    expect(rows).toMatchObject([{ lesson_id: id(1), tutor_on_time: false, tutor_taught_full_duration: false }]);
    expect((await db.query('SELECT * FROM tnm_private.lesson_completions')).rows).toEqual([]);
    expect((await db.query('SELECT * FROM tnm_private.lesson_attendance_effective_events')).rows).toEqual([]);
  });

  it('uses the first active group Lesson check-in, requires no checkout, and rejects extra answers', async () => {
    await db.query('INSERT INTO tnm_private.lesson_attendance_effective_events VALUES ($1,\'check_in\',\'verified\')', [id(1)]);
    await expect(apply(2, answers)).rejects.toMatchObject({ code: 'TF001' });
    await expect(apply(2, {})).resolves.toMatchObject({ lessonId: id(2), status: 'completed' });
    await expect(apply(3, { decision: 'decline' })).resolves.toMatchObject({ lessonId: id(3), status: 'not_completed' });
    await expect(apply(4, {})).rejects.toMatchObject({ code: 'TF004' });
    await db.query('UPDATE public.lessons SET status=\'cancelled\' WHERE id=$1', [id(5)]);
    await expect(apply(5, answers)).rejects.toMatchObject({ code: 'TF004' });
  });
});
