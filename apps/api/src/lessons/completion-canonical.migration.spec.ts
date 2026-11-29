import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const id = (value: number) => `10000000-0000-4000-8000-${value.toString().padStart(12, '0')}`;
const migration = (file: string) => readFileSync(new URL(`../../../../supabase/migrations/${file}.sql`, import.meta.url), 'utf8');

describe('completion reanchoring and class appeal settlement dependencies', () => {
  let db: PGlite;
  const request = id(10);
  const student = id(11);
  const tutor = id(12);

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      CREATE TABLE public.users(id uuid PRIMARY KEY);
      CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY, status text);
      CREATE TABLE public.confirmed_schedule_slots(id uuid PRIMARY KEY, request_id uuid, learner_id uuid,
        tutor_id uuid, starts_at timestamptz, ends_at timestamptz, status text);
      CREATE TABLE public.lessons(id uuid PRIMARY KEY, request_id uuid, learner_id uuid, tutor_id uuid,
        confirmed_schedule_slot_id uuid, starts_at timestamptz, ends_at timestamptz, status text);
      CREATE TABLE public.lesson_cancellations(lesson_id uuid PRIMARY KEY, absence_notice_id uuid);
      CREATE TABLE tnm_private.request_tuition_reservations(request_id uuid PRIMARY KEY, status text, session_count int);
      CREATE TABLE tnm_private.request_tuition_allocations(request_id uuid, lesson_id uuid PRIMARY KEY);
      CREATE TABLE tnm_private.lesson_evidence(id uuid PRIMARY KEY);
      CREATE TABLE tnm_private.lesson_disputes(lesson_id uuid PRIMARY KEY, status text);
      CREATE FUNCTION tnm_private.lesson_workflow_access(uuid, uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
    `);
    await db.exec(migration('20261127152001_lesson_completion_windows'));
    await db.exec(migration('20261127152002_completion_windows_on_schedule_split'));
    await db.exec(migration('20261127152003_canonical_lesson_appeal_holds'));

    await db.query('INSERT INTO public.users VALUES ($1), ($2)', [student, tutor]);
    await db.query('INSERT INTO public.tutoring_requests VALUES ($1, \'pending\')', [request]);
    await db.query('INSERT INTO tnm_private.request_tuition_reservations VALUES ($1, \'bound\',5)', [request]);
    for (const [index, start, end] of [[1, 8, 9], [2, 9, 10], [3, 10, 11], [4, 11, 12], [5, 16, 17]]) {
      const args = [id(index), request, student, tutor, `2031-02-01T${String(start).padStart(2, '0')}:00Z`,
        `2031-02-01T${String(end).padStart(2, '0')}:00Z`];
      await db.query('INSERT INTO public.confirmed_schedule_slots VALUES ($1,$2,$3,$4,$5,$6,\'confirmed\')', args);
      await db.query('INSERT INTO public.lessons VALUES ($1,$2,$3,$4,$1,$5,$6,\'scheduled\')', args);
      await db.query('INSERT INTO tnm_private.request_tuition_allocations VALUES ($1, $2)', [request, id(index)]);
    }
    await db.query('UPDATE public.tutoring_requests SET status=\'accepted\' WHERE id=$1', [request]);
  });

  afterAll(async () => { await db?.close(); });

  const window = async (lesson: number) => (await db.query<{ group_lesson_ids: string[]; opens_at: Date; deadline_at: Date; revision: number }>(
    'SELECT group_lesson_ids, opens_at, deadline_at, revision FROM tnm_private.lesson_completion_windows WHERE lesson_id=$1', [id(lesson)],
  )).rows[0];

  async function seedContiguousClass(requestId: number, firstLesson: number, firstHour: number, count: number) {
    const lessonIds = Array.from({ length: count }, (_, offset) => id(firstLesson + offset));
    await db.query("INSERT INTO public.tutoring_requests VALUES ($1, 'pending')", [id(requestId)]);
    await db.query("INSERT INTO tnm_private.request_tuition_reservations VALUES ($1, 'bound', $2)", [id(requestId), count]);
    for (const [offset, lessonId] of lessonIds.entries()) {
      const hour = firstHour + offset;
      const args = [lessonId, id(requestId), student, tutor,
        new Date(Date.UTC(2031, 1, 2, hour)), new Date(Date.UTC(2031, 1, 2, hour + 1))];
      await db.query("INSERT INTO public.confirmed_schedule_slots VALUES ($1,$2,$3,$4,$5,$6,'confirmed')", args);
      await db.query("INSERT INTO public.lessons VALUES ($1,$2,$3,$4,$1,$5,$6,'scheduled')", args);
      await db.query('INSERT INTO tnm_private.request_tuition_allocations VALUES ($1,$2)', [id(requestId), lessonId]);
    }
    await db.query("UPDATE public.tutoring_requests SET status='accepted' WHERE id=$1", [id(requestId)]);
    return lessonIds;
  }

  it('reanchors only the group losing a member even when that calendar slot is still occupied', async () => {
    const unrelated = await window(5);
    await db.query('UPDATE public.lessons SET status=\'cancelled\' WHERE id=$1', [id(2)]);
    await db.query('INSERT INTO public.lesson_cancellations VALUES ($1,$2)', [id(2), id(20)]);
    const before = await window(1);
    expect(before).toEqual({ group_lesson_ids: [id(1)], opens_at: new Date('2031-02-01T09:00Z'),
      deadline_at: new Date('2031-02-01T10:00Z'), revision: 2 });
    expect(await window(4)).toMatchObject({ group_lesson_ids: [id(3), id(4)], deadline_at: new Date('2031-02-01T16:00Z'), revision: 2 });

    await db.query('UPDATE public.confirmed_schedule_slots SET status=\'cancelled\' WHERE id=$1', [id(2)]);
    await db.query('UPDATE public.confirmed_schedule_slots SET status=\'cancelled\' WHERE id=$1', [id(3)]);
    expect(await window(1)).toEqual(before);
    expect(await window(4)).toMatchObject({ group_lesson_ids: [id(4)], revision: 3, deadline_at: new Date('2031-02-01T16:00Z') });
    expect(await window(5)).toEqual(unrelated);
    expect((await window(2)).revision).toBe(1);
  });

  it.each([
    { first: 100, label: 'the first member', cancelled: [0], remaining: [1, 2, 3, 4], endHour: 13 },
    { first: 120, label: 'the last member', cancelled: [4], remaining: [0, 1, 2, 3], endHour: 12 },
    { first: 140, label: 'both ends', cancelled: [0, 4], remaining: [1, 2, 3], endHour: 12 },
    { first: 160, label: 'the entire group', cancelled: [0, 1, 2, 3, 4], remaining: [], endHour: 13 },
  ])('preserves original ordinals and allocations when cancellation removes $label', async ({ first, cancelled, remaining, endHour }) => {
    const requestId = first + 8;
    const lessonIds = await seedContiguousClass(requestId, first, 8, 5);
    const adjacent = first + 10;
    await seedContiguousClass(first + 18, adjacent, 13, 1);
    const neighbor = await window(adjacent);
    const original = await window(first);
    expect(original).toEqual({ group_lesson_ids: lessonIds, opens_at: new Date('2031-02-02T13:00Z'),
      deadline_at: new Date('2031-02-03T01:00Z'), revision: 1 });
    expect(neighbor).toMatchObject({ group_lesson_ids: [id(adjacent)], revision: 1 });

    const cancelledIds = cancelled.map(offset => lessonIds[offset]);
    await db.query("UPDATE public.confirmed_schedule_slots SET status='cancelled' WHERE id=ANY($1::uuid[])", [cancelledIds]);
    for (const offset of remaining) {
      expect(await window(first + offset)).toEqual({
        group_lesson_ids: remaining.map(member => lessonIds[member]), opens_at: new Date(Date.UTC(2031, 1, 2, endHour)),
        deadline_at: new Date(Date.UTC(2031, 1, 2, endHour + 12)), revision: 2,
      });
    }
    for (const offset of cancelled) expect(await window(first + offset)).toEqual(original);
    expect(await window(adjacent)).toEqual(neighbor);
    const { rows } = await db.query(`SELECT w.lesson_id,w.original_ordinal FROM tnm_private.lesson_completion_windows w
      JOIN tnm_private.request_tuition_allocations a USING (request_id,lesson_id)
      WHERE w.request_id=$1 ORDER BY w.original_ordinal`, [id(requestId)]);
    expect(rows).toEqual(lessonIds.map((lessonId, index) => ({ lesson_id: lessonId, original_ordinal: index + 1 })));
  });

  it('combines all nonfinal dependencies without holding unrelated allocations', async () => {
    const held = async (lesson: number | null) => (await db.query<{ held: boolean }>(
      'SELECT tnm_private.lesson_settlement_has_appeal_hold($1,$2) AS held', [request, lesson === null ? null : id(lesson)],
    )).rows[0].held;
    const open = async (caseId: number, lesson: number, classTotals: boolean) => db.query(`INSERT INTO tnm_private.class_appeal_cases
      (id, request_id, lesson_id, issue_kind, subject_id, affects_class_totals, queued_at, review_deadline_at)
      VALUES ($1,$2,$3,'teaching_outcome',$3,$4,'2031-02-01T17:00Z','2031-02-02T17:00Z')`, [id(caseId), request, id(lesson), classTotals]);
    const finish = (caseId: number) => db.query(`UPDATE tnm_private.class_appeal_cases SET resolved_at='2031-02-01T18:00Z',
      original_reconsideration_deadline_at='2031-02-02T18:00Z', finalized_at='2031-02-02T18:00Z' WHERE id=$1`, [id(caseId)]);

    expect(await held(1)).toBe(false);
    expect(await held(99)).toBe(true);
    await open(31, 1, false);
    expect(await held(1)).toBe(true);
    expect(await held(5)).toBe(false);
    expect(await held(null)).toBe(true);
    await expect(open(33, 1, false)).rejects.toMatchObject({ code: '23505' });
    await open(32, 4, true);
    await finish(31);
    expect(await held(1)).toBe(true);
    expect(await held(5)).toBe(true);
    await finish(32);
    expect(await held(1)).toBe(false);
    expect(await held(null)).toBe(false);

    await db.query('INSERT INTO tnm_private.lesson_disputes VALUES ($1,\'open\')', [id(4)]);
    expect(await held(5)).toBe(true);
  });
});
