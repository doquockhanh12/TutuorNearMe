import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { TutorsService } from '../src/tutors/tutors.service.js';
import { createReadTestApp, OTHER_ID, USER_ID , READ_CONTEXT_HEADERS} from './read-test-app.js';

describe('existing Tutor profile setup HTTP contract', () => {
  let h: Awaited<ReturnType<typeof createReadTestApp>>;
  let update: MockInstance<TutorsService['updateOwnProfile']>;
  beforeAll(async () => {
    h = await createReadTestApp();
    update = vi.spyOn(h.app.get(TutorsService), 'updateOwnProfile').mockResolvedValue({ formats: ['online'], educationLevelIds: [OTHER_ID], dateOfBirth: null, address: null, identityCorrection: null });
  });
  beforeEach(() => {
    vi.clearAllMocks(); Object.assign(h.identity, { role: 'tutor', status: 'active', identity_verification_status: 'unverified' });
  });
  afterAll(async () => { await h.app.close(); vi.restoreAllMocks(); });
  const patch = (body: object, token = 'valid') => request(h.app.getHttpServer()).patch('/api/tutors/me/profile').set('Authorization', `Bearer ${token}`).set(READ_CONTEXT_HEADERS).send(body);

  it('passes only validated setup fields and authoritative caller ID before KYC', async () => {
    const body = { formats: ['online'], educationLevelIds: [OTHER_ID], experienceMonths: 24 };
    await patch(body).expect(200);
    expect(update).toHaveBeenCalledExactlyOnceWith(USER_ID, expect.objectContaining(body));
  });
  it.each([
    { formats: ['online', 'online'] }, { formats: ['negotiated'] }, { formats: null },
    { educationLevelIds: [OTHER_ID, OTHER_ID.toUpperCase()] }, { educationLevelIds: null }, { educationLevelIds: ['invalid'] },
    { experienceMonths: -1 }, { experienceMonths: 0.5 }, { experienceMonths: '24' }, { experienceMonths: null },
    { role: 'admin' }, { userId: OTHER_ID }, { moderation_status: 'approved' }, { identity_verification_status: 'verified' }, { area: 'District' }, { feePerSessionMinor: '100' },
  ])('rejects invalid/protected fields before invoking service: %j', async body => {
    await patch(body).expect(400); expect(update).not.toHaveBeenCalled();
  });
  it('denies invalid sessions, cross-role callers and restricted accounts', async () => {
    await patch({ formats: ['online'] }, 'invalid').expect(401);
    h.identity.role = 'learner'; await patch({ formats: ['online'] }).expect(403);
    Object.assign(h.identity, { role: 'tutor', status: 'suspended' }); await patch({ formats: ['online'] }).expect(401);
    expect(update).not.toHaveBeenCalled();
  });
});
