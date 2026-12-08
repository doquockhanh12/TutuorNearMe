import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LearnersService } from '../src/learners/learners.service.js';
import { createReadTestApp, OTHER_ID, USER_ID, READ_CONTEXT_HEADERS } from './read-test-app.js';

type Harness = Awaited<ReturnType<typeof createReadTestApp>>;

// Reuse the project HTTP test harness, real NestJS controllers and real guards.
// Mock only business logic, so these tests focus on the HTTP boundary.
describe('Learner profile HTTP boundary', () => {
  let h: Harness;
  let service: LearnersService;

  const get = () =>
    request(h.app.getHttpServer())
      .get('/api/learners/me/profile')
      .set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS);

  const patch = (body: Record<string, unknown>) =>
    request(h.app.getHttpServer())
      .patch('/api/learners/me/profile')
      .set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS)
      .send(body);

  beforeEach(async () => {
    h = await createReadTestApp();
    service = h.app.get(LearnersService);

    vi.spyOn(service, 'getOwnProfile').mockResolvedValue({
      id: USER_ID,
      display_name: 'Người học',
      role: 'learner',
    } as never);

    vi.spyOn(service, 'updateOwnProfile').mockResolvedValue({
      id: USER_ID,
      display_name: 'Tên mới',
      role: 'learner',
    } as never);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await h.app.close();
  });

  it('rejects unauthenticated GET and PATCH', async () => {
    const unauthGet = await request(h.app.getHttpServer())
      .get('/api/learners/me/profile');
    const unauthPatch = await request(h.app.getHttpServer())
      .patch('/api/learners/me/profile')
      .send({ displayName: 'Tên mới' });

    expect(unauthGet.status).toBe(401);
    expect(unauthPatch.status).toBe(401);
    expect(service.getOwnProfile).not.toHaveBeenCalled();
    expect(service.updateOwnProfile).not.toHaveBeenCalled();
  });

  it.each(['tutor', 'admin', 'super_admin'] as const)(
    'rejects role %s for both routes',
    async (role) => {
      h.identity.role = role;

      expect((await get()).status).toBe(403);
      expect((await patch({ displayName: 'Tên mới' })).status).toBe(403);
      expect(service.getOwnProfile).not.toHaveBeenCalled();
      expect(service.updateOwnProfile).not.toHaveBeenCalled();
    },
  );

  it('rejects an expired session before reading the Learner profile', async () => {
    h.db.sessions.findUnique.mockResolvedValueOnce({ user_id: OTHER_ID, not_after: new Date(0) });
    expect((await get()).status).toBe(401);
    expect(service.getOwnProfile).not.toHaveBeenCalled();
  });

  it('GET returns owned profile with no-store cache header', async () => {
    const response = await get();

    expect(response.status).toBe(200);
    expect(response.body.id).toBe(USER_ID);
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(service.getOwnProfile).toHaveBeenCalledExactlyOnceWith(USER_ID);
  });

  it('GET rejects unknown query parameters', async () => {
    const response = await request(h.app.getHttpServer())
      .get('/api/learners/me/profile?userId=someone-else')
      .set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS);

    expect(response.status).toBe(400);
    expect(service.getOwnProfile).not.toHaveBeenCalled();
  });

  it('PATCH derives learner identity from auth, never body', async () => {
    const response = await patch({ displayName: 'Tên mới' });

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(service.updateOwnProfile).toHaveBeenCalledExactlyOnceWith(
      USER_ID,
      expect.objectContaining({ displayName: 'Tên mới' }),
    );

    const injected = await patch({ displayName: 'Tên mới', userId: USER_ID });
    expect(injected.status).toBe(400);
    expect(service.updateOwnProfile).toHaveBeenCalledTimes(1);
  });

  it.each([
    { legalName: 'Tên pháp lý' },
    { identityVerificationStatus: 'verified' },
    { email: 'changed@example.test' },
    { dateOfBirth: '2007-01-01' },
  ])('rejects protected property %j', async (body) => {
    expect((await patch(body)).status).toBe(400);
    expect(service.updateOwnProfile).not.toHaveBeenCalled();
  });

  it.each([
    { displayName: null },
    { addressLine: null },
    { displayName: 123 },
    { displayName: 'A' },
    { addressLine: '123' },
    { displayName: 'x'.repeat(151) },
    { addressLine: 'x'.repeat(501) },
  ])('rejects invalid input %j', async (body) => {
    expect((await patch(body)).status).toBe(400);
    expect(service.updateOwnProfile).not.toHaveBeenCalled();
  });
});
