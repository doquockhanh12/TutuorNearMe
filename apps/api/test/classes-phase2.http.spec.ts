import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClassesService } from '../src/classes/classes.service.js';
import { createReadTestApp, OTHER_ID, TUTOR_ID, USER_ID , READ_CONTEXT_HEADERS} from './read-test-app.js';

const learnerBody = { operationId: randomUUID(), disciplineId: OTHER_ID, title: 'Class', learningGoal: 'Learn', feePerSessionMinor: '220000',
  sessionMinutes: 45, format: 'online', schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday: 2, startsAt: '10:00' }] } };
const tutorBody = { operationId: randomUUID(), disciplineId: OTHER_ID, title: 'Class', description: 'Tutor course', feePerSessionMinor: '220000',
  sessionMinutes: 45, formats: ['online'], schedule: learnerBody.schedule };

describe('Classes Phase 2 trusted creator HTTP contract', () => {
  let h: Awaited<ReturnType<typeof createReadTestApp>>;
  let app: INestApplication;
  const learnerCreate = vi.fn().mockResolvedValue({ id: OTHER_ID, status: 'open', moderation_status: 'pending', feePerSessionMinor: '220000', currency: 'VND' });
  const tutorCreate = vi.fn().mockResolvedValue({ id: TUTOR_ID, status: 'active', feePerSessionMinor: '220000', currency: 'VND' });
  const post = (body: object) => request(app.getHttpServer()).post(h.identity.role === 'tutor' ? '/api/tutors/me/offerings' : '/api/classes').set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS).send(body);

  beforeAll(async () => {
    h = await createReadTestApp({ chatV2: true }); app = h.app;
    vi.spyOn(app.get(ClassesService), 'createClass').mockImplementation(learnerCreate);
    vi.spyOn(app.get(ClassesService), 'createOffering').mockImplementation(tutorCreate);
  });
  afterAll(async () => { vi.restoreAllMocks(); await app?.close(); });
  beforeEach(() => {
    h.identity.role = 'learner'; h.identity.status = 'active'; h.identity.identity_verification_status = 'verified';
    vi.clearAllMocks();
  });

  it('keeps the existing Learner DTO, pending moderation, ownership and response', async () => {
    const response = await post(learnerBody);
    expect(response.status).toBe(201);
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(response.body).toMatchObject({ id: OTHER_ID, moderation_status: 'pending', feePerSessionMinor: '220000', currency: 'VND' });
    expect(learnerCreate).toHaveBeenCalledExactlyOnceWith(USER_ID, expect.objectContaining(learnerBody));
    expect(tutorCreate).not.toHaveBeenCalled();
  });

  it('maps a Tutor creator to the existing offering service with its canonical tuition', async () => {
    h.identity.role = 'tutor';
    const response = await post(tutorBody);
    expect(response.status).toBe(201);
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(response.body).toMatchObject({ id: TUTOR_ID, status: 'active', feePerSessionMinor: '220000', currency: 'VND' });
    expect(tutorCreate).toHaveBeenCalledExactlyOnceWith(USER_ID, expect.objectContaining(tutorBody));
    expect(learnerCreate).not.toHaveBeenCalled();
  });

  it('preserves the Tutor offering compatibility route', async () => {
    h.identity.role = 'tutor';
    const response = await request(app.getHttpServer()).post('/api/tutors/me/offerings').set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS).send(tutorBody);
    expect(response.status).toBe(201);
    expect(tutorCreate).toHaveBeenCalledExactlyOnceWith(USER_ID, expect.objectContaining(tutorBody));
  });

  it.each(['learner', 'tutor'])('%s rejects the other creator schema and unknown ownership, role, and verification fields', async (role) => {
    h.identity.role = role;
    const body = role === 'learner' ? learnerBody : tutorBody;
    expect((await post(role === 'learner' ? tutorBody : learnerBody)).status).toBe(400);
    for (const field of ['role', 'creatorRole', 'classKind', 'learnerId', 'tutorId', 'status', 'moderationStatus', 'identity_verification_status']) {
      expect((await post({ ...body, [field]: 'admin' })).status).toBe(400);
    }
    expect(learnerCreate).not.toHaveBeenCalled(); expect(tutorCreate).not.toHaveBeenCalled();
  });

  it('Tutor rejects free-form schedule and Learner address/format fields rather than discarding them', async () => {
    h.identity.role = 'tutor';
    for (const extra of [{ slots: learnerBody.schedule.slots }, { format: 'online' }, { addressId: OTHER_ID }, { scheduleSlotIds: [OTHER_ID] }]) {
      expect((await post({ ...tutorBody, ...extra })).status).toBe(400);
    }
    expect(tutorCreate).not.toHaveBeenCalled();
  });

  it.each(['learner', 'tutor'])('%s denies every nonverified identity and inactive account before creating anything', async (role) => {
    h.identity.role = role;
    const body = role === 'learner' ? learnerBody : tutorBody;
    for (const state of ['unverified', 'pending', 'rejected']) {
      h.identity.identity_verification_status = state;
      const denied = await post(body);
      expect(denied.status).toBe(403);
      expect(denied.body.code).toBe('IDENTITY_VERIFICATION_REQUIRED');
    }
    h.identity.identity_verification_status = 'verified'; h.identity.status = 'suspended';
    expect((await post(body)).status).toBe(401);
    expect(learnerCreate).not.toHaveBeenCalled(); expect(tutorCreate).not.toHaveBeenCalled();
  });

  it('Admin cannot create either class kind', async () => {
    h.identity.role = 'admin';
    expect((await post(learnerBody)).status).toBe(403);
    expect((await post(tutorBody)).status).toBe(403);
    expect(learnerCreate).not.toHaveBeenCalled(); expect(tutorCreate).not.toHaveBeenCalled();
  });

  it.each(['learner', 'tutor'])('%s requires a valid JWT and nonrevoked session', async (role) => {
    h.identity.role = role;
    const body = role === 'learner' ? learnerBody : tutorBody;
    expect((await request(app.getHttpServer()).post('/api/classes').send(body)).status).toBe(401);
    expect((await request(app.getHttpServer()).post('/api/classes').set('Authorization', 'Bearer invalid').set(READ_CONTEXT_HEADERS).send(body)).status).toBe(401);
    h.db.sessions.findUnique.mockResolvedValueOnce(null);
    expect((await post(body)).status).toBe(401);
    expect(learnerCreate).not.toHaveBeenCalled(); expect(tutorCreate).not.toHaveBeenCalled();
  });

  it.each(['learner', 'tutor'])('%s cookie-auth creation retains CSRF validation', async (role) => {
    h.identity.role = role;
    expect((await request(app.getHttpServer()).post('/api/classes').set('Cookie', 'tnm_access_dev=valid').set(READ_CONTEXT_HEADERS)
      .set('Origin', 'http://localhost:5173').send(role === 'learner' ? learnerBody : tutorBody)).status).toBe(403);
    expect(learnerCreate).not.toHaveBeenCalled(); expect(tutorCreate).not.toHaveBeenCalled();
  });

  it.each(['learner', 'tutor'])('%s validates required tuition and nested schema', async (role) => {
    h.identity.role = role;
    const body = role === 'learner' ? learnerBody : tutorBody;
    for (const fee of ['0', '-1', '1.5', 220000, null]) expect((await post({ ...body, feePerSessionMinor: fee })).status).toBe(400);
    expect((await post({ ...body, disciplineId: 'bad-id' })).status).toBe(400);
    expect((await post({ ...body, sessionMinutes: '45' })).status).toBe(400);
    if (role === 'learner') {
      expect((await post({ ...learnerBody, slots: [{ ...learnerBody.schedule.slots[0], startsAt: 'bad-date' }] })).status).toBe(400);
      expect((await post({ ...learnerBody, slots: [{ ...learnerBody.schedule.slots[0], role: 'admin' }] })).status).toBe(400);
    }
    expect(learnerCreate).not.toHaveBeenCalled(); expect(tutorCreate).not.toHaveBeenCalled();
  });
  it.each(['learner', 'tutor'])('%s requires a UUIDv4 operationId and rejects missing/null/non-v4 keys', async (role) => {
    h.identity.role = role;
    const body = role === 'learner' ? learnerBody : tutorBody;
    expect((await post({ ...body, operationId: OTHER_ID })).status).toBe(201);
    expect(role === 'learner' ? learnerCreate : tutorCreate).toHaveBeenCalledWith(USER_ID, expect.objectContaining({ operationId: OTHER_ID }));
    for (const invalid of [undefined, null, '', 'bad-id', 1, 'aaaaaaaa-aaaa-1aaa-8aaa-aaaaaaaaaaaa']) {
      expect((await post({ ...body, operationId: invalid })).status).toBe(400);
    }
    expect(role === 'learner' ? learnerCreate : tutorCreate).toHaveBeenCalledTimes(1);
  });

  it('requires creation receipts for direct requests and class invitations', async () => {
    const requestSpy = vi.spyOn(app.get(ClassesService), 'createRequest').mockResolvedValue({ id: OTHER_ID } as never);
    const offerSpy = vi.spyOn(app.get(ClassesService), 'createOffer').mockResolvedValue({ id: OTHER_ID } as never);
    try {
      const endpoints = [
        { role: 'learner', path: '/api/requests', body: { offeringId: OTHER_ID, scheduleSlotIds: [TUTOR_ID], format: 'online' }, spy: requestSpy },
        { role: 'tutor', path: '/api/commercial-offers', body: { sourceMessageId: OTHER_ID, offeringId: TUTOR_ID, format: 'online' }, spy: offerSpy },
      ];
      for (const item of endpoints) {
        h.identity.role = item.role;
        const send = (operationId: unknown) => request(app.getHttpServer()).post(item.path).set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS).send({ ...item.body, operationId });
        expect((await send(OTHER_ID)).status).toBe(201);
        expect(item.spy).toHaveBeenCalledWith(USER_ID, expect.objectContaining({ operationId: OTHER_ID }));
        expect((await send(undefined)).status).toBe(400);
        expect((await send(null)).status).toBe(400);
        expect((await send('bad-id')).status).toBe(400);
        expect(item.spy).toHaveBeenCalledTimes(1);
      }
    } finally { requestSpy.mockRestore(); offerSpy.mockRestore(); }
  });

});
