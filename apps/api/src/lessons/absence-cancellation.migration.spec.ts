import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const migration = (name: string) => readFileSync(new URL('../../../../supabase/migrations/' + name, import.meta.url), 'utf8');

describe('absence notice cancellation on PostgreSQL', () => {
  let db: PGlite;
  const learner = randomUUID();
  const tutor = randomUUID();
  const profile = randomUUID();
  const learnerSession = randomUUID();
  const tutorSession = randomUUID();

  beforeAll(async () => {
    db = new PGlite();
    // These are dependency fixtures for the actual SQL under test. Auth and funding
    // have separate integration tests because this suite does not use Staging users.
    await db.exec(
      `CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      GRANT USAGE ON SCHEMA tnm_private TO tnm_backend, authenticated;
      CREATE TABLE public.users(id uuid PRIMARY KEY, role text NOT NULL, status text NOT NULL DEFAULT 'active');
      CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES public.users);
      CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY, status text NOT NULL, accepted_at timestamptz,
        tutor_id uuid NOT NULL REFERENCES public.tutor_profiles, learner_id uuid NOT NULL REFERENCES public.users);
      CREATE TABLE public.confirmed_schedule_slots(
        id uuid PRIMARY KEY, request_id uuid, tutor_id uuid, learner_id uuid, source_type text,
        source_tutor_availability_slot_id uuid, source_class_post_schedule_slot_id uuid,
        source_request_schedule_slot_id uuid, starts_at timestamptz, ends_at timestamptz,
        session_minutes_snapshot integer, status text DEFAULT 'confirmed',
        cancelled_at timestamptz, cancellation_reason text);
      CREATE TABLE public.lessons(
        id uuid PRIMARY KEY, request_id uuid NOT NULL REFERENCES public.tutoring_requests,
        learner_id uuid NOT NULL REFERENCES public.users, tutor_id uuid NOT NULL REFERENCES public.tutor_profiles,
        confirmed_schedule_slot_id uuid NOT NULL REFERENCES public.confirmed_schedule_slots,
        starts_at timestamptz, ends_at timestamptz, status text NOT NULL);
      CREATE TABLE public.lesson_cancellations(
        lesson_id uuid PRIMARY KEY REFERENCES public.lessons,
        cancelled_by_role text, cancellation_code text, cancelled_at timestamptz, reason text);
      CREATE TABLE public.notifications(recipient_id uuid, type text, title text, body text);
      CREATE TABLE public.audit_logs(actor_user_id uuid, action text, entity_type text, entity_id uuid, metadata jsonb);
      CREATE TABLE tnm_private.lesson_completions(lesson_id uuid, status text);
      CREATE TABLE tnm_private.lesson_no_show_decisions(lesson_id uuid);
      CREATE TABLE tnm_private.lesson_evidence(id uuid, lesson_id uuid, owner_user_id uuid, status text);
      CREATE TABLE tnm_private.test_sessions(id uuid PRIMARY KEY, account_id uuid, role text, expires_at timestamptz);
      CREATE FUNCTION tnm_private.auth_v5_session_lookup(uuid)
      RETURNS TABLE(account_id uuid, role text, expires_at timestamptz)
      LANGUAGE sql AS $$ SELECT account_id,role,expires_at FROM tnm_private.test_sessions WHERE id=$1 $$;`
    );
    await db.exec(migration('20261127100500_absence_withdrawal_windows.sql'));
    await db.exec(migration('20261127122727_lesson_absence_notice_commands.sql'));
    await db.exec(migration('20261127150000_absence_cancellation_lifecycle.sql'));
    await db.exec(migration('20261127162826_voluntary_class_termination.sql'));
    await db.exec(`CREATE TRIGGER schedule_guard BEFORE UPDATE ON public.confirmed_schedule_slots
      FOR EACH ROW EXECUTE FUNCTION public.guard_confirmed_schedule_mutation_v3()`);
    await db.query("INSERT INTO public.users(id,role) VALUES ($1,'learner'),($2,'tutor')", [learner, tutor]);
    await db.query('INSERT INTO public.tutor_profiles VALUES ($1,$2)', [profile, tutor]);
    await db.query(
      `INSERT INTO tnm_private.test_sessions VALUES
        ($1,$2,'learner',clock_timestamp()+interval '1 day'),
        ($3,$4,'tutor',clock_timestamp()+interval '1 day')`,
      [learnerSession, learner, tutorSession, tutor],
    );
  }, 30000);

  afterAll(async () => { await db?.close(); });

  async function lessonAt(hours: number, existingRequest?: string) {
    const request = existingRequest ?? randomUUID();
    const slot = randomUUID();
    const lesson = randomUUID();
    if (!existingRequest) await db.query(
      `INSERT INTO public.tutoring_requests VALUES ($1,'accepted',clock_timestamp(),$2,$3)`, [request, profile, learner],
    );
    await db.query(
      `INSERT INTO public.confirmed_schedule_slots(id,request_id,tutor_id,learner_id,starts_at,ends_at)
        SELECT $1,$2,$3,$4,clock_timestamp()+$5::int*interval '1 hour',
          clock_timestamp()+($5::int+1)*interval '1 hour'`,
      [slot, request, profile, learner, hours],
    );
    await db.query(`INSERT INTO public.lessons
      SELECT $1,request_id,learner_id,tutor_id,id,starts_at,ends_at,'scheduled'
      FROM public.confirmed_schedule_slots WHERE id=$2`, [lesson, slot]);
    return { lesson, slot, request };
  }

  async function command(lesson: string, actor: string, action: string, body: object) {
    await db.query("SELECT set_config('tnm.actor_user_id',$1,false)", [actor]);
    const { rows } = await db.query<{
      data: { lessonStatus: string; cancellationStatus: string; notices: Array<{ noticeId: string; revision: number }> };
    }>('SELECT tnm_private.lesson_absence_notice_command($1,$2,$3,$4,$5) AS data',
      [actor, lesson, action, actor === learner ? learnerSession : tutorSession, JSON.stringify(body)]);
    return rows[0].data;
  }

  const report = (lesson: string, actor = learner) =>
    command(lesson, actor, 'report', { operationId: randomUUID(), reasonCode: 'personal' });
  const change = (notice: { noticeId: string; revision: number }) =>
    ({ operationId: randomUUID(), noticeId: notice.noticeId, expectedRevision: notice.revision });
  const slotStatus = async (id: string) =>
    (await db.query<{status: string}>('SELECT status FROM public.confirmed_schedule_slots WHERE id=$1', [id])).rows[0].status;

  async function termination(request: string, actor: string, action: string, body: object = {}) {
    await db.query("SELECT set_config('tnm.actor_user_id',$1,false)", [actor]);
    const { rows } = await db.query<{ data: { termination: { status: string; terminationEffectiveAt: string | null } } }>(
      'SELECT tnm_private.class_termination_command($1,$2,$3,$4,$5) AS data',
      [actor, request, actor === learner ? learnerSession : tutorSession, action, JSON.stringify(body)],
    );
    return rows[0].data.termination;
  }

  it('keeps confirmed calendar blocks during pending cancellation and withdraws only the caller notice', async () => {
    const { lesson, slot } = await lessonAt(48);
    const first = await report(lesson);
    const second = await report(lesson, tutor);
    expect(first.cancellationStatus).toBe('pending');
    expect(await slotStatus(slot)).toBe('confirmed');
    const withdrawn = await command(lesson, learner, 'withdraw', change(first.notices[0]));
    expect(withdrawn.cancellationStatus).toBe('pending');
    const final = await command(lesson, tutor, 'withdraw', change(second.notices[1]));
    expect(final.cancellationStatus).toBe('none');
    expect(await slotStatus(slot)).toBe('confirmed');
  });

  it('cancels on the timely agreement without cancelling the class or enabling undo', async () => {
    const { lesson, slot, request } = await lessonAt(48);
    const versions = async () => (await db.query<{revision: number}>(
      'SELECT revision::int FROM tnm_private.timetable_versions ORDER BY account_id',
    )).rows.map(row => row.revision);
    const before = await versions();
    const pending = await report(lesson);
    expect(await versions()).toEqual(before);
    const result = await command(lesson, tutor, 'respond', { ...change(pending.notices[0]), agreed: true });
    expect(result).toMatchObject({ lessonStatus: 'cancelled', cancellationStatus: 'cancelled' });
    expect(await slotStatus(slot)).toBe('cancelled');
    expect(before).toHaveLength(2);
    expect(await versions()).toEqual(before.map(revision => revision + 1));
    const rows = (await db.query(`SELECT r.status, c.absence_notice_id, c.reason
      FROM public.tutoring_requests r JOIN public.lessons l ON l.request_id=r.id
      JOIN public.lesson_cancellations c ON c.lesson_id=l.id WHERE r.id=$1`, [request])).rows;
    expect(rows).toEqual([{ status: 'accepted', absence_notice_id: pending.notices[0].noticeId, reason: 'absence_agreed' }]);
    await expect(command(lesson, learner, 'withdraw', change(result.notices[0]))).rejects.toMatchObject({ code: 'DA009' });
  });

  it.each([false, null])('expires a timely report without agreement (%s)', async agreed => {
    const { lesson, slot } = await lessonAt(48);
    const pending = await report(lesson);
    if (agreed === false) {
      const reply = await command(lesson, tutor, 'respond', { ...change(pending.notices[0]), agreed });
      expect(reply.cancellationStatus).toBe('pending');
    }
    expect(await slotStatus(slot)).toBe('confirmed');
    // Move only this fixture's two clocks across the deadline, retaining the real SQL clock for expiry.
    await db.query(`UPDATE public.lessons SET starts_at=clock_timestamp()+interval '12 hours' WHERE id=$1`, [lesson]);
    expect((await db.query('SELECT tnm_private.expire_next_lesson_absence() AS processed')).rows).toEqual([{ processed: true }]);
    expect((await db.query('SELECT tnm_private.expire_next_lesson_absence() AS processed')).rows).toEqual([{ processed: false }]);
    expect(await slotStatus(slot)).toBe('cancelled');
  });

  it('allows one timely response for penalty purposes after a late report immediately cancels a future lesson', async () => {
    const { lesson, slot } = await lessonAt(2);
    const cancelled = await report(lesson);
    expect(cancelled.cancellationStatus).toBe('cancelled');
    expect(await slotStatus(slot)).toBe('cancelled');
    const response = await command(lesson, tutor, 'respond', { ...change(cancelled.notices[0]), agreed: true });
    expect(response.cancellationStatus).toBe('cancelled');
    await expect(command(lesson, tutor, 'respond', { ...change(response.notices[0]), agreed: false }))
      .rejects.toMatchObject({ code: 'DA008' });
  });

  it('cancels while underway and preserves the occupied slot, rejecting a report after endsAt', async () => {
    const underway = await lessonAt(0);
    const cancelled = await report(underway.lesson);
    expect(cancelled.cancellationStatus).toBe('cancelled');
    expect(await slotStatus(underway.slot)).toBe('confirmed');
    const ended = await lessonAt(-2);
    await expect(report(ended.lesson)).rejects.toMatchObject({ code: 'DA005' });
  });

  it('restricts the expiry RPC and the internal helper', async () => {
    const { rows } = await db.query(`SELECT
      has_function_privilege('tnm_backend','tnm_private.expire_next_lesson_absence()','EXECUTE') AS worker,
      has_function_privilege('authenticated','tnm_private.expire_next_lesson_absence()','EXECUTE') AS client,
      has_function_privilege('tnm_backend','tnm_private.cancel_lesson_from_absence(uuid,timestamptz)','EXECUTE') AS helper`);
    expect(rows).toEqual([{ worker: true, client: false, helper: false }]);
  });

  it('accepts a class termination once and clears only the remaining future lessons', async () => {
    const started = await lessonAt(0);
    const next = await lessonAt(48, started.request);
    const last = await lessonAt(72, started.request);
    const requested = await termination(started.request, learner, 'request', { reason: 'Schedule changed' });
    expect(requested.status).toBe('awaiting_response');
    expect(await slotStatus(next.slot)).toBe('confirmed');
    const accepted = await termination(started.request, tutor, 'respond', { expectedRevision: 1, agreed: true });
    expect(accepted.status).toBe('effective');
    expect(await slotStatus(started.slot)).toBe('confirmed');
    expect(await slotStatus(next.slot)).toBe('cancelled');
    expect(await slotStatus(last.slot)).toBe('cancelled');
    expect(await termination(started.request, learner, 'read')).toEqual(accepted);
    await expect(termination(started.request, learner, 'confirm', { expectedRevision: 2 })).rejects.toMatchObject({ code: 'CT006' });
  });

  it('keeps a declined termination pending until requester confirms before the final lesson starts', async () => {
    const { request, slot } = await lessonAt(48);
    await termination(request, tutor, 'request', { reason: 'Schedule changed' });
    await expect(termination(request, tutor, 'confirm', { expectedRevision: 1 })).rejects.toMatchObject({ code: 'CT008' });
    const refused = await termination(request, learner, 'respond', { expectedRevision: 1, agreed: false });
    expect(refused).toMatchObject({ status: 'awaiting_confirmation', terminationEffectiveAt: null });
    expect(await slotStatus(slot)).toBe('confirmed');
    await expect(termination(request, learner, 'confirm', { expectedRevision: 2 })).rejects.toMatchObject({ code: 'CT002' });
    expect((await termination(request, tutor, 'confirm', { expectedRevision: 2 })).status).toBe('effective');
    expect(await slotStatus(slot)).toBe('cancelled');
  });
});
