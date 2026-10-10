import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createReadTestApp, OTHER_ID, USER_ID, TUTOR_ID, project } from './read-test-app.js';

let h: Awaited<ReturnType<typeof createReadTestApp>>;
beforeEach(async () => { h = await createReadTestApp(); });
afterEach(async () => { await h.app.close(); });
const get = (path: string) => request(h.app.getHttpServer()).get(path).set('Cookie', 'tnm_access_dev=valid');

describe.each(['requests', 'lessons'] as const)('Batch B %s read security', (resource) => {
  const model = () => resource === 'requests' ? h.db.tutoring_requests : h.db.lessons;
  const route = `/api/${resource}`;
  const row = () => ({ id: TUTOR_ID, learner_id: USER_ID, tutor_id: OTHER_ID,
    fee_per_session_minor: 9007199254740993n, currency: 'VND', status: resource === 'requests' ? 'pending' : 'scheduled',
    created_at: new Date('2026-10-10T10:00:00Z'), starts_at: new Date('2026-10-11T10:00:00Z'),
    ends_at: new Date('2026-10-11T10:45:00Z'), tutor_profiles: { users_tutor_profiles_user_idTousers: { display_name: 'Tutor' } },
    users: { display_name: 'Learner', email: 'private@test.invalid' },
    metadata: { secret: 'private' }, lesson_learning_records: { tutor_notes: 'private' },
  });

  it.each(['', `/${TUTOR_ID}`])('requires authentication at %s', async (suffix) => {
    expect((await request(h.app.getHttpServer()).get(route + suffix)).status).toBe(401);
  });
  it.each(['', `/${TUTOR_ID}`])('denies admin without participant permissions at %s', async (suffix) => {
    h.identity.role = 'admin';
    expect((await get(route + suffix)).status).toBe(403);
    expect(model().findFirst).not.toHaveBeenCalled(); expect(model().findMany).not.toHaveBeenCalled();
  });
  it('reads participant snapshot, ISO times and exact money, without secret relations or writes', async () => {
    const original = row();
    const before = structuredClone(original);
    model().findFirst.mockImplementation(async ({ where, select }) =>
      where.id === original.id && where.learner_id === USER_ID ? project(original, select) : null);
    const r = await get(`${route}/${TUTOR_ID}`);
    expect(r.status).toBe(200); expect(r.body.fee_per_session_minor).toBe('9007199254740993');
    expect(r.body.metadata).toBeUndefined(); expect(r.body.users.email).toBeUndefined();
    expect(r.body.lesson_learning_records).toBeUndefined();
    expect(r.body.created_at).toBe('2026-10-10T10:00:00.000Z');
    expect(r.headers['cache-control']).toBe('private, no-store');
    expect(original).toEqual(before);
    expect(model().findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: TUTOR_ID, learner_id: USER_ID } }));
  });
  it('denies learner access to an existing other-account resource identically to missing IDs', async () => {
    const foreign = { ...row(), learner_id: OTHER_ID };
    model().findFirst.mockImplementation(async ({ where, select }) =>
      where.id === foreign.id && where.learner_id === foreign.learner_id ? project(foreign, select) : null);
    expect((await get(`${route}/${TUTOR_ID}`)).status).toBe(404);
    expect((await get(`${route}/${OTHER_ID}`)).status).toBe(404);
  });
  it('scopes tutor detail/list using tutor_profiles.user_id, not tutor_id = userId', async () => {
    h.identity.role = 'tutor';
    await get(route); await get(`${route}/${TUTOR_ID}`);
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
  });
  it('returns bounded empty pagination', async () => {
    const r = await get(route);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ data: [], meta: { page: 1, limit: 20, hasMore: false } });
  });
  it('applies status/date filters and stable sorting with a lookahead row', async () => {
    model().findMany.mockResolvedValue([row(), row(), row()]);
    const sort = resource === 'requests' ? 'updated_at' : 'starts_at';
    const status = resource === 'requests' ? 'accepted' : 'completed';
    const r = await get(`${route}?page=2&limit=2&sort=${sort}&order=asc&status=${status}&from=2026-10-01T00:00:00Z&to=2026-10-31T00:00:00Z`);
    expect(r.status).toBe(200); expect(r.body.data).toHaveLength(2);
    expect(r.body.meta).toEqual({ page: 2, limit: 2, hasMore: true });
    expect(model().findMany).toHaveBeenCalledWith(expect.objectContaining({
      skip: 2, take: 3, orderBy: [{ [sort]: 'asc' }, { id: 'asc' }],
      where: expect.objectContaining({ learner_id: USER_ID, status,
        [resource === 'requests' ? 'created_at' : 'starts_at']: {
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
    expect(model().findMany).not.toHaveBeenCalled();
  });
  it('validates path and rejects detail query injection', async () => {
    expect((await get(`${route}/invalid-id`)).status).toBe(400);
    expect((await get(`${route}/${TUTOR_ID}?role=admin`)).status).toBe(400);
    expect(model().findFirst).not.toHaveBeenCalled();
  });
  it('never invokes a mutation delegate on GET', async () => {
    const update = vi.fn(); const create = vi.fn(); const remove = vi.fn();
    Object.assign(model(), { update, create, delete: remove });
    await get(route); await get(`${route}/${TUTOR_ID}`);
    expect(update).not.toHaveBeenCalled(); expect(create).not.toHaveBeenCalled(); expect(remove).not.toHaveBeenCalled();
  });
});
