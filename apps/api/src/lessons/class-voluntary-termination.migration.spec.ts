import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const migration = (name: string) => readFileSync(new URL(`../../../../supabase/migrations/${name}`, import.meta.url), 'utf8');
const voluntary = migration('20261127162826_voluntary_class_termination.sql');
const legal = migration('20261128106000_verified_legal_class_termination.sql');
const canonical = migration('20261127191207_canonical_appeal_admin_lifecycle.sql');

describe('voluntary termination at the official last Lesson start', () => {
  let db: PGlite;
  const [learner, tutor, profile, learnerSession, tutorSession] = Array.from({ length: 5 }, randomUUID);

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      CREATE TABLE public.users(id uuid PRIMARY KEY,role text,status text DEFAULT 'active');
      CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY,user_id uuid);
      CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY,learner_id uuid,tutor_id uuid,status text);
      CREATE TABLE public.confirmed_schedule_slots(id uuid PRIMARY KEY,status text,cancelled_at timestamptz,cancellation_reason text);
      CREATE TABLE public.lessons(id uuid PRIMARY KEY,request_id uuid,confirmed_schedule_slot_id uuid,
        starts_at timestamptz,ends_at timestamptz,status text,learner_id uuid,tutor_id uuid,completed_at timestamptz);
      CREATE TABLE public.lesson_cancellations(lesson_id uuid PRIMARY KEY,cancelled_by_role text,cancellation_code text,
        cancelled_at timestamptz,reason text,class_termination_id uuid);
      CREATE TABLE public.audit_logs(actor_user_id uuid,action text,entity_type text,entity_id uuid,metadata jsonb);
      CREATE TABLE public.notifications(recipient_id uuid,type text,title text,body text);
      CREATE TABLE tnm_private.test_sessions(id uuid,account_id uuid,role text,expires_at timestamptz);
      CREATE TABLE tnm_private.lesson_teaching_outcomes(lesson_id uuid PRIMARY KEY,outcome text,recorded_at timestamptz);
      CREATE TABLE tnm_private.class_appeal_cases(id uuid PRIMARY KEY,request_id uuid,lesson_id uuid,issue_kind text,
        subject_id uuid,responsible_account_id uuid,reopened_at timestamptz,finalized_at timestamptz);
      CREATE TABLE tnm_private.class_appeal_decisions(case_id uuid,phase text,outcome text,PRIMARY KEY(case_id,phase));
      CREATE FUNCTION tnm_private.auth_v5_session_lookup(uuid)
      RETURNS TABLE(account_id uuid,role text,expires_at timestamptz) LANGUAGE sql AS $$
        SELECT account_id,role,expires_at FROM tnm_private.test_sessions WHERE id=$1
      $$;
    `);
    await db.exec(voluntary.slice(voluntary.indexOf('CREATE TABLE tnm_private.class_terminations'),
      voluntary.indexOf('ALTER TABLE tnm_private.class_terminations')));
    await db.exec('ALTER TABLE tnm_private.class_terminations ADD COLUMN legal_decision_id uuid');
    await db.exec(voluntary.slice(voluntary.indexOf('CREATE FUNCTION tnm_private.class_termination_command'),
      voluntary.indexOf('REVOKE ALL ON FUNCTION tnm_private.class_termination_command')));
    await db.exec(legal.slice(legal.indexOf('CREATE FUNCTION pg_temp.patch_legal_termination'),
      legal.indexOf('CREATE FUNCTION tnm_private.verify_class_legal_termination')));
    await db.exec(canonical.slice(canonical.indexOf('CREATE FUNCTION tnm_private.lesson_adjudicated_teaching_outcome'),
      canonical.indexOf('CREATE FUNCTION tnm_private.class_appeal_pending_reconsideration')));
    await db.exec(migration('20261128107000_project_lesson_terminal_outcomes.sql'));
    await db.exec(migration('20261129131000_class_termination_ongoing_obligation.sql'));
    await db.query("INSERT INTO public.users (id,role) VALUES ($1,'learner'),($2,'tutor')", [learner, tutor]);
    await db.query('INSERT INTO public.tutor_profiles VALUES ($1,$2)', [profile, tutor]);
    await db.query(`INSERT INTO tnm_private.test_sessions VALUES ($1,$2,'learner',clock_timestamp()+interval '1 day'),
      ($3,$4,'tutor',clock_timestamp()+interval '1 day')`, [learnerSession, learner, tutorSession, tutor]);
  }, 30000);

  afterAll(async () => { await db?.close(); });

  async function seed(finalState: 'cancelled' | 'started') {
    const [request, earlier, final, earlierSlot, finalSlot] = Array.from({ length: 5 }, randomUUID);
    await db.query("INSERT INTO public.tutoring_requests VALUES ($1,$2,$3,'accepted')", [request, learner, profile]);
    await db.query("INSERT INTO public.confirmed_schedule_slots (id,status) VALUES ($1,'confirmed'),($2,$3)",
      [earlierSlot, finalSlot, finalState === 'cancelled' ? 'cancelled' : 'confirmed']);
    await db.query(`WITH times AS (SELECT clock_timestamp()+$6::int*interval '1 minute' AS boundary)
      INSERT INTO public.lessons (id,request_id,confirmed_schedule_slot_id,starts_at,ends_at,status,learner_id,tutor_id)
      SELECT $2::uuid,$1::uuid,$4::uuid,boundary-interval '30 minutes',boundary,$8,$9::uuid,$10::uuid FROM times
      UNION ALL SELECT $3::uuid,$1::uuid,$5::uuid,boundary,boundary+interval '30 minutes',$7,$9::uuid,$10::uuid FROM times`,
      [request, earlier, final, earlierSlot, finalSlot, finalState === 'cancelled' ? 15 : -1,
        finalState === 'cancelled' ? 'cancelled' : 'in_progress', finalState === 'cancelled' ? 'in_progress' : 'completed', learner, profile]);
    if (finalState === 'cancelled') {
      await db.query(`INSERT INTO public.lesson_cancellations VALUES
        ($1,'tutor','tutor_cancelled',clock_timestamp(),'absence_late',NULL)`, [final]);
    }
    return { request, earlier, final, earlierSlot, finalSlot };
  }

  const command = (request: string, actor: string, action: string, body: object = {}) => db.transaction(async tx => {
    await tx.query("SELECT set_config('tnm.actor_user_id',$1,true)", [actor]);
    const { rows } = await tx.query<{ data: { termination: unknown } }>(
      'SELECT tnm_private.class_termination_command($1,$2,$3,$4,$5) AS data',
      [actor, request, actor === learner ? learnerSession : tutorSession, action, JSON.stringify(body)],
    );
    return rows[0].data.termination;
  });

  async function recordAppeal(request: string, lesson: string, finalized: boolean) {
    const caseId = randomUUID();
    await db.query(`INSERT INTO tnm_private.class_appeal_cases (id,request_id,lesson_id,issue_kind,subject_id,reopened_at,finalized_at)
      VALUES ($1,$2,$3,'teaching_outcome',$3,
        CASE WHEN NOT $4::boolean THEN clock_timestamp() END, CASE WHEN $4::boolean THEN clock_timestamp() END)`,
      [caseId, request, lesson, finalized]);
    await db.query("INSERT INTO tnm_private.class_appeal_decisions VALUES ($1,'initial','not_completed')", [caseId]);
  }

  it('allows termination before the original last start while an earlier Lesson still has teaching obligations', async () => {
    const { request, earlier, final, earlierSlot, finalSlot } = await seed('cancelled');
    expect(await command(request, learner, 'request', { reason: 'Fixture voluntary cancellation' })).toMatchObject({
      status: 'awaiting_response',
    });
    expect((await db.query(`SELECT k.voluntary_cutoff=l.starts_at AS matches_original_final
      FROM tnm_private.class_terminations k JOIN public.lessons l ON l.request_id=k.request_id
      WHERE k.request_id=$1 AND l.id=$2`, [request, final])).rows).toEqual([{ matches_original_final: true }]);
    expect(await command(request, tutor, 'respond', { expectedRevision: 1, agreed: true })).toMatchObject({ status: 'effective' });
    expect((await db.query('SELECT status FROM public.lessons WHERE id=$1', [earlier])).rows).toEqual([{ status: 'in_progress' }]);
    expect((await db.query('SELECT status FROM public.confirmed_schedule_slots WHERE id=$1', [earlierSlot])).rows).toEqual([{ status: 'confirmed' }]);
    expect((await db.query('SELECT status FROM public.confirmed_schedule_slots WHERE id=$1', [finalSlot])).rows).toEqual([{ status: 'cancelled' }]);
    expect((await db.query('SELECT lesson_id,class_termination_id FROM public.lesson_cancellations WHERE lesson_id IN ($1,$2)',
      [earlier, final])).rows).toEqual([{ lesson_id: final, class_termination_id: null }]);
  });

  it.each(['completed', 'not_completed'])('keeps termination closed if the prior Lesson has final outcome %s', async outcome => {
    const { request, earlier } = await seed('cancelled');
    await db.query('INSERT INTO tnm_private.lesson_teaching_outcomes VALUES ($1,$2,clock_timestamp())', [earlier, outcome]);
    await expect(command(request, learner, 'request', { reason: 'Fixture voluntary cancellation' })).rejects.toMatchObject({ code: 'CT006' });
    expect(await command(request, learner, 'read')).toBeNull();
  });

  it('keeps the earlier teaching obligation while a provisional decision is under reconsideration', async () => {
    const { request, earlier } = await seed('cancelled');
    await recordAppeal(request, earlier, false);
    expect((await db.query('SELECT tnm_private.lesson_adjudicated_teaching_outcome($1) AS outcome', [earlier])).rows)
      .toEqual([{ outcome: 'not_completed' }]);
    expect(await command(request, tutor, 'request', { reason: 'Fixture voluntary cancellation' }))
      .toMatchObject({ status: 'awaiting_response' });
    expect(await command(request, learner, 'respond', { expectedRevision: 1, agreed: true }))
      .toMatchObject({ status: 'effective' });
  });

  it('keeps termination closed if the prior Lesson has a finalized appeal outcome', async () => {
    const { request, earlier } = await seed('cancelled');
    await recordAppeal(request, earlier, true);
    await expect(command(request, tutor, 'request', { reason: 'Fixture voluntary cancellation' }))
      .rejects.toMatchObject({ code: 'CT006' });
    expect(await command(request, tutor, 'read')).toBeNull();
  });

  it.each([null, false])('expires a pending termination after official last start without applying it (%s)', async priorResponse => {
    const { request, final, finalSlot } = await seed('started');
    await db.query(`INSERT INTO tnm_private.class_terminations(request_id,requested_by,requested_role,reason,requested_at,
        response_deadline,voluntary_cutoff,responded_at,agreed,revision)
      SELECT $1,$2,'learner','Fixture voluntary cancellation',starts_at-interval '2 hours',starts_at,starts_at,
        CASE WHEN $4::boolean IS NOT NULL THEN starts_at-interval '1 hour' END,$4,
        CASE WHEN $4::boolean IS NULL THEN 1 ELSE 2 END
      FROM public.lessons WHERE id=$3`, [request, learner, final, priorResponse]);
    const expectedRevision = priorResponse === null ? 1 : 2;
    await expect(command(request, learner, 'request', { reason: 'Fixture voluntary cancellation' })).rejects.toMatchObject({ code: 'CT006' });
    await expect(command(request, tutor, 'respond', { expectedRevision, agreed: true })).rejects.toMatchObject({ code: 'CT006' });
    await expect(command(request, tutor, 'respond', { expectedRevision, agreed: false })).rejects.toMatchObject({ code: 'CT006' });
    await expect(command(request, learner, 'confirm', { expectedRevision })).rejects.toMatchObject({ code: 'CT006' });
    expect(await command(request, learner, 'read')).toMatchObject({
      status: 'expired', terminationEffectiveAt: null, agreed: priorResponse, revision: expectedRevision,
    });
    expect((await db.query('SELECT status FROM public.confirmed_schedule_slots WHERE id=$1', [finalSlot])).rows).toEqual([{ status: 'confirmed' }]);
    expect((await db.query('SELECT lesson_id FROM public.lesson_cancellations WHERE lesson_id=$1', [final])).rows).toEqual([]);
    expect((await db.query('SELECT action FROM public.audit_logs WHERE entity_id=$1', [request])).rows).toEqual([]);
  });
});
