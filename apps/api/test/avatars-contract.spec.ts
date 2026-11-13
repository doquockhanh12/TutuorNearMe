import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { AvatarsService } from '../src/users/avatars.service.js';
import { CsrfService } from '../src/auth/csrf.service.js';
import { createReadTestApp, USER_ID, OTHER_ID, TUTOR_ID , READ_CONTEXT_HEADERS} from './read-test-app.js';

describe('Avatar HTTP contract with service adapter mocked', () => {
  let h: Awaited<ReturnType<typeof createReadTestApp>>;
  let service: AvatarsService;
  let read: MockInstance<AvatarsService['read']>;
  let intent: MockInstance<AvatarsService['intent']>;
  let confirm: MockInstance<AvatarsService['confirm']>;
  let remove: MockInstance<AvatarsService['remove']>;
  const id = '44444444-4444-4444-8444-444444444444';
  const op = '55555555-5555-4555-8555-555555555555';
  beforeAll(async () => {
    h = await createReadTestApp(); service = h.app.get(AvatarsService);
    read = vi.spyOn(service,'read').mockResolvedValue({ userId: OTHER_ID, avatar: null });
    intent = vi.spyOn(service,'intent').mockResolvedValue({ id, status: 'pending_upload', upload: { url: 'https://example.test/upload', token: 'opaque', expiresAt: '2026-11-01T00:00:00Z' } });
    confirm = vi.spyOn(service,'confirm').mockResolvedValue({ id, status: 'active', mimeType: 'image/png', sizeBytes: 128, createdAt: '2026-11-01T00:00:00Z' });
    remove = vi.spyOn(service,'remove').mockResolvedValue({ id, status: 'deletion_requested' });
  });
  beforeEach(() => { vi.clearAllMocks(); Object.assign(h.identity,{role:'learner',status:'active',identity_verification_status:'unverified'}); });
  afterAll(async () => { await h.app.close(); vi.restoreAllMocks(); });
  const auth = (r: request.Test) => {
    const csrf = h.app.get(CsrfService).issue({kind:'authenticated',sessionId:TUTOR_ID});
    return r.set('Cookie',`tnm_access_dev=valid; tnm_csrf_dev=${csrf.nonce}`).set(READ_CONTEXT_HEADERS).set('Origin','http://localhost:5173').set('X-CSRF-Token',csrf.token);
  };
  const body = (extra = {}) => ({operationId:op,fileName:'avatar.png',mimeType:'image/png',sizeBytes:128,...extra});
  it('rejects anonymous read and write', async () => {
    await request(h.app.getHttpServer()).get(`/api/users/${OTHER_ID}/avatar`).expect(401);
    await request(h.app.getHttpServer()).post('/api/users/me/avatar/upload-intents').send(body()).expect(401);
  });
  it.each(['learner','tutor','admin'])('%s may view another avatar after authentication', async role => {
    h.identity.role = role;
    await auth(request(h.app.getHttpServer()).get(`/api/users/${OTHER_ID}/avatar`)).expect(200);
    expect(read).toHaveBeenCalledWith(USER_ID,OTHER_ID);
  });
  it('keeps Super Admin isolated from avatar access', async () => {
    h.identity.role = 'super_admin';
    await auth(request(h.app.getHttpServer()).get(`/api/users/${OTHER_ID}/avatar`)).expect(403);
    expect(read).not.toHaveBeenCalled();
  });
  it.each(['learner','tutor'])('%s may create own upload intent without KYC bypass', async role => {
    h.identity.role = role;
    await auth(request(h.app.getHttpServer()).post('/api/users/me/avatar/upload-intents').send(body())).expect(201);
    expect(intent).toHaveBeenCalledWith(USER_ID,expect.objectContaining(body()));
  });
  it.each(['admin','super_admin'])('%s cannot mutate avatars', async role => {
    h.identity.role = role;
    await auth(request(h.app.getHttpServer()).post('/api/users/me/avatar/upload-intents').send(body())).expect(403);
    await auth(request(h.app.getHttpServer()).delete('/api/users/me/avatar').send({operationId:op})).expect(403);
    expect(intent).not.toHaveBeenCalled(); expect(remove).not.toHaveBeenCalled();
  });
  it.each(['application/pdf','image/webp','image/gif','image/svg+xml','image/heic'])('rejects %s upload metadata', async mimeType => {
    await auth(request(h.app.getHttpServer()).post('/api/users/me/avatar/upload-intents').send(body({mimeType}))).expect(400);
    expect(intent).not.toHaveBeenCalled();
  });
  it.each([{sizeBytes:0},{sizeBytes:10485761},{operationId:'bad'},{ownerId:OTHER_ID},{status:'active'}])('rejects invalid or client-owned fields %j', async extra => {
    await auth(request(h.app.getHttpServer()).post('/api/users/me/avatar/upload-intents').send(body(extra))).expect(400);
    expect(intent).not.toHaveBeenCalled();
  });
  it('requires valid CSRF on cookie mutations', async () => {
    await request(h.app.getHttpServer()).delete('/api/users/me/avatar').set('Cookie','tnm_access_dev=valid').set(READ_CONTEXT_HEADERS).set('Origin','http://localhost:5173').send({operationId:op}).expect(403);
    expect(remove).not.toHaveBeenCalled();
  });
  it('forwards only the authenticated owner for confirmation and deletion', async () => {
    await auth(request(h.app.getHttpServer()).post(`/api/users/me/avatar/${id}/confirm`).send({operationId:op})).expect(200);
    expect(confirm).toHaveBeenCalledWith(USER_ID,id,op);
    await auth(request(h.app.getHttpServer()).delete('/api/users/me/avatar').send({operationId:op})).expect(200);
    expect(remove).toHaveBeenCalledWith(USER_ID,op);
  });
});
