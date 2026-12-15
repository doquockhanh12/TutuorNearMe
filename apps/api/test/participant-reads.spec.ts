import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createReadTestApp, OTHER_ID, USER_ID, TUTOR_ID, project , READ_CONTEXT_HEADERS} from './read-test-app.js';

let h: Awaited<ReturnType<typeof createReadTestApp>>;
beforeEach(async () => {
  h = await createReadTestApp();
  h.db.$queryRaw.mockResolvedValue([{id:TUTOR_ID,funding:{fundingStatus:'unfunded',amountMinor:'9007199254740993',currency:'VND',sessionCount:0,expiresAt:null}}]);
});
afterEach(async () => { await h.app.close(); });
const get = (path: string) => request(h.app.getHttpServer()).get(path).set('Cookie', 'tnm_access_dev=valid').set(READ_CONTEXT_HEADERS);

describe.each(['requests', 'lessons'] as const)('Batch B %s read security', (resource) => {
  const model = () => resource === 'requests' ? h.db.tutoring_requests : h.db.lessons;
  const route = `/api/${resource}`;
  // The lesson reader projects status, participant and attendance in one SQL statement.
  const lessonReads = () => h.db.$queryRaw.mock.calls.filter(([sql]) =>
    Array.isArray(sql) && sql.join('').includes('JOIN LATERAL tnm_private.lesson_participant_status'));
  function expectLessonRead(position: number, role: 'tutor' | 'learner', id: string | null) {
    const [parts, ...values] = lessonReads()[position];
    const sql = parts.join('?').replace(/\s+/g, ' ');
    expect(values.slice(0, 3)).toEqual([USER_ID, role, id]);
    expect(sql).toContain('f.lesson_id IS NULL OR l.id=f.lesson_id');
    expect(sql).toContain('JOIN public.tutor_profiles t ON t.id=l.tutor_id');
    expect(sql).toContain("f.actor_role='learner' AND l.learner_id=f.actor_id");
    expect(sql).toContain("f.actor_role='tutor' AND t.user_id=f.actor_id");
    expect(sql).not.toMatch(/\b(?:metadata|tutor_notes|email|lesson_learning_records)\b|\w+\.\*/i);
  }
  beforeEach(() => {
    if (resource === 'lessons') h.db.$queryRaw.mockResolvedValue([]);
  });
  const row = () => ({ id: TUTOR_ID, learner_id: USER_ID, tutor_id: OTHER_ID,
    fee_per_session_minor: 9007199254740993n, currency: 'VND', status: resource === 'requests' ? 'pending' : 'scheduled',
    created_at: new Date('2026-10-10T10:00:00Z'), starts_at: new Date('2026-10-11T10:00:00Z'),
    ends_at: new Date('2026-10-11T10:45:00Z'), tutor_profiles: { users_tutor_profiles_user_idTousers: { display_name: 'Tutor' } },
    users: { display_name: 'Learner', email: 'private@test.invalid' },
    request_schedule_slots: [],
    metadata: { secret: 'private' }, lesson_learning_records: { tutor_notes: 'private' },
  });

  it.each(['', `/${TUTOR_ID}`])('requires authentication at %s', async (suffix) => {
    expect((await request(h.app.getHttpServer()).get(route + suffix)).status).toBe(401);
  });
  it.each(['', `/${TUTOR_ID}`])('denies admin without participant permissions at %s', async (suffix) => {
    h.identity.role = 'admin';
    expect((await get(route + suffix)).status).toBe(403);
    expect(model().findFirst).not.toHaveBeenCalled(); expect(model().findMany).not.toHaveBeenCalled();
    expect(lessonReads()).toHaveLength(0);
  });
  it('reads participant snapshot, ISO times and exact money, without secret relations or writes', async () => {
    const original = row();
    const before = structuredClone(original);
    if (resource === 'lessons') {
      h.db.$queryRaw.mockResolvedValue([{
        id: original.id, fee_per_session_minor: original.fee_per_session_minor,
        created_at: original.created_at, starts_at: original.starts_at, ends_at: original.ends_at,
        learner_name: original.users.display_name, tutor_name: 'Tutor', status: original.status,
        meeting_url: 'https://private.invalid', join_allowed: false, group_lesson_ids: null,
      }]);
    } else {
      model().findFirst.mockImplementation(async ({ where, select }) =>
        where.id === original.id && where.learner_id === USER_ID ? project(original, select) : null);
    }
    const r = await get(`${route}/${TUTOR_ID}`);
    expect(r.status).toBe(200); expect(r.body.fee_per_session_minor).toBe('9007199254740993');
    expect(r.body.metadata).toBeUndefined(); expect(r.body.users.email).toBeUndefined();
    expect(r.body.lesson_learning_records).toBeUndefined();
    expect(r.body.created_at).toBe('2026-10-10T10:00:00.000Z');
    expect(r.headers['cache-control']).toBe('private, no-store');
    expect(original).toEqual(before);
    if (resource === 'lessons') {
      expectLessonRead(0, 'learner', TUTOR_ID);
      expect(r.body.users).toEqual({ display_name: 'Learner' });
      expect(r.body.meeting_url).toBeNull();
      expect(r.body.starts_at).toBe(original.starts_at.toISOString());
      return;
    }
    expect(model().findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: TUTOR_ID, learner_id: USER_ID } }));
  });
  if (resource === 'requests') it('returns independent request schedules without reading the retired shared availability pool', async () => {
    const source = { id: OTHER_ID, starts_at: new Date('2030-10-11T18:00:00Z'), ends_at: new Date('2030-10-11T20:00:00Z') };
    const value = { ...row(), request_schedule_slots: [{ id: TUTOR_ID, starts_at: source.starts_at,
      ends_at: new Date('2030-10-11T19:00:00Z'), status: 'proposed', tutor_availability_slots: source, offer_session_slots: null }] };
    model().findFirst.mockImplementation(async ({ select }) => project(value, select));
    h.identity.role = 'tutor';
    const tutorRead = await get(`${route}/${TUTOR_ID}`).expect(200);
    expect(tutorRead.body).not.toHaveProperty('availabilityWarnings');
    expect(tutorRead.body.request_schedule_slots[0]).toMatchObject({ id: TUTOR_ID, status: 'proposed',
      starts_at: '2030-10-11T18:00:00.000Z', ends_at: '2030-10-11T19:00:00.000Z' });
    expect(tutorRead.body.request_schedule_slots[0]).not.toHaveProperty('tutor_availability_slots');
    expect(tutorRead.body.request_schedule_slots[0]).not.toHaveProperty('offer_session_slots');
    const projection = model().findFirst.mock.calls[0][0].select.request_schedule_slots.select;
    expect(projection).not.toHaveProperty('tutor_availability_slots');
    expect(projection).not.toHaveProperty('offer_session_slots');
    h.identity.role = 'learner';
    expect((await get(`${route}/${TUTOR_ID}`).expect(200)).body).not.toHaveProperty('availabilityWarnings');
  });
  it('denies learner access to an existing other-account resource identically to missing IDs', async () => {
    const foreign = { ...row(), learner_id: OTHER_ID };
    model().findFirst.mockImplementation(async ({ where, select }) =>
      where.id === foreign.id && where.learner_id === foreign.learner_id ? project(foreign, select) : null);
    expect((await get(`${route}/${TUTOR_ID}`)).status).toBe(404);
    expect((await get(`${route}/${OTHER_ID}`)).status).toBe(404);
    if (resource === 'lessons') {
      expectLessonRead(0, 'learner', TUTOR_ID);
      expectLessonRead(1, 'learner', OTHER_ID);
    }
  });
  it('scopes tutor detail/list using tutor_profiles.user_id, not tutor_id = userId', async () => {
    h.identity.role = 'tutor';
    await get(route); await get(`${route}/${TUTOR_ID}`);
    if (resource === 'lessons') {
      expectLessonRead(0, 'tutor', null);
      expectLessonRead(1, 'tutor', TUTOR_ID);
      return;
    }
    expect(model().findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({
      tutor_profiles: { is: { user_id: USER_ID } },
    }) }));
    expect(model().findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: {
      id: TUTOR_ID, tutor_profiles: { is: { user_id: USER_ID } },
    } }));
  });
  it('denies tutor access to another tutor resource', async () => {
    h.identity.role = 'tutor';
    model().findFirst.mockImplementation(async ({ where, select }) =>
      where.tutor_profiles?.is?.user_id === OTHER_ID ? project(row(), select) : null);
    expect((await get(`${route}/${TUTOR_ID}`)).status).toBe(404);
    if (resource === 'lessons') expectLessonRead(0, 'tutor', TUTOR_ID);
  });
  it('returns bounded empty pagination', async () => {
    const r = await get(route);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ data: [], meta: { page: 1, limit: 20, hasMore: false } });
  });
  it('applies status/date filters and stable sorting with a lookahead row', async () => {
    const ids = [TUTOR_ID, OTHER_ID, USER_ID];
    if (resource === 'requests') model().findMany.mockResolvedValue([row(), row(), row()]);
    if (resource === 'lessons') {
      h.db.$queryRaw.mockResolvedValue(ids.map(id => ({ id, status: 'completed', outcome: 'completed',
        fee_per_session_minor: row().fee_per_session_minor, starts_at: row().starts_at, ends_at: row().ends_at,
        outcome_at: row().ends_at, completed_at: row().ends_at, join_allowed: false })));
    }
    const sort = resource === 'requests' ? 'updated_at' : 'starts_at';
    const status = resource === 'requests' ? 'accepted' : 'completed';
    const r = await get(`${route}?page=2&limit=2&sort=${sort}&order=asc&status=${status}&from=2026-10-01T00:00:00Z&to=2026-10-31T00:00:00Z`);
    expect(r.status).toBe(200); expect(r.body.data).toHaveLength(2);
    expect(r.body.meta).toEqual({ page: 2, limit: 2, hasMore: true });
    if (resource === 'lessons') {
      expect(r.body.data.map(lesson => lesson.id)).toEqual(ids.slice(0, 2));
      expect(r.body.data.every(lesson => lesson.status === status)).toBe(true);
      expectLessonRead(0, 'learner', null);
      const [query, ...args] = lessonReads()[0];
      expect(query.join(' ')).toContain('effective.status=');
      expect(query.join(' ')).toMatch(/l\.id END ASC/);
      expect(args).toContain(status);
      expect(args).toContainEqual(new Date('2026-10-01T00:00:00Z'));
      expect(args).toContainEqual(new Date('2026-10-31T00:00:00Z'));
      expect(args.slice(-2)).toEqual([3, 2]);
      expect(lessonReads()).toHaveLength(1);
      expect(model().findMany).not.toHaveBeenCalled();
      return;
    }
    expect(model().findMany).toHaveBeenCalledWith(expect.objectContaining({
      skip: 2, take: 3, orderBy: [{ [sort]: 'asc' }, { id: 'asc' }],
      where: expect.objectContaining({ learner_id: USER_ID, status,
        created_at: {
          gte: new Date('2026-10-01T00:00:00Z'), lte: new Date('2026-10-31T00:00:00Z'),
        },
      }),
    }));
  });
  it.each(['limit=51', 'limit=0', 'page=-1', 'page=10001', 'page=1.5', 'page=', 'limit=1e1',
    'sort=password', 'order=sideways', 'status=unknown', `userId=${OTHER_ID}`, `tutorId=${OTHER_ID}`,
    'from=2026-02-30T00:00:00Z', 'from=2026-10-10', 'from=2026-10-10T00:00:00',
    'from=2026-10-02T00:00:00Z&to=2026-10-01T00:00:00Z',
    'from=2020-01-01T00:00:00Z&to=2026-01-01T00:00:00Z', 'limit=2&limit=3'])('rejects invalid query %s', async (query) => {
    expect((await get(`${route}?${query}`)).status).toBe(400);
    expect(lessonReads()).toHaveLength(0);
    expect(model().findMany).not.toHaveBeenCalled();
  });
  it('validates path and rejects detail query injection', async () => {
    expect((await get(`${route}/invalid-id`)).status).toBe(400);
    expect((await get(`${route}/${TUTOR_ID}?role=admin`)).status).toBe(400);
    expect(lessonReads()).toHaveLength(0);
    expect(model().findFirst).not.toHaveBeenCalled();
  });
  it('never invokes a mutation delegate on GET', async () => {
    const update = vi.fn(); const create = vi.fn(); const remove = vi.fn();
    Object.assign(model(), { update, create, delete: remove });
    await get(route); await get(`${route}/${TUTOR_ID}`);
    expect(update).not.toHaveBeenCalled(); expect(create).not.toHaveBeenCalled(); expect(remove).not.toHaveBeenCalled();
  });
});
