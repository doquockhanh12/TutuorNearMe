import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClassesService } from '../src/classes/classes.service.js';
import { ClassesReadService } from '../src/classes/classes-read.service.js';
import { IdentityService } from '../src/identity/identity.service.js';
import { LearnersService } from '../src/learners/learners.service.js';
import { TutorDiscoveryService } from '../src/tutors/discovery/tutor-discovery.service.js';
import { TutorsService } from '../src/tutors/tutors.service.js';
import { WalletService } from '../src/wallet/wallet.service.js';
import { createReadTestApp, OTHER_ID, TUTOR_ID, USER_ID , READ_CONTEXT_HEADERS} from './read-test-app.js';

type IdentityState = 'unverified' | 'pending' | 'rejected' | 'verified';
type Role = 'learner' | 'tutor' | 'admin';
type CallSpy = { mock: { calls: unknown[][] } };
type HttpMethod = 'get' | 'post' | 'put' | 'patch' | 'delete';

const states: IdentityState[] = ['unverified', 'pending', 'rejected', 'verified'];
const blockedStates: IdentityState[] = ['unverified', 'pending', 'rejected'];
const classBody = {
  operationId: randomUUID(),
  disciplineId: OTHER_ID,
  title: 'Class',
  learningGoal: 'Learn',
  feePerSessionMinor: '220000',
  sessionMinutes: 45,
  format: 'online',
  schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday: 2, startsAt: '10:00' }] },
};
const offeringBody = {
  operationId: randomUUID(),
  disciplineId: OTHER_ID,
  title: 'Offering',
  feePerSessionMinor: '220000',
  sessionMinutes: 45,
  formats: ['online'],
};
const requestBody = { operationId: randomUUID(), offeringId: OTHER_ID, scheduleSlotIds: [TUTOR_ID], format: 'online' };
const offerBody = { operationId: randomUUID(), sourceMessageId: OTHER_ID, offeringId: TUTOR_ID, format: 'online' };

