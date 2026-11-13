import { NotFoundException } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SavedOfferingsService } from '../src/learners/saved-offerings.service.js';
import { createReadTestApp, OTHER_ID, USER_ID , READ_CONTEXT_HEADERS} from './read-test-app.js';

describe('Offering bookmark HTTP ownership and validation', () => {
  let h: Awaited<ReturnType<typeof createReadTestApp>>;
  const route = '/api/users/me/saved-offerings';
  const list = vi.fn().mockResolvedValue({ data: [], meta: { page: 1, limit: 20, hasMore: false } });
  const save = vi.fn().mockResolvedValue(undefined);
  const remove = vi.fn().mockResolvedValue(undefined);
  const call = (method: 'get' | 'put' | 'delete', path: string, body?: object, authenticated = true) => {
    const req = request(h.app.getHttpServer())[method](path);
    if (authenticated) req.set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS);
    return body === undefined ? req : req.send(body);
  };
  beforeAll(async () => {
    h = await createReadTestApp();
    const service = h.app.get(SavedOfferingsService);
    vi.spyOn(service, 'list').mockImplementation(list);
    vi.spyOn(service, 'save').mockImplementation(save);
    vi.spyOn(service, 'remove').mockImplementation(remove);
  });
  afterAll(async () => { vi.restoreAllMocks(); await h.app.close(); });
  beforeEach(() => {
    Object.assign(h.identity, { role: 'learner', status: 'active' });
    vi.clearAllMocks();
  });

  it('binds every operation to the authenticated learner and uses Offering IDs', async () => {
    const response = await call('get', `${route}?offeringIds=${OTHER_ID}&page=2&limit=1&order=asc`).expect(200);
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(list).toHaveBeenCalledExactlyOnceWith(USER_ID, expect.objectContaining({ offeringIds: [OTHER_ID], page: 2, limit: 1, order: 'asc' }));
    await call('put', `${route}/${OTHER_ID}`, {}).expect(204);
    await call('delete', `${route}/${OTHER_ID}`, {}).expect(204);
    expect(save).toHaveBeenCalledExactlyOnceWith(USER_ID, OTHER_ID);
    expect(remove).toHaveBeenCalledExactlyOnceWith(USER_ID, OTHER_ID);
  });

  it.each(['get', 'put', 'delete'] as const)('%s rejects missing authentication and foreign roles before the service', async method => {
    const path = method === 'get' ? route : `${route}/${OTHER_ID}`;
    const body = method === 'get' ? undefined : {};
    await call(method, path, body, false).expect(401);
    for (const role of ['tutor', 'admin']) {
      h.identity.role = role;
      await call(method, path, body).expect(403);
    }
    h.identity.role = 'learner'; h.identity.status = 'suspended';
    await call(method, path, body).expect(401);
    expect(list).not.toHaveBeenCalled(); expect(save).not.toHaveBeenCalled(); expect(remove).not.toHaveBeenCalled();
  });

  it.each(['offeringIds=bad', `offeringIds=${OTHER_ID},${OTHER_ID}`, `offeringIds=${Array(21).fill(OTHER_ID).join(',')}`,
    'page=0', 'limit=51', `userId=${OTHER_ID}`, 'tutorIds=bad', 'order=sideways',
    'from=2030-02-30T00:00:00Z'])('rejects malformed list query %s', async query => {
    await call('get', `${route}?${query}`).expect(400);
    expect(list).not.toHaveBeenCalled();
  });

  it.each(['put', 'delete'] as const)('%s rejects malformed IDs, injected owners and unknown query fields', async method => {
    await call(method, `${route}/invalid`, {}).expect(400);
    await call(method, `${route}/${OTHER_ID}`, { userId: OTHER_ID }).expect(400);
    await call(method, `${route}/${OTHER_ID}?userId=${OTHER_ID}`, {}).expect(400);
    expect(save).not.toHaveBeenCalled(); expect(remove).not.toHaveBeenCalled();
  });

  it('keeps hidden and absent offerings indistinguishable', async () => {
    save.mockRejectedValueOnce(new NotFoundException('Offering not found'));
    const response = await call('put', `${route}/${OTHER_ID}`, {}).expect(404);
    expect(response.body.message).toBe('Offering not found');
    expect(JSON.stringify(response.body)).not.toMatch(/address|latitude|longitude/);
  });
});
