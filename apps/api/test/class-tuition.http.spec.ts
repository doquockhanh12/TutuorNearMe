import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClassesService } from '../src/classes/classes.service.js';
import { TutorsService } from '../src/tutors/tutors.service.js';
import { createReadTestApp, OTHER_ID, TUTOR_ID, USER_ID , READ_CONTEXT_HEADERS} from './read-test-app.js';

describe('creator-owned tuition HTTP boundary', () => {
  let h: Awaited<ReturnType<typeof createReadTestApp>>;
  let app: INestApplication;
  const createClass = vi.fn().mockResolvedValue({ id: OTHER_ID, feePerSessionMinor: '220000' });
  const apply = vi.fn().mockResolvedValue({ id: OTHER_ID });
  const offering = vi.fn().mockResolvedValue({ id: OTHER_ID });
  const createRequest = vi.fn().mockResolvedValue({ id: OTHER_ID });
  const createOffer = vi.fn().mockResolvedValue({ id: OTHER_ID });
  const acceptRequest = vi.fn().mockResolvedValue({ id: OTHER_ID, status: 'accepted', feePerSessionMinor: '220000' });
  const acceptApplication = vi.fn().mockResolvedValue({ id: OTHER_ID, status: 'accepted', feePerSessionMinor: '220000' });
  const acceptOffer = vi.fn().mockResolvedValue({ id: OTHER_ID, status: 'accepted', feePerSessionMinor: '220000' });
  const subject = vi.fn().mockResolvedValue({ subjectId: OTHER_ID });
  const post = (path: string, body: object) => request(app.getHttpServer()).post(path).set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS).send(
    (['/api/classes', '/api/tutors/me/offerings', '/api/requests', '/api/commercial-offers'].includes(path) || /^\/api\/classes\/[^/]+\/applications$/.test(path))
      ? { operationId: randomUUID(), ...body } : body,
  );
  const classBody = { disciplineId: OTHER_ID, title: 'Class', learningGoal: 'Learn', sessionMinutes: 45,
    feePerSessionMinor: '220000', format: 'online', schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday: 2, startsAt: '10:00' }] } };
  beforeAll(async () => {
    h = await createReadTestApp({ chatV2: true }); app = h.app;
    const service = app.get(ClassesService);
    vi.spyOn(service, 'createClass').mockImplementation(createClass);
    vi.spyOn(service, 'apply').mockImplementation(apply);
    vi.spyOn(service, 'createOffering').mockImplementation(offering);
    vi.spyOn(service, 'createRequest').mockImplementation(createRequest);
    vi.spyOn(service, 'createOffer').mockImplementation(createOffer);
    vi.spyOn(service, 'acceptRequest').mockImplementation(acceptRequest);
    vi.spyOn(service, 'acceptApplication').mockImplementation(acceptApplication);
    vi.spyOn(service, 'acceptOffer').mockImplementation(acceptOffer);
    vi.spyOn(app.get(TutorsService), 'createOwnSubject').mockImplementation(subject);
  });
  afterAll(async () => app?.close());
  beforeEach(() => { h.identity.role = 'learner'; vi.clearAllMocks(); });

  it('requires authentication', async () => {
    expect((await request(app.getHttpServer()).post('/api/classes').send(classBody)).status).toBe(401);
    expect(createClass).not.toHaveBeenCalled();
  });
  it('creator comes from principal, not from request body', async () => {
    const response = await post('/api/classes', classBody);
    expect(response.status).toBe(201);
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(createClass).toHaveBeenCalledWith(USER_ID, expect.objectContaining({ feePerSessionMinor: '220000' }));
    expect((await post('/api/classes', { ...classBody, learnerId: TUTOR_ID })).status).toBe(400);
  });
  it('Learner cannot create a Tutor offering', async () => {
    expect((await post('/api/tutors/me/offerings', { disciplineId: OTHER_ID, title: 'Class', sessionMinutes: 45, formats: ['online'], feePerSessionMinor: '220000' })).status).toBe(403);
    expect(offering).not.toHaveBeenCalled();
  });
  it('Tutor cannot create a Learner class', async () => {
    h.identity.role = 'tutor';
    expect((await post('/api/classes', classBody)).status).toBe(403);
    expect(createClass).not.toHaveBeenCalled();
  });
  it('Tutor creates a class with its own required tuition', async () => {
    h.identity.role = 'tutor';
    const body = { disciplineId: OTHER_ID, title: 'Class', sessionMinutes: 45, formats: ['online'], feePerSessionMinor: '220000' };
    expect((await post('/api/tutors/me/offerings', body)).status).toBe(201);
    expect(offering).toHaveBeenCalledWith(USER_ID, expect.objectContaining(body));
    expect((await post('/api/tutors/me/offerings', { ...body, feePerSessionMinor: undefined })).status).toBe(400);
  });
  it('subject registration needs no tuition and rejects a subject price', async () => {
    h.identity.role = 'tutor';
    expect((await post('/api/tutors/me/subjects', { subjectId: OTHER_ID })).status).toBe(201);
    expect(subject).toHaveBeenCalledWith(USER_ID, expect.objectContaining({ subjectId: OTHER_ID }));
    expect((await post('/api/tutors/me/subjects', { subjectId: OTHER_ID, feePerSessionMinor: '220000' })).status).toBe(400);
    expect((await request(app.getHttpServer()).patch(`/api/tutors/me/subjects/${OTHER_ID}`).set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS).send({ feePerSessionMinor: '220000' })).status).toBe(400);
  });
  it('application cannot supply an independent fee or currency', async () => {
    h.identity.role = 'tutor';
    expect((await post(`/api/classes/${OTHER_ID}/applications`, { coverNote: 'Ready' })).status).toBe(201);
    expect((await post(`/api/classes/${OTHER_ID}/applications`, { feePerSessionMinor: '1' })).status).toBe(400);
    expect((await post(`/api/classes/${OTHER_ID}/applications`, { proposedFeeMinor: '1' })).status).toBe(400);
    expect((await post(`/api/classes/${OTHER_ID}/applications`, { currency: 'USD' })).status).toBe(400);
    expect(apply).toHaveBeenCalledTimes(1);
  });
  it('commercial invitation has no independent fee field', async () => {
    h.identity.role = 'tutor';
    const body = { sourceMessageId: OTHER_ID, offeringId: TUTOR_ID, format: 'online' };
    expect((await post('/api/commercial-offers', body)).status).toBe(201);
    expect((await post('/api/commercial-offers', { ...body, feePerSessionMinor: '1' })).status).toBe(400);
    expect(createOffer).toHaveBeenCalledTimes(1);
  });
  it('direct request has no independent fee field', async () => {
    const body = { offeringId: OTHER_ID, scheduleSlotIds: [TUTOR_ID], format: 'online' };
    expect((await post('/api/requests', body)).status).toBe(201);
    expect((await post('/api/requests', { ...body, feePerSessionMinor: '1' })).status).toBe(400);
    expect(createRequest).toHaveBeenCalledTimes(1);
  });
  it.each(['0', '1.5', '-1', 220000])('rejects invalid creator tuition %s', async (fee) => {
    expect((await post('/api/classes', { ...classBody, feePerSessionMinor: fee })).status).toBe(400);
    expect(createClass).not.toHaveBeenCalled();
  });
  it('rejects invalid application ID before service', async () => {
    h.identity.role = 'tutor';
    expect((await post('/api/classes/not-an-id/applications', {})).status).toBe(400);
    expect(apply).not.toHaveBeenCalled();
  });
  it('direct accept requires the Tutor role and a stable operation ID', async () => {
    expect((await post(`/api/requests/${OTHER_ID}/accept`, {})).status).toBe(403);
    h.identity.role = 'tutor';
    expect((await post(`/api/requests/${OTHER_ID}/accept`, { feePerSessionMinor: '1' })).status).toBe(400);
    expect((await post(`/api/requests/${OTHER_ID}/accept`, { operationId: OTHER_ID })).status).toBe(200);
    expect(acceptRequest).toHaveBeenCalledWith(USER_ID, OTHER_ID, OTHER_ID);
  });
  it('application accept derives the Learner identity and disallows repricing', async () => {
    const route = `/api/classes/${OTHER_ID}/applications/${TUTOR_ID}/accept`;
    const consent = { operationId: randomUUID(), paymentConsent: true };
    expect((await post(route, { ...consent, proposedFeeMinor: '1' })).status).toBe(400);
    expect((await post(route, {})).status).toBe(400);
    expect((await post(route, consent)).status).toBe(200);
    expect(acceptApplication).toHaveBeenCalledWith(USER_ID, OTHER_ID, TUTOR_ID, consent);
    h.identity.role = 'tutor';
    expect((await post(route, {})).status).toBe(403);
  });
  it('commercial accept requires the Learner role and cannot replace tuition', async () => {
    const route = `/api/commercial-offers/${OTHER_ID}/accept`;
    const consent = { operationId: randomUUID(), paymentConsent: true };
    expect((await post(route, { ...consent, feePerSessionMinor: '1' })).status).toBe(400);
    expect((await post(route, {})).status).toBe(400);
    expect((await post(route, consent)).status).toBe(200);
    expect(acceptOffer).toHaveBeenCalledWith(USER_ID, OTHER_ID, consent);
    h.identity.role = 'tutor';
    expect((await post(route, {})).status).toBe(403);
  });
});
