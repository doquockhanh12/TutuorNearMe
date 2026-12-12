import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClassesService } from '../src/classes/classes.service.js';
import { ClassesReadService } from '../src/classes/classes-read.service.js';
import { SavedTutorsService } from '../src/learners/saved-tutors.service.js';
import { createReadTestApp, OTHER_ID, TUTOR_ID, USER_ID , READ_CONTEXT_HEADERS} from './read-test-app.js';

describe('Learner/Tutor lifecycle HTTP contracts (boundary adapters; not production evidence)', () => {
  let h: Awaited<ReturnType<typeof createReadTestApp>>;
  const cancel = vi.fn().mockResolvedValue({ id: OTHER_ID, status: 'cancelled' });
  const application = vi.fn().mockResolvedValue({ id: TUTOR_ID, status: 'withdrawn' });
  const archive = vi.fn().mockResolvedValue({ id: OTHER_ID, status: 'archived' });
  const edit = vi.fn().mockResolvedValue({ id: OTHER_ID, title: 'Updated' });
  const saved = vi.fn().mockResolvedValue(undefined);
  const remove = vi.fn().mockResolvedValue(undefined);
  const apps = vi.fn().mockResolvedValue({ data: [], meta: { page: 1, limit: 20, hasMore: false } });
  beforeAll(async () => {
    h = await createReadTestApp();
    vi.spyOn(h.app.get(ClassesService), 'terminateRequest').mockImplementation(cancel);
    vi.spyOn(h.app.get(ClassesService), 'terminateApplication').mockImplementation(application);
    vi.spyOn(h.app.get(ClassesService), 'archiveOffering').mockImplementation(archive);
    vi.spyOn(h.app.get(ClassesService), 'editClassText').mockImplementation(edit);
    vi.spyOn(h.app.get(SavedTutorsService), 'save').mockImplementation(saved);
    vi.spyOn(h.app.get(SavedTutorsService), 'remove').mockImplementation(remove);
    vi.spyOn(h.app.get(ClassesReadService), 'applications').mockImplementation(apps);
  });
  afterAll(async () => { vi.restoreAllMocks(); await h.app.close(); });
  beforeEach(() => {
    vi.clearAllMocks(); Object.assign(h.identity, { role: 'learner', status: 'active', identity_verification_status: 'verified' });
  });
  const send = (method: 'post' | 'patch' | 'put' | 'delete', path: string, body = {}) => request(h.app.getHttpServer())[method](path).set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS).send(body);
  const transitions = [
    { role: 'learner', path: `/api/requests/${OTHER_ID}/cancel`, call: cancel, args: [USER_ID, 'learner', OTHER_ID] },
    { role: 'tutor', path: `/api/requests/${OTHER_ID}/reject`, call: cancel, args: [USER_ID, 'tutor', OTHER_ID] },
    { role: 'learner', path: `/api/classes/${OTHER_ID}/applications/${TUTOR_ID}/reject`, call: application, args: [USER_ID, 'learner', OTHER_ID, TUTOR_ID] },
    { role: 'tutor', path: `/api/classes/${OTHER_ID}/applications/${TUTOR_ID}/withdraw`, call: application, args: [USER_ID, 'tutor', OTHER_ID, TUTOR_ID] },
    { role: 'tutor', path: `/api/tutors/me/offerings/${OTHER_ID}/archive`, call: archive, args: [USER_ID, OTHER_ID] },
  ];
  it.each(transitions)('$path derives current actor and returns 200/no-store', async item => {
    h.identity.role = item.role;
    const response = await send('post', item.path);
    expect(response.status).toBe(200); expect(response.headers['cache-control']).toBe('private, no-store');
    expect(item.call).toHaveBeenCalledWith(...item.args);
  });
  it.each(transitions)('$path rejects unknown fields, protects relationship KYC, role and authentication', async item => {
    h.identity.role = item.role;
    expect((await send('post', item.path, { userId: OTHER_ID })).status).toBe(400);
    h.identity.identity_verification_status = 'pending';
    const archiveSetup=item.path.endsWith('/archive');
    expect((await send('post', item.path)).status).toBe(archiveSetup?200:403);
    if(archiveSetup)expect(item.call).toHaveBeenCalledWith(...item.args);
    vi.clearAllMocks();
    h.identity.identity_verification_status = 'verified'; h.identity.role = 'admin';
    expect((await send('post', item.path)).status).toBe(403);
    expect((await request(h.app.getHttpServer()).post(item.path).send({})).status).toBe(401);
    expect(item.call).not.toHaveBeenCalled();
  });
  it.each(transitions)('$path retains cookie CSRF boundary', async item => {
    h.identity.role = item.role;
    expect((await request(h.app.getHttpServer()).post(item.path).set('Cookie', 'tnm_access_dev=valid').set(READ_CONTEXT_HEADERS).set('Origin', 'http://localhost:5173').send({})).status).toBe(403);
    expect(item.call).not.toHaveBeenCalled();
  });
  it('text edit rejects immutable fee/slots, whitespace, unknown queries and invalid revisions', async () => {
    expect((await send('patch', `/api/classes/${OTHER_ID}`, { title: '   ' })).status).toBe(400);
    expect((await send('patch', `/api/classes/${OTHER_ID}`, { title: null })).status).toBe(400);
    for (const field of ['feePerSessionMinor', 'slots', 'format', 'addressId', 'moderation_status']) {
      expect((await send('patch', `/api/classes/${OTHER_ID}`, { title: 'Updated', [field]: 'forged' })).status).toBe(400);
    }
    expect((await send('patch', `/api/classes/${OTHER_ID}?userId=${TUTOR_ID}`, { title: 'Updated' })).status).toBe(400);
    expect((await send('patch', `/api/classes/${OTHER_ID}`, { title: 'Updated' }).set('X-Class-Revision', 'invalid')).status).toBe(400);
    expect(edit).not.toHaveBeenCalled();
    expect((await send('patch', `/api/classes/${OTHER_ID}`, { title: '  Updated  ' })).status).toBe(200);
    expect(edit).toHaveBeenCalledWith(USER_ID, OTHER_ID, expect.objectContaining({ title: 'Updated' }), undefined);
    expect((await send('patch', `/api/classes/${OTHER_ID}`, { title: 'Updated' }).set('X-Class-Revision', '42')).status).toBe(200);
    expect(edit).toHaveBeenLastCalledWith(USER_ID, OTHER_ID, expect.objectContaining({ title: 'Updated' }), '42');
  });
  it('saved tutor is learner-only, available before KYC, validates UUID, empty body and returns 204', async () => {
    h.identity.identity_verification_status = 'unverified';
    const path = `/api/users/me/saved-tutors/${TUTOR_ID}`;
    expect((await send('put', path)).status).toBe(204);
    expect((await send('delete', path)).status).toBe(204);
    expect(saved).toHaveBeenCalledWith(USER_ID, TUTOR_ID); expect(remove).toHaveBeenCalledWith(USER_ID, TUTOR_ID);
    expect((await send('put', path, { learnerId: OTHER_ID })).status).toBe(400);
    expect((await send('put', '/api/users/me/saved-tutors/notuuid')).status).toBe(400);
    h.identity.role = 'tutor'; expect((await send('put', path)).status).toBe(403);
  });
  it('applicant reads validate pagination and reject cross-account filters', async () => {
    const path = `/api/classes/${OTHER_ID}/applications`;
    expect((await request(h.app.getHttpServer()).get(path).set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS)).status).toBe(200);
    expect(apps).toHaveBeenCalledWith(expect.objectContaining({ userId: USER_ID }), expect.objectContaining({ limit: 20 }), OTHER_ID);
    for (const query of ['limit=51', `learnerId=${TUTOR_ID}`]) expect((await request(h.app.getHttpServer()).get(`${path}?${query}`).set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS)).status).toBe(400);
    h.identity.role = 'admin'; expect((await request(h.app.getHttpServer()).get(path).set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS)).status).toBe(403);
  });
  it.each([`/api/classes/${OTHER_ID}/applications`, '/api/tutors/me/applications'])(
    '%s rejects Administrator, SuperAdmin and expired sessions before reading applications',
    async path => {
      const get = () => request(h.app.getHttpServer()).get(path).set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS);
      for (const role of ['admin', 'super_admin'] as const) {
        h.identity.role = role;
        expect((await get()).status).toBe(403);
      }
      h.identity.role = 'tutor';
      h.db.sessions.findUnique.mockResolvedValueOnce({ user_id: OTHER_ID, not_after: new Date(0) });
      expect((await get()).status).toBe(401);
      expect(apps).not.toHaveBeenCalled();
    },
  );
  it('application creation requires UUIDv4 operationId before service', async () => {
    h.identity.role = 'tutor';
    const service = vi.spyOn(h.app.get(ClassesService), 'apply');
    try {
      expect((await send('post', `/api/classes/${OTHER_ID}/applications`, {})).status).toBe(400);
      expect(service).not.toHaveBeenCalled();
    } finally { service.mockRestore(); }
  });
});
