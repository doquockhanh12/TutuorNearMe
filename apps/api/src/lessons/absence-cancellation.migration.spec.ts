import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AbsenceNoticesService } from './absence-notices.service.js';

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
      CREATE ROLE service_role; CREATE ROLE supabase_auth_admin;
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
        starts_at timestamptz, ends_at timestamptz, status text NOT NULL,
        format text, address_snapshot text, meeting_url text);
      CREATE TABLE public.lesson_cancellations(
        lesson_id uuid PRIMARY KEY REFERENCES public.lessons,
        cancelled_by_role text, cancellation_code text, cancelled_at timestamptz, reason text);
      CREATE TABLE public.notifications(recipient_id uuid, type text, title text, body text);
      CREATE TABLE public.audit_logs(actor_user_id uuid, action text, entity_type text, entity_id uuid, metadata jsonb);
      CREATE TABLE public.core_api_mutation_receipts(actor_user_id uuid,operation_id uuid,
        operation_kind text,payload_hash text,response jsonb,PRIMARY KEY(actor_user_id,operation_id));
      CREATE TABLE tnm_private.lesson_completions(lesson_id uuid, status text);
      CREATE TABLE tnm_private.lesson_no_show_decisions(lesson_id uuid);
      CREATE TABLE tnm_private.lesson_evidence(id uuid, lesson_id uuid, owner_user_id uuid, status text);
      CREATE TABLE tnm_private.request_tuition_reservations(request_id uuid PRIMARY KEY, status text, session_count int);
      CREATE TABLE tnm_private.request_tuition_allocations(request_id uuid, lesson_id uuid PRIMARY KEY);
      CREATE FUNCTION tnm_private.lesson_workflow_access(uuid,uuid) RETURNS boolean
      LANGUAGE sql STABLE AS $$ SELECT EXISTS(SELECT 1 FROM public.lessons WHERE id=$2 AND learner_id=$1) $$;
      CREATE TABLE tnm_private.test_sessions(id uuid PRIMARY KEY, account_id uuid, role text, expires_at timestamptz);
      CREATE FUNCTION tnm_private.auth_v5_session_lookup(uuid)
      RETURNS TABLE(account_id uuid, role text, expires_at timestamptz)
      LANGUAGE sql AS $$ SELECT account_id,role,expires_at FROM tnm_private.test_sessions WHERE id=$1 $$;`
    );
    await db.exec(migration('20261127100500_absence_withdrawal_windows.sql'));
    await db.exec(migration('20261127122727_lesson_absence_notice_commands.sql'));
    await db.exec(migration('20261127150000_absence_cancellation_lifecycle.sql'));
    await db.exec(migration('20261127162826_voluntary_class_termination.sql'));
    await db.exec(migration('20261127152001_lesson_completion_windows.sql'));
    await db.exec(migration('20261127152002_completion_windows_on_schedule_split.sql'));
    const attendanceMigration = migration('20261128103000_attendance_intent_group_revision.sql');
    const projectionEnd = attendanceMigration.indexOf('ALTER TABLE tnm_private.lesson_attendance_captures');
    expect(projectionEnd).toBeGreaterThan(0);
    await db.exec(`${attendanceMigration.slice(0, projectionEnd)}COMMIT;`);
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

  async function lessonAt(hours: number, existingRequest?: string, precedingSlot?: string) {
    const request = existingRequest ?? randomUUID();
    const slot = randomUUID();
    const lesson = randomUUID();
    if (!existingRequest) await db.query(
      `INSERT INTO public.tutoring_requests VALUES ($1,'accepted',clock_timestamp(),$2,$3)`, [request, profile, learner],
    );
    await db.query(
      `WITH fixture_time AS (SELECT coalesce((SELECT ends_at FROM public.confirmed_schedule_slots
          WHERE id=$6::uuid AND request_id=$2),clock_timestamp()+$5::int*interval '1 hour') AS starts_at)
        INSERT INTO public.confirmed_schedule_slots(id,request_id,tutor_id,learner_id,starts_at,ends_at)
        SELECT $1,$2,$3,$4,starts_at,starts_at+interval '1 hour' FROM fixture_time`,
      [slot, request, profile, learner, hours, precedingSlot ?? null],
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

  it.each([
    { label: 'head', cancelled: [0] }, { label: 'tail', cancelled: [3] },
    { label: 'multiple', cancelled: [1, 3] }, { label: 'entire group', cancelled: [0, 1, 2, 3] },
  ])('projects group boundaries and stable ordinals after cancelling $label', async ({ cancelled }) => {
    const request=randomUUID(), ids=Array.from({length:5},()=>randomUUID());
    const now=(await db.query<{now:Date}>('SELECT clock_timestamp() AS now')).rows[0].now;
    const at=(minutes:number)=>new Date(now.getTime()+minutes*60_000);
    const ranges=[[15,45],[45,75],[75,105],[105,135],[210,240]];
    await db.query("INSERT INTO public.tutoring_requests VALUES ($1,'pending',NULL,$2,$3)",[request,profile,learner]);
    await db.query("INSERT INTO tnm_private.request_tuition_reservations VALUES ($1,'bound',5)",[request]);
    for(const [index,id] of ids.entries()) {
      const values=[id,request,learner,profile,at(ranges[index][0]),at(ranges[index][1])];
      await db.query('INSERT INTO public.confirmed_schedule_slots(id,request_id,learner_id,tutor_id,starts_at,ends_at) VALUES ($1,$2,$3,$4,$5,$6)',values);
      await db.query("INSERT INTO public.lessons VALUES ($1,$2,$3,$4,$1,$5,$6,'scheduled','online',NULL,NULL)",values);
      await db.query('INSERT INTO tnm_private.request_tuition_allocations VALUES($1,$2)',[request,id]);
    }
    await db.query("UPDATE public.tutoring_requests SET status='accepted',accepted_at=clock_timestamp() WHERE id=$1",[request]);
    await db.query("SELECT set_config('tnm.actor_user_id',$1,false)",[learner]);
    const group=async(id:string)=>(await db.query<{lesson_ids:string[];revision:string}>(
      'SELECT lesson_ids,revision FROM tnm_private.lesson_attendance_group($1,$2)',[learner,id])).rows[0];
    const original=await group(ids[0]); expect(original.lesson_ids).toEqual(ids.slice(0,4));
    const independent=(await db.query('SELECT * FROM tnm_private.lesson_completion_windows WHERE lesson_id=$1',[ids[4]])).rows;
    for(const index of cancelled) expect((await report(ids[index])).cancellationStatus).toBe('cancelled');
    const segments:number[][]=[];
    for(let i=0;i<4;i++) if(!cancelled.includes(i)) { const last=segments[segments.length-1]; if(last?.[last.length-1]===i-1) last.push(i); else segments.push([i]); }
    for(let i=0;i<4;i++) {
      const segment=segments.find(entry=>entry.includes(i)), actual=await group(ids[i]);
      if(!segment||segment.length===1) expect(actual).toBeUndefined();
      else {expect(actual.lesson_ids).toEqual(segment.map(index=>ids[index]));expect(actual.revision).not.toBe(original.revision);}
      expect(await slotStatus(ids[i])).toBe(cancelled.includes(i)?'cancelled':'confirmed');
    }
    expect(await group(ids[4])).toBeUndefined();
    expect((await db.query('SELECT * FROM tnm_private.lesson_completion_windows WHERE lesson_id=$1',[ids[4]])).rows).toEqual(independent);
    expect((await db.query('SELECT lesson_id,original_ordinal FROM tnm_private.lesson_completion_windows WHERE request_id=$1 ORDER BY original_ordinal',[request])).rows)
      .toEqual(ids.map((id,index)=>({lesson_id:id,original_ordinal:index+1})));
  });

  it('splits the ongoing mixed-context group when a future middle lesson cancels, preserving independent deadlines and release replay', async () => {
    const request = randomUUID();
    const [a, b, c, d, independent] = Array.from({ length: 5 }, () => randomUUID());
    const now = (await db.query<{ now: Date }>('SELECT clock_timestamp() AS now')).rows[0].now;
    const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
    const schedule = [
      { id: a, from: -15, to: 15, format: 'in_person', address: 'Phòng A', url: null },
      { id: b, from: 15, to: 45, format: 'online', address: null, url: 'https://example.test/lesson-b' },
      { id: c, from: 45, to: 75, format: 'online', address: null, url: 'https://example.test/lesson-c' },
      { id: d, from: 75, to: 105, format: 'in_person', address: 'Phòng D', url: null },
      { id: independent, from: 180, to: 210, format: 'in_person', address: 'Phòng E', url: null },
    ];
    await db.query("INSERT INTO public.tutoring_requests VALUES ($1,'pending',NULL,$2,$3)", [request, profile, learner]);
    await db.query("INSERT INTO tnm_private.request_tuition_reservations VALUES ($1,'bound',$2)", [request, schedule.length]);
    for (const { id, from, to, format, address, url } of schedule) {
      const values = [id, request, learner, profile, at(from), at(to)];
      await db.query('INSERT INTO public.confirmed_schedule_slots(id,request_id,learner_id,tutor_id,starts_at,ends_at) VALUES ($1,$2,$3,$4,$5,$6)', values);
      await db.query("INSERT INTO public.lessons VALUES ($1,$2,$3,$4,$1,$5,$6,'scheduled',$7,$8,$9)", [...values, format, address, url]);
      await db.query('INSERT INTO tnm_private.request_tuition_allocations VALUES ($1,$2)', [request, id]);
    }
    await db.query("UPDATE public.tutoring_requests SET status='accepted',accepted_at=clock_timestamp() WHERE id=$1", [request]);
    const evidence = randomUUID();
    await db.query("INSERT INTO tnm_private.lesson_evidence VALUES ($1,$2,$3,'ready')", [evidence, a, tutor]);
    const group = async (id: string) => (await db.query<{
      lesson_ids: string[]; revision: string; starts_at: Date; ends_at: Date;
    }>('SELECT * FROM tnm_private.lesson_attendance_group($1,$2)', [learner, id])).rows[0];
    const window = async (id: string) => (await db.query(
      'SELECT group_lesson_ids,opens_at,deadline_at,next_lesson_id,revision FROM tnm_private.lesson_completion_windows WHERE lesson_id=$1', [id],
    )).rows[0];
    const versions = async () => (await db.query<{ revision: number }>(
      'SELECT revision::int FROM tnm_private.timetable_versions WHERE account_id=ANY($1::uuid[]) ORDER BY account_id', [[learner, tutor]],
    )).rows;
    await db.query("SELECT set_config('tnm.actor_user_id',$1,false)", [learner]);
    const joined = await group(a);
    expect(joined).toMatchObject({ lesson_ids: [a, b, c, d], starts_at: at(-15), ends_at: at(105) });
    expect(await group(d)).toEqual(joined);
    expect(await group(independent)).toBeUndefined();
    const untouched = await window(independent);
    const originalVersions = await versions();
    expect(originalVersions).toHaveLength(2);

    const service = new AbsenceNoticesService({
      $transaction: <T>(work: (client: object) => Promise<T>) => db.transaction(async tx => {
        const query = async (parts: TemplateStringsArray, ...values: unknown[]) => {
          const sql = parts.reduce((text, chunk, index) => text + (index ? `$${index}` : '') + chunk, '');
          return (await tx.query(sql, values)).rows;
        };
        return work({ $queryRaw: query, $executeRaw: query });
      }),
    } as never);
    const actor = { userId: learner, authUserId: randomUUID(), sessionId: learnerSession, role: 'learner' as const,
      expiresAt: now.getTime() / 1000 + 3600 };
    const input = { operationId: randomUUID(), reasonCode: 'personal' };
    const cancelled = await service.mutate(actor, b, 'report', null, input);
    expect(cancelled).toMatchObject({ cancellationStatus: 'cancelled', lessonStatus: 'cancelled' });
    expect(await slotStatus(b)).toBe('cancelled');
    expect(await slotStatus(a)).toBe('confirmed');
    expect(await group(a)).toBeUndefined();
    expect(await group(b)).toBeUndefined();
    const right = await group(c);
    expect(right).toMatchObject({ lesson_ids: [c, d], starts_at: at(45), ends_at: at(105) });
    expect(right.revision).not.toBe(joined.revision);
    expect(await window(a)).toEqual({ group_lesson_ids: [a], opens_at: at(15), deadline_at: at(45), next_lesson_id: c, revision: 2 });
    expect(await window(c)).toEqual({ group_lesson_ids: [c, d], opens_at: at(105), deadline_at: at(180), next_lesson_id: independent, revision: 2 });
    expect(await window(d)).toEqual(await window(c));
    expect(await window(independent)).toEqual(untouched);
    expect((await db.query('SELECT id,status FROM tnm_private.lesson_evidence WHERE lesson_id=$1', [a])).rows)
      .toEqual([{ id: evidence, status: 'ready' }]);
    const bindings = (await db.query(`SELECT w.lesson_id,w.original_ordinal FROM tnm_private.lesson_completion_windows w
      JOIN tnm_private.request_tuition_allocations a USING(request_id,lesson_id)
      WHERE w.request_id=$1 ORDER BY w.original_ordinal`, [request])).rows;
    expect(bindings).toEqual(schedule.map(({ id }, index) => ({ lesson_id: id, original_ordinal: index + 1 })));
    const released = await versions();
    expect(released).toEqual(originalVersions.map(({ revision }) => ({ revision: revision + 1 })));
    expect(await service.mutate(actor, b, 'report', null, input)).toEqual(cancelled);
    await expect(service.mutate(actor, b, 'report', null, { ...input, operationId: randomUUID() }))
      .rejects.toMatchObject({ status: 409, response: { code: 'LESSON_CANCELLED' } });
    expect((await db.query('SELECT operation_id FROM public.core_api_mutation_receipts WHERE actor_user_id=$1', [learner])).rows)
      .toEqual([{ operation_id: input.operationId }]);
    expect(await versions()).toEqual(released);
    expect(await window(independent)).toEqual(untouched);
  });

  it('restricts the expiry RPC and the internal helper', async () => {
    const { rows } = await db.query(`SELECT
      has_function_privilege('tnm_backend','tnm_private.expire_next_lesson_absence()','EXECUTE') AS worker,
      has_function_privilege('authenticated','tnm_private.expire_next_lesson_absence()','EXECUTE') AS client,
      has_function_privilege('tnm_backend','tnm_private.cancel_lesson_from_absence(uuid,timestamptz)','EXECUTE') AS helper`);
    expect(rows).toEqual([{ worker: true, client: false, helper: false }]);
  });

  it('allows class termination while a contiguous block is underway and releases only future slots', async () => {
    const started = await lessonAt(0);
    const next = await lessonAt(1, started.request, started.slot);
    const last = await lessonAt(2, started.request, next.slot);
    const versions = async () => (await db.query<{revision: number}>(
      'SELECT revision::int FROM tnm_private.timetable_versions ORDER BY account_id',
    )).rows.map(row => row.revision);
    const before = await versions();
    await db.query(`INSERT INTO tnm_private.request_tuition_allocations
      SELECT request_id,id FROM public.lessons WHERE request_id=$1`, [started.request]);
    const requested = await termination(started.request, learner, 'request', { reason: 'Schedule changed' });
    expect(requested.status).toBe('awaiting_response');
    expect(await slotStatus(next.slot)).toBe('confirmed');
    expect(await versions()).toEqual(before);
    expect((await db.query(`SELECT k.voluntary_cutoff=l.starts_at AS cutoff_matches_last
      FROM tnm_private.class_terminations k JOIN public.lessons l ON l.request_id=k.request_id
      WHERE k.request_id=$1 AND l.id=$2`, [started.request, last.lesson])).rows).toEqual([{ cutoff_matches_last: true }]);
    const accepted = await termination(started.request, tutor, 'respond', { expectedRevision: 1, agreed: true });
    expect(accepted.status).toBe('effective');
    expect(await slotStatus(started.slot)).toBe('confirmed');
    expect(await slotStatus(next.slot)).toBe('cancelled');
    expect(await slotStatus(last.slot)).toBe('cancelled');
    expect(before).toHaveLength(2);
    expect(await versions()).toEqual(before.map(revision => revision + 2));
    expect((await db.query<{ lesson_id: string }>('SELECT lesson_id FROM tnm_private.request_tuition_allocations WHERE request_id=$1',
      [started.request])).rows.map(row => row.lesson_id).sort()).toEqual([started.lesson, next.lesson, last.lesson].sort());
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
