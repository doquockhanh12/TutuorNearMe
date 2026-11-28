import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const migration = readFileSync(new URL('../../../../supabase/migrations/20261127152001_lesson_completion_windows.sql', import.meta.url), 'utf8');
const id = (value: number) => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;

describe('completion windows established by accepted scheduling', () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      GRANT USAGE ON SCHEMA tnm_private TO tnm_backend;
      CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY, status text);
      CREATE TABLE public.confirmed_schedule_slots(id uuid PRIMARY KEY, request_id uuid, learner_id uuid,
        tutor_id uuid, starts_at timestamptz, ends_at timestamptz, status text);
      CREATE TABLE public.lessons(id uuid PRIMARY KEY, request_id uuid, learner_id uuid, tutor_id uuid,
        confirmed_schedule_slot_id uuid, starts_at timestamptz, ends_at timestamptz, status text);
      CREATE TABLE tnm_private.request_tuition_reservations(request_id uuid PRIMARY KEY, status text, session_count int);
      CREATE FUNCTION tnm_private.lesson_workflow_access(p_actor uuid, p_lesson uuid) RETURNS boolean
        LANGUAGE sql STABLE AS $$ SELECT EXISTS(SELECT 1 FROM public.lessons l WHERE l.id=p_lesson AND l.learner_id=p_actor) $$;
    `);
    await db.exec(migration);
  });
  afterAll(async () => { await db?.close(); });

  async function seed(request: number, slots: [number, string, string][], funded = true, reservedCount = slots.length) {
    await db.query('INSERT INTO public.tutoring_requests VALUES ($1,\'pending\')', [id(request)]);
    if (funded) await db.query('INSERT INTO tnm_private.request_tuition_reservations VALUES ($1,\'bound\',$2)', [id(request), reservedCount]);
    for (const [lesson, start, end] of slots) {
      const args = [id(lesson), id(request), id(90), id(91), start, end];
      await db.query('INSERT INTO public.confirmed_schedule_slots VALUES ($1,$2,$3,$4,$5,$6,\'confirmed\')', args);
      await db.query('INSERT INTO public.lessons VALUES ($1,$2,$3,$4,$1,$5,$6,\'scheduled\')', args);
    }
    return () => db.query('UPDATE public.tutoring_requests SET status=\'accepted\' WHERE id=$1', [id(request)]);
  }

  it('anchors contiguous groups and preserves the next original lesson when it later cancels', async () => {
    const accept = await seed(10, [
      [1, '2031-02-01T08:00Z', '2031-02-01T09:00Z'],
      [2, '2031-02-01T09:00Z', '2031-02-01T10:00Z'],
      [3, '2031-02-02T08:00Z', '2031-02-02T09:00Z'],
    ]);
    await accept();
    await db.query('UPDATE public.lessons SET status=\'cancelled\' WHERE id=$1', [id(3)]);
    const { rows } = await db.query(`SELECT lesson_id, original_ordinal, group_lesson_ids, opens_at, deadline_at,
      next_lesson_id FROM tnm_private.lesson_completion_windows ORDER BY original_ordinal`);
    const sameGroup = { group_lesson_ids: [id(1), id(2)], opens_at: new Date('2031-02-01T10:00Z'),
      deadline_at: new Date('2031-02-02T08:00Z'), next_lesson_id: id(3) };
    expect(rows).toEqual([
      { lesson_id: id(1), original_ordinal: 1, ...sameGroup },
      { lesson_id: id(2), original_ordinal: 2, ...sameGroup },
      { lesson_id: id(3), original_ordinal: 3, group_lesson_ids: [id(3)], opens_at: new Date('2031-02-02T09:00Z'),
        deadline_at: new Date('2031-02-02T21:00Z'), next_lesson_id: null },
    ]);
  });

  it('denies unbound requests and exposes stored windows only through the actor-scoped read', async () => {
    const attempt = await seed(11, [[4, '2031-03-01T08:00Z', '2031-03-01T09:00Z']], false);
    await expect(attempt()).rejects.toMatchObject({ code: 'TF004' });
    const accept = await seed(12, [[5, '2031-03-01T12:00Z', '2031-03-01T13:00Z']]);
    await accept();
    await db.exec('SET ROLE tnm_backend');
    try {
      await expect(db.query('SELECT * FROM tnm_private.lesson_completion_windows')).rejects.toMatchObject({ code: '42501' });
      await db.query('SELECT set_config(\'tnm.actor_user_id\',$1,false)', [id(90)]);
      const read = async (actor: number) => (await db.query<{ data: object | null }>(
        'SELECT tnm_private.lesson_completion_window($1,$2) AS data', [id(actor), id(5)],
      )).rows[0].data;
      expect(await read(91)).toBeNull();
      expect(await read(90)).toMatchObject({ revision: 1, groupLessonIds: [id(5)] });
    } finally {
      await db.exec('RESET ROLE');
    }
  });

  it('rejects a partial schedule using the stored bound count', async () => {
    const accept = await seed(13, [[6, '2031-03-01T12:00Z', '2031-03-01T13:00Z']], true, 2);
    await expect(accept()).rejects.toMatchObject({code:'TF004'});
    expect((await db.query('SELECT status FROM public.tutoring_requests WHERE id=$1',[id(13)])).rows).toEqual([{status:'pending'}]);
  });
});
