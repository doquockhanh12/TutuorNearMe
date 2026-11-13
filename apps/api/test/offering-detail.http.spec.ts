import { NotFoundException } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TutorDiscoveryService } from '../src/tutors/discovery/tutor-discovery.service.js';
import { ClassesService } from '../src/classes/classes.service.js';
import { createReadTestApp, OTHER_ID, TUTOR_ID, USER_ID , READ_CONTEXT_HEADERS} from './read-test-app.js';

describe('published Offering detail HTTP boundary', () => {
  let h: Awaited<ReturnType<typeof createReadTestApp>>;
  const route = `/api/tutors/${TUTOR_ID}/offerings/${OTHER_ID}`;
  const detail = vi.fn().mockResolvedValue({ id: OTHER_ID, tutorId: TUTOR_ID, feePerSessionMinor: '9007199254740993' });
  const ownDetail = vi.fn().mockResolvedValue({ id: OTHER_ID, status: 'draft', feePerSessionMinor: '9007199254740993' });
  const get = (path = route) => request(h.app.getHttpServer()).get(path).set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS);
  beforeAll(async () => {
    h = await createReadTestApp();
    vi.spyOn(h.app.get(TutorDiscoveryService), 'offeringDetail').mockImplementation(detail);
    vi.spyOn(h.app.get(ClassesService), 'offeringDetail').mockImplementation(ownDetail);
  });
  afterAll(async () => { vi.restoreAllMocks(); await h.app.close(); });
  beforeEach(() => { Object.assign(h.identity, { role: 'learner', status: 'active' }); vi.clearAllMocks(); });

  it('routes both IDs explicitly and keeps exact money private from caches', async () => {
    const response = await get().expect(200);
    expect(detail).toHaveBeenCalledExactlyOnceWith(TUTOR_ID, OTHER_ID);
    expect(response.body.feePerSessionMinor).toBe('9007199254740993');
    expect(response.headers['cache-control']).toBe('private, no-store');
  });

  it('dispatches static Tutor ownership routes before the dynamic public Tutor detail route', async () => {
    h.identity.role = 'tutor';
    const response = await get(`/api/tutors/me/offerings/${OTHER_ID}`).expect(200);
    expect(response.body).toMatchObject({ id: OTHER_ID, status: 'draft' });
    expect(ownDetail).toHaveBeenCalledExactlyOnceWith(USER_ID, OTHER_ID);
    expect(detail).not.toHaveBeenCalled();
    ownDetail.mockClear();
    h.identity.role = 'learner';
    await get(`/api/tutors/me/offerings/${OTHER_ID}`).expect(403);
    expect(ownDetail).not.toHaveBeenCalled(); expect(detail).not.toHaveBeenCalled();
    await get().expect(200);
    expect(detail).toHaveBeenCalledExactlyOnceWith(TUTOR_ID, OTHER_ID);
    expect(h.db.$queryRaw.mock.calls.every(([parts]) => parts.join('').includes('auth02_session_lookup'))).toBe(true);
  });

  it('requires authentication, learner role and active account before the service', async () => {
    await request(h.app.getHttpServer()).get(route).expect(401);
    for (const role of ['tutor', 'admin']) { h.identity.role = role; await get().expect(403); }
    h.identity.role = 'learner'; h.identity.status = 'suspended'; await get().expect(401);
    expect(detail).not.toHaveBeenCalled();
  });

  it.each([`/api/tutors/invalid/offerings/${OTHER_ID}`, `/api/tutors/${TUTOR_ID}/offerings/invalid`, `${route}?include=address`, `${route}?userId=${OTHER_ID}`])('rejects malformed IDs or unknown detail query: %s', async path => {
    await get(path).expect(400);
    expect(detail).not.toHaveBeenCalled();
  });

  it('preserves an indistinguishable 404 for absent or mismatched tutor offerings', async () => {
    detail.mockRejectedValueOnce(new NotFoundException('Offering not found'));
    const response = await get().expect(404);
    expect(response.body.message).toBe('Offering not found');
    expect(JSON.stringify(response.body)).not.toMatch(/address|latitude|longitude/);
  });
});
