import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { TutorsService } from '../src/tutors/tutors.service.js';
import { LearnersService } from '../src/learners/learners.service.js';
import { createReadTestApp, USER_ID , READ_CONTEXT_HEADERS} from './read-test-app.js';

describe('phase 2 self-profile HTTP contracts', () => {
  let h: Awaited<ReturnType<typeof createReadTestApp>>;
  let tutor: TutorsService;
  let learner: LearnersService;
  let updateTutorProfile: MockInstance<TutorsService['updateOwnProfile']>;
  let updateLearnerProfile: MockInstance<LearnersService['updateOwnProfile']>;
  let updateAvailability: MockInstance<TutorsService['updateOwnAvailability']>;
  let createSubject: MockInstance<TutorsService['createOwnSubject']>;
  beforeEach(async () => {
    h = await createReadTestApp(); tutor = h.app.get(TutorsService); learner = h.app.get(LearnersService);
    vi.spyOn(tutor, 'getOwnProfile').mockResolvedValue({ user_id: USER_ID } as never);
    updateTutorProfile = vi.spyOn(tutor, 'updateOwnProfile').mockResolvedValue({ bio: 'Bio' } as never);
    vi.spyOn(tutor, 'getOwnAvailability');
    updateAvailability = vi.spyOn(tutor, 'updateOwnAvailability');
    createSubject = vi.spyOn(tutor, 'createOwnSubject').mockResolvedValue({ subjectId: USER_ID, subjectName: 'Math', createdAt: new Date() });
    updateLearnerProfile = vi.spyOn(learner, 'updateOwnProfile').mockResolvedValue({ id: USER_ID } as never);
  });
  afterEach(async () => { vi.restoreAllMocks(); await h.app.close(); });
  const patch = (path: string, body: Record<string, unknown>) => request(h.app.getHttpServer()).patch(path).set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS).send(body);
  it.each(['unverified', 'pending', 'rejected', 'verified'])('allows tutor setup in KYC state %s', async (identity) => {
    h.identity.role = 'tutor'; h.identity.identity_verification_status = identity;
    expect((await request(h.app.getHttpServer()).get('/api/tutors/me/profile').set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS)).status).toBe(200);
    expect((await patch('/api/tutors/me/profile', { bio: 'Bio' })).status).toBe(200);
    expect((await request(h.app.getHttpServer()).post('/api/tutors/me/subjects').set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS).send({ subjectId: USER_ID })).status).toBe(201);
    expect((await request(h.app.getHttpServer()).put('/api/tutors/me/availability').set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS).send({ expectedRevision: '0', from: '2035-01-01T00:00:00Z', to: '2035-01-02T00:00:00Z', slots: [] })).status).toBe(410);
    expect(updateTutorProfile).toHaveBeenCalledWith(USER_ID, expect.objectContaining({ bio: 'Bio' }));
  });
  it.each(['unverified', 'pending', 'rejected', 'verified'])('allows learner label update in KYC state %s', async (identity) => {
    h.identity.identity_verification_status = identity;
    expect((await patch('/api/learners/me/profile', { accountType: 'parent' })).status).toBe(200);
    expect(updateLearnerProfile).toHaveBeenCalledWith(USER_ID, expect.objectContaining({ accountType: 'parent' }));
  });
  it.each(['role', 'userId', 'identityVerificationStatus', 'moderationStatus', 'legalName', 'defaultAddressId', 'baseFeeMinor'])('rejects protected tutor property %s', async (key) => {
    h.identity.role = 'tutor';
    expect((await patch('/api/tutors/me/profile', { bio: 'Bio', [key]: 'injected' })).status).toBe(400);
    expect(updateTutorProfile).not.toHaveBeenCalled();
  });
  it.each([null, 'admin', 'guardian'])('rejects invalid learner accountType %j', async (accountType) => {
    expect((await patch('/api/learners/me/profile', { accountType })).status).toBe(400);
    expect(updateLearnerProfile).not.toHaveBeenCalled();
  });
  it('rejects absent or revoked authentication and wrong-role tutor access', async () => {
    expect((await request(h.app.getHttpServer()).patch('/api/tutors/me/profile').send({ bio: 'Bio' })).status).toBe(401);
    expect((await patch('/api/tutors/me/profile', { bio: 'Bio' })).status).toBe(403);
    h.identity.role = 'tutor'; h.db.sessions.findUnique.mockResolvedValue(null);
    expect((await patch('/api/tutors/me/profile', { bio: 'Bio' })).status).toBe(401);
    expect(updateTutorProfile).not.toHaveBeenCalled();
  });
  it('rejects nested availability owner injection and price authority in subject setup', async () => {
    h.identity.role = 'tutor';
    expect((await request(h.app.getHttpServer()).put('/api/tutors/me/availability').set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS).send({ expectedRevision: '0', from: '2035-01-01T00:00:00Z', to: '2035-01-02T00:00:00Z', slots: [{ startsAt: '2035-01-01T10:00:00Z', endsAt: '2035-01-01T10:45:00Z', tutorId: USER_ID }] })).status).toBe(400);
    expect((await request(h.app.getHttpServer()).post('/api/tutors/me/subjects').set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS).send({ subjectId: USER_ID, feeMinor: '1' })).status).toBe(400);
    expect(updateAvailability).not.toHaveBeenCalled(); expect(createSubject).not.toHaveBeenCalled();
  });
});