describe('core phase identity HTTP gates', () => {
  let h: Awaited<ReturnType<typeof createReadTestApp>>;
  let app: Awaited<ReturnType<typeof createReadTestApp>>['app'];
  let identity: { role: string; status: string; identity_verification_status: string };
  const spies: Record<string, CallSpy> = {};

  const call = (method: HttpMethod, path: string, body?: object) => {
    const req = request(app.getHttpServer())[method](path).set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS);
    return body === undefined ? req : req.send(body);
  };
  const route = (name: string, method: HttpMethod, path: string, role: Role, body?: object, status = 201) =>
    ({ name, method, path, role, body, status });

  beforeAll(async () => {
    h = await createReadTestApp({ chatV2: true });
    app = h.app;
    identity = h.identity as typeof identity;

    const classes = app.get(ClassesService);
    spies.createOffering = vi.spyOn(classes, 'createOffering').mockResolvedValue({ id: OTHER_ID } as never);
    spies.createClass = vi.spyOn(classes, 'createClass').mockResolvedValue({ id: OTHER_ID } as never);
    spies.apply = vi.spyOn(classes, 'apply').mockResolvedValue({ id: OTHER_ID } as never);
    spies.acceptApplication = vi.spyOn(classes, 'acceptApplication').mockResolvedValue({ id: OTHER_ID } as never);
    spies.createRequest = vi.spyOn(classes, 'createRequest').mockResolvedValue({ id: OTHER_ID } as never);
    spies.acceptRequest = vi.spyOn(classes, 'acceptRequest').mockResolvedValue({ id: OTHER_ID } as never);
    spies.createOffer = vi.spyOn(classes, 'createOffer').mockResolvedValue({ id: OTHER_ID } as never);
    spies.acceptOffer = vi.spyOn(classes, 'acceptOffer').mockResolvedValue({ id: OTHER_ID } as never);

    const discovery = app.get(TutorDiscoveryService);
    spies.tutorList = vi.spyOn(discovery, 'list').mockResolvedValue({ data: [], meta: { page: 1, limit: 20, hasMore: false } } as never);
    spies.tutorDetail = vi.spyOn(discovery, 'detail').mockResolvedValue({ id: TUTOR_ID, display_name: 'Tutor' } as never);
    spies.tutorAvailability = vi.spyOn(discovery, 'availability').mockResolvedValue({ slots: [] } as never);

    const classReads = app.get(ClassesReadService);
    spies.classList = vi.spyOn(classReads, 'list').mockResolvedValue({ data: [], meta: { page: 1, limit: 20, hasMore: false } } as never);

    const tutors = app.get(TutorsService);
    spies.tutorProfile = vi.spyOn(tutors, 'getOwnProfile').mockResolvedValue({ id: USER_ID, display_name: 'Tutor' } as never);
    spies.updateTutorProfile = vi.spyOn(tutors, 'updateOwnProfile').mockResolvedValue({ id: USER_ID } as never);
    spies.ownAvailability = vi.spyOn(tutors, 'getOwnAvailability').mockResolvedValue({ slots: [] } as never);
    spies.updateAvailability = vi.spyOn(tutors, 'updateOwnAvailability').mockResolvedValue({ slots: [] } as never);
    spies.createSubject = vi.spyOn(tutors, 'createOwnSubject').mockResolvedValue({ subjectId: OTHER_ID } as never);

    const learners = app.get(LearnersService);
    spies.learnerProfile = vi.spyOn(learners, 'getOwnProfile').mockResolvedValue({ id: USER_ID, display_name: 'Learner' } as never);

    const wallet = app.get(WalletService);
    spies.wallet = vi.spyOn(wallet, 'getOwnWallet').mockResolvedValue({ data: [] } as never);

    const identityService = app.get(IdentityService);
    spies.identityStatus = vi.spyOn(identityService, 'getVerificationStatus').mockImplementation(async () => ({
      status: identity.identity_verification_status, verifiedAt: null, verificationStatus: 'not_started', session: null,
    }));
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await app?.close();
  });

  beforeEach(() => {
    identity.role = 'learner';
    identity.status = 'active';
    identity.identity_verification_status = 'verified';
    vi.clearAllMocks();
  });

  const mutations = () => [
    route('createOffering', 'post', '/api/tutors/me/offerings', 'tutor', offeringBody, 201),
    route('createClass', 'post', '/api/classes', 'learner', classBody, 201),
    route('apply', 'post', '/api/classes/' + OTHER_ID + '/applications', 'tutor', { operationId: randomUUID(), coverNote: 'Interested' }, 201),
    route('acceptApplication', 'post', '/api/classes/' + OTHER_ID + '/applications/' + TUTOR_ID + '/accept', 'learner', { operationId: randomUUID(), paymentConsent: true }, 200),
    route('createRequest', 'post', '/api/requests', 'learner', requestBody, 201),
    route('acceptRequest', 'post', '/api/requests/' + OTHER_ID + '/accept', 'tutor', { operationId: randomUUID() }, 200),
    route('createOffer', 'post', '/api/commercial-offers', 'tutor', offerBody, 201),
    route('acceptOffer', 'post', '/api/commercial-offers/' + OTHER_ID + '/accept', 'learner', { operationId: randomUUID(), paymentConsent: true }, 200),
  ];

  it.each(mutations())('$name denies every nonverified account before service and allows verified owner', async (item) => {
    for (const state of blockedStates) {
      identity.role = item.role;
      identity.identity_verification_status = state;
      const denied = await call(item.method, item.path, item.body);
      expect(denied.status).toBe(403);
      expect(denied.body).toMatchObject({ code: 'IDENTITY_VERIFICATION_REQUIRED' });
      expect(spies[item.name]).not.toHaveBeenCalled();
    }

    identity.role = item.role;
    identity.identity_verification_status = 'verified';
    const allowed = await call(item.method, item.path, item.body);
    expect(allowed.status).toBe(item.status);
    expect(spies[item.name]).toHaveBeenCalledTimes(1);
    expect(spies[item.name].mock.calls[0][0]).toBe(USER_ID);
  });

  it.each(mutations())('$name keeps role checks for learner, tutor, and admin', async (item) => {
    identity.identity_verification_status = 'verified';
    for (const role of (['learner', 'tutor', 'admin'] as Role[]).filter((value) => value !== item.role)) {
      identity.role = role;
      expect((await call(item.method, item.path, item.body)).status).toBe(403);
      expect(spies[item.name]).not.toHaveBeenCalled();
    }
  });

  it.each([
    ['GET tutor detail', '/api/tutors/' + TUTOR_ID, 'get', 'tutorDetail'],
    ['GET tutor availability', '/api/tutors/' + TUTOR_ID + '/availability?from=2030-10-15T00:00:00Z&to=2030-10-16T00:00:00Z', 'get', 'tutorAvailability'],
  ] as const)('%s requires verified identity and serves only the discovery service after the gate', async (_name, path, method, spyName) => {
    identity.role = 'learner';
    for (const state of blockedStates) {
      identity.identity_verification_status = state;
      expect((await call(method, path)).status).toBe(403);
      expect(spies[spyName]).not.toHaveBeenCalled();
    }
    identity.identity_verification_status = 'verified';
    expect((await call(method, path)).status).toBe(200);
    expect(spies[spyName]).toHaveBeenCalledTimes(1);
  });

  it('requires authentication and a live session before KYC-gated mutations', async () => {
    const missing = await request(app.getHttpServer()).post('/api/classes').send(classBody);
    const invalid = await request(app.getHttpServer()).post('/api/classes').set('Authorization', 'Bearer invalid').set(READ_CONTEXT_HEADERS).send(classBody);
    expect(missing.status).toBe(401);
    expect(invalid.status).toBe(401);
    expect(spies.createClass).not.toHaveBeenCalled();

    h.db.sessions.findUnique.mockResolvedValueOnce(null as never);
    const revoked = await call('post', '/api/classes', classBody);
    expect(revoked.status).toBe(401);
    expect(spies.createClass).not.toHaveBeenCalled();
  });

  it('keeps listing, own setup, wallet, and identity status available in every account identity state', async () => {
    const tutorAvailability = '/api/tutors/me/availability?from=2030-10-15T00:00:00Z&to=2030-10-16T00:00:00Z';
    const saveAvailability = {
      expectedRevision: '0',
      from: '2030-10-15T00:00:00Z',
      to: '2030-10-16T00:00:00Z',
      slots: [{ startsAt: '2030-10-15T10:00:00Z', endsAt: '2030-10-15T10:45:00Z' }],
    };
    const requests: Array<{ role: Role; method: HttpMethod; path: string; body?: object; spy: string }> = [
      { role: 'learner', method: 'get', path: '/api/tutors', spy: 'tutorList' },
      { role: 'learner', method: 'get', path: '/api/learners/me/profile', spy: 'learnerProfile' },
      { role: 'learner', method: 'get', path: '/api/classes', spy: 'classList' },
      { role: 'learner', method: 'get', path: '/api/wallet/me', spy: 'wallet' },
      { role: 'tutor', method: 'get', path: '/api/classes', spy: 'classList' },
      { role: 'tutor', method: 'get', path: '/api/tutors/me/profile', spy: 'tutorProfile' },
      { role: 'tutor', method: 'post', path: '/api/tutors/me/subjects', body: { subjectId: OTHER_ID }, spy: 'createSubject' },
      { role: 'tutor', method: 'get', path: tutorAvailability, spy: 'ownAvailability' },
      { role: 'tutor', method: 'put', path: '/api/tutors/me/availability', body: saveAvailability, spy: 'updateAvailability' },
      { role: 'tutor', method: 'get', path: '/api/wallet/me', spy: 'wallet' },
      { role: 'tutor', method: 'get', path: '/api/identity/verification/status', spy: 'identityStatus' },
    ];

    for (const state of states) {
      identity.identity_verification_status = state;
      for (const item of requests) {
        identity.role = item.role;
        const response = await call(item.method, item.path, item.body);
        expect(response.status, item.method.toUpperCase() + ' ' + item.path + ' (' + state + ')').toBe(
          item.method === 'post' ? 201 : 200,
        );
        expect(spies[item.spy]).toHaveBeenCalled();
      }
      expect((await call('get', '/api/identity/verification/status')).status).toBe(200);
    }
    expect(spies.identityStatus).toHaveBeenCalledTimes(states.length * 2);
  });

  it('allows a tutor to update an ordinary profile field before verification', async () => {
    identity.role = 'tutor';
    identity.identity_verification_status = 'unverified';
    expect((await call('patch', '/api/tutors/me/profile', { displayName: 'Tutor Name' })).status).toBe(200);
    expect(spies.updateTutorProfile).toHaveBeenCalledExactlyOnceWith(USER_ID, expect.objectContaining({ displayName: 'Tutor Name' }));
  });

  it('rejects protected tutor profile fields at the HTTP boundary', async () => {
    identity.role = 'tutor';
    identity.identity_verification_status = 'unverified';
    for (const body of [
      { feePerSessionMinor: '1' },
      { legalName: 'Changed' },
      { identityVerificationStatus: 'verified' },
      { moderationStatus: 'approved' },
    ]) {
      expect((await call('patch', '/api/tutors/me/profile', body)).status).toBe(400);
    }
    expect(spies.updateTutorProfile).not.toHaveBeenCalled();
  });

  it('validates discovery paging, filter UUIDs, and detail IDs before business queries', async () => {
    identity.role = 'learner';
    identity.identity_verification_status = 'verified';
    for (const path of ['/api/tutors?limit=51', '/api/tutors?subjectId=bad', '/api/tutors?page=0']) {
      expect((await call('get', path)).status).toBe(400);
    }
    expect((await call('get', '/api/tutors/not-a-uuid')).status).toBe(400);
    expect(spies.tutorList).not.toHaveBeenCalled();
    expect(spies.tutorDetail).not.toHaveBeenCalled();
  });
});
