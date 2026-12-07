import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CsrfService } from '../../src/auth/csrf.service.js';
import { getAuthCookieName } from '../../src/auth/session-cookie.config.js';
import { createReadTestApp, OTHER_ID, project, READ_CONTEXT_HEADERS, TUTOR_ID, USER_ID } from '../read-test-app.js';

const listPath = '/api/notifications';
const streamPath = '/api/auth/realtime';
const access = `${getAuthCookieName('access', 'development')}=valid`;
const readTime = '2026-12-07T02:00:00.000Z';
const created = new Date('2026-12-06T03:00:00.000Z');
const ownId = '55000000-0000-4000-8000-000000000001';
const otherId = '55000000-0000-4000-8000-000000000002';
const previousId = '55000000-0000-4000-8000-000000000003';
const readPath = (id: string) => `${listPath}/${id}/read`;

function fixtureRow(id: string, recipient_id: string, title: string, read_at: Date | null) {
  return { id, recipient_id, title, type: 'lesson', body: 'Dữ liệu kiểm thử',
    action_url: '/learner/profile', read_at, created_at: created };
}

describe('S1 NOTICE HTTP against isolated fixture rows', () => {
  let h: Awaited<ReturnType<typeof createReadTestApp>>;
  let own: ReturnType<typeof fixtureRow>;
  let other: ReturnType<typeof fixtureRow>;
  let rows: ReturnType<typeof fixtureRow>[];
  let updateMany: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    h = await createReadTestApp();
    await h.app.listen(0, '127.0.0.1');
    own = fixtureRow(ownId, USER_ID, 'Thông báo của tài khoản hiện tại', null);
    other = fixtureRow(otherId, OTHER_ID, 'Thông báo của tài khoản khác', null);
    const previous = { ...fixtureRow(previousId, USER_ID, 'Thông báo đã đọc', created),
      created_at: new Date('2026-12-05T03:00:00.000Z') };
    rows = [own, other, previous];
    h.db.notifications.findMany.mockImplementation(async ({ where, select, orderBy, skip, take }) => rows
      .filter(row => row.recipient_id === where.recipient_id
        && (where.read_at === undefined || (where.read_at === null ? row.read_at === null : row.read_at !== null))
        && (!where.created_at?.gte || row.created_at >= where.created_at.gte)
        && (!where.created_at?.lte || row.created_at <= where.created_at.lte))
      .sort((a, b) => (a.created_at.getTime() - b.created_at.getTime()) * (orderBy[0].created_at === 'asc' ? 1 : -1))
      .slice(skip, skip + take).map(row => project(row, select)));
    const findFirst = vi.fn(async ({ where, select }) => {
      const candidate = rows.find(row => row.recipient_id === where.recipient_id && (!where.id || row.id === where.id));
      return candidate ? project(candidate, select) : null;
    });
    updateMany = vi.fn(async ({ where, data }) => {
      const candidate = rows.find(row => row.id === where.id && row.recipient_id === where.recipient_id
        && row.read_at === where.read_at);
      if (candidate) candidate.read_at = data.read_at;
      return { count: candidate ? 1 : 0 };
    });
    Object.assign(h.db.notifications, { findFirst, updateMany });
    h.db.$queryRaw.mockImplementation(async (sql, actor) => {
      if (!sql.join('?').includes('FROM public.users') || actor !== USER_ID) return [];
      return [{ id: USER_ID, role: h.identity.role, status: h.identity.status }];
    });
  });

  afterEach(async () => {
    vi.useRealTimers();
    await h?.app.close();
  });

  const get = (path: string) => request(h.app.getHttpServer()).get(path).set('Cookie', access).set(READ_CONTEXT_HEADERS);
  const patch = (id: string) => {
    const csrf = h.app.get(CsrfService);
    const pair = csrf.issue({ kind: 'authenticated', sessionId: TUTOR_ID });
    return request(h.app.getHttpServer()).patch(readPath(id)).set(READ_CONTEXT_HEADERS)
      .set('Cookie', `${access}; ${csrf.cookieName}=${pair.nonce}`)
      .set('Origin', 'http://localhost:5173').set('X-CSRF-Token', pair.token);
  };

  it.each(['learner', 'tutor', 'admin'])('T-API-100-CONTRACT lists only own rows for %s', async role => {
    h.identity.role = role;
    const result = await get(listPath).expect('Content-Type', /application\/json/).expect(200);
    expect(result.headers['cache-control']).toBe('private, no-store');
    expect(result.body.data.map((row: { id: string }) => row.id)).toEqual([ownId, previousId]);
    expect(result.body.data[0]).toEqual({
      id: ownId, title: own.title, body: own.body, action_url: own.action_url, type: own.type,
      read_at: null, created_at: created.toISOString(),
    });
    expect(result.body.meta).toEqual({ page: 1, limit: 20, hasMore: false });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it.each([
    { path: listPath, id: 'T-API-100-AUTH-RBAC' },
    { path: streamPath, id: 'T-API-151-AUTH-RBAC' },
  ])('$id returns 401 for guest/expired and 403 for super_admin', async ({ path }) => {
    await request(h.app.getHttpServer()).get(path).expect(401);
    h.db.sessions.findUnique.mockResolvedValueOnce({ user_id: OTHER_ID, not_after: new Date('2000-01-01') });
    await get(path).expect(401);
    h.identity.role = 'super_admin';
    await get(path).expect(403);
    expect(h.db.notifications.findMany).not.toHaveBeenCalled();
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('T-API-100-QUERY-EDGE applies limit, order, date and unread/read filters', async () => {
    const asc = await get(listPath + '?page=1&limit=1&order=asc').expect(200);
    expect(asc.body.data.map((row: { id: string }) => row.id)).toEqual([previousId]);
    expect(asc.body.meta).toEqual({ page: 1, limit: 1, hasMore: true });
    const unread = await get(listPath + '?status=unread&from=2026-12-06T03:00:00Z&to=2026-12-06T03:00:00Z').expect(200);
    expect(unread.body.data.map((row: { id: string }) => row.id)).toEqual([ownId]);
    const read = await get(listPath + '?status=read&page=2&limit=1').expect(200);
    expect(read.body).toEqual({ data: [], meta: { page: 2, limit: 1, hasMore: false } });
    for (const query of ['status=unknown', 'page=0', 'limit=51', 'from=2026-12-06',
      'from=2026-12-07T03:00:00Z&to=2026-12-06T03:00:00Z']) {
      const invalid = await get(`${listPath}?${query}`).expect(400);
      expect(invalid.body).toMatchObject({ statusCode: 400, code: 'INVALID_INPUT', requestId: expect.any(String) });
    }
  });

  it('T-API-151-CONTRACT opens a private SSE stream and emits empty ready/change frames', async () => {
    const signal = new AbortController();
    try {
      const response = await fetch(`${await h.app.getUrl()}${streamPath}`, {
        headers: { Cookie: access, ...READ_CONTEXT_HEADERS, Accept: 'text/event-stream' },
        signal: AbortSignal.any([signal.signal, AbortSignal.timeout(8000)]),
      });
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toMatch(/^text\/event-stream/);
      const reader = response.body!.getReader();
      const decoder = new TextDecoder();
      const nextFrame = async () => {
        let frame = '';
        while (!frame.includes('data: {}\n\n')) {
          const chunk = await reader.read();
          expect(chunk.done).toBe(false);
          frame += decoder.decode(chunk.value, { stream: true });
        }
        return frame;
      };
      expect(await nextFrame()).toMatch(/^\s*event: ready\n(?:id: \d+\n)?data: \{\}\n\n/u);
      rows.unshift(fixtureRow('55000000-0000-4000-8000-000000000004', USER_ID, 'Thông báo mới', null));
      expect(await nextFrame()).toMatch(/^event: notifications\.changed\n(?:id: \d+\n)?data: \{\}\n\n/u);
      await reader.cancel();
    } finally {
      signal.abort();
    }
  }, 9500);

  it('T-API-162-MUTATION persists a read timestamp and removes the row from the unread page', async () => {
    vi.setSystemTime(new Date(readTime));
    expect((await get(listPath + '?status=unread').expect(200)).body.data.map((row: { id: string }) => row.id)).toEqual([ownId]);
    const response = await patch(ownId).send({}).expect('Content-Type', /application\/json/).expect(200);
    expect(response.body).toEqual({ id: ownId, read_at: readTime });
    expect((await get(listPath + '?status=unread').expect(200)).body.data).toEqual([]);
    expect(own.read_at?.toISOString()).toBe(readTime);
    expect(other.read_at).toBeNull();
  });

  it('T-API-162-AUTH-CSRF rejects unauthenticated, missing CSRF and ineligible roles before updating', async () => {
    await request(h.app.getHttpServer()).patch(readPath(ownId)).send({}).expect(401);
    await request(h.app.getHttpServer()).patch(readPath(ownId)).set(READ_CONTEXT_HEADERS).set('Cookie', access)
      .set('Origin', 'http://localhost:5173').send({}).expect(403);
    h.identity.role = 'super_admin';
    await patch(ownId).send({}).expect(403);
    expect(updateMany).not.toHaveBeenCalled();
    expect(own.read_at).toBeNull();
  });

  it('T-API-162-DTO-400 rejects invalid IDs, query keys and unknown body keys before updating', async () => {
    for (const call of [
      patch('invalid-id').send({}),
      patch(ownId).query({ unexpected: 'x' }).send({}),
      patch(ownId).send({ unexpected: 'x' }),
    ]) {
      const result = await call.expect(400);
      expect(result.body).toMatchObject({ statusCode: 400, code: 'INVALID_INPUT', requestId: expect.any(String) });
    }
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('T-API-162-SCOPE-OWN keeps a different recipient row unread', async () => {
    await patch(otherId).send({}).expect(404);
    expect(own.read_at).toBeNull();
    expect(other.read_at).toBeNull();
  });

  it('T-API-162-RACE-STATE keeps the first timestamp across repeat requests', async () => {
    vi.setSystemTime(new Date(readTime));
    const first = await patch(ownId).send({}).expect(200);
    vi.setSystemTime(new Date('2026-12-07T02:00:15.000Z'));
    const replays = await Promise.all([patch(ownId).send({}).expect(200), patch(ownId).send({}).expect(200)]);
    expect(replays.map(item => item.body)).toEqual([first.body, first.body]);
    expect(own.read_at?.toISOString()).toBe(readTime);
  });
});
