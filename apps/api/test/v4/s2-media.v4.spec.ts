import { NotFoundException } from '@nestjs/common';
import { Readable } from 'node:stream';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { CsrfService } from '../../src/auth/csrf.service.js';
import { CredentialReviewService } from '../../src/tutors/credential-review.service.js';
import { TutorDocumentsService } from '../../src/tutors/tutor-documents.service.js';
import { TutorVideosService } from '../../src/tutors/tutor-videos.service.js';
import { AvatarsService } from '../../src/users/avatars.service.js';
import { createReadTestApp, OTHER_ID, READ_CONTEXT_HEADERS, TUTOR_ID, USER_ID } from '../read-test-app.js';

const asset = '77777777-7777-4777-8777-777777777777';
const operationId = '88888888-8888-4888-8888-888888888888';
const fixtureOrigin = 'http://localhost:5173';
const at = '2026-12-08T00:00:00.000Z';
const ownDocuments = '/api/tutors/me/documents';
const ownVideos = '/api/tutors/me/videos';
const ownAvatar = '/api/users/me/avatar';
const tutorPath = '/api/tutors/' + OTHER_ID;
const otherAvatar = '/api/users/' + OTHER_ID + '/avatar';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aDYsAAAAASUVORK5CYII=', 'base64');
const preview = { buffer: png, mimeType: 'image/png' };
const pageQuery = { page: 2, limit: 5, order: 'asc' as const };
const row = { id: asset, mimeType: 'image/png', sizeBytes: png.length };
const listing = { data: [row], meta: { page: 2, limit: 5, hasMore: false } };
const avatarRow = { ...row, status: 'active', createdAt: at };
const uploadGrant = { url: 'https://media-fixture.supabase.co/storage/v1/object/upload/sign/private/synthetic?token=fixture',
  token: 'fixture', expiresAt: at };

type Actor = 'tutor' | 'learner';
type ReadCase = {
  id: string;
  path: string;
  actor: Actor;
  stub: () => MockInstance;
  args: () => unknown[];
  body?: unknown;
  kind?: 'range' | 'image';
  paged?: boolean;
  scoped?: boolean;
};
type MutationCase = {
  id: string;
  path: string;
  actor: Actor;
  method?: 'delete';
  stub: () => MockInstance;
  args: () => unknown[];
  payload?: Record<string, string | number | boolean>;
  status?: number;
};

describe('S2 MEDIA route contracts on the real Nest auth, CSRF and DTO boundary', () => {
  let h: Awaited<ReturnType<typeof createReadTestApp>>;
  let documents: TutorDocumentsService;
  let credentials: CredentialReviewService;
  let videos: TutorVideosService;
  let avatars: AvatarsService;
  const freshRange = () => ({ stream: Readable.from([Buffer.from('part')]), mimeType: 'video/mp4',
    status: 206, contentLength: 4, contentRange: 'bytes 2-5/20', etag: '"fixture-video"' });

  beforeEach(async () => {
    h = await createReadTestApp();
    documents = h.app.get(TutorDocumentsService);
    credentials = h.app.get(CredentialReviewService);
    videos = h.app.get(TutorVideosService);
    avatars = h.app.get(AvatarsService);
    // The HTTP tests exercise real guards and controllers with synthetic service responses.
    // Any missed adapter call fails closed before it can contact a provider.
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('MEDIA HTTP fixtures forbid outbound provider calls'); }));
  });
  afterEach(async () => {
    try { await h?.app.close(); }
    finally { vi.restoreAllMocks(); vi.unstubAllGlobals(); }
  });

  const http = () => request(h.app.getHttpServer());
  function auth(call: request.Test, actor: Actor | 'super_admin', csrf = true) {
    Object.assign(h.identity, { role: actor, status: 'active', identity_verification_status: 'verified' });
    const csrfService = h.app.get(CsrfService);
    const claim = csrfService.issue({ kind: 'authenticated', sessionId: TUTOR_ID });
    call.set(READ_CONTEXT_HEADERS).set('Origin', fixtureOrigin);
    if (!csrf) return call.set('Cookie', 'tnm_access_dev=valid');
    return call.set('Cookie', `tnm_access_dev=valid; ${csrfService.cookieName}=${claim.nonce}`)
      .set('X-CSRF-Token', claim.token);
  }

  const mediaReads: ReadCase[] = [
    { id: '122', path: tutorPath + '/documents', actor: 'learner', paged: true, scoped: true, body: listing,
      stub: () => vi.spyOn(credentials, 'listPublished').mockResolvedValue(listing), args: () => [USER_ID, OTHER_ID, pageQuery] },
    { id: '123', path: tutorPath + '/documents/' + asset + '/content', actor: 'learner', kind: 'image', scoped: true,
      stub: () => vi.spyOn(credentials, 'readPublished').mockResolvedValue(preview), args: () => [USER_ID, OTHER_ID, asset, expect.any(AbortSignal)] },
    { id: '126', path: tutorPath + '/videos', actor: 'learner', paged: true, scoped: true, body: listing,
      stub: () => vi.spyOn(videos, 'published').mockResolvedValue(listing), args: () => [USER_ID, OTHER_ID, pageQuery] },
    { id: '127', path: tutorPath + '/videos/' + asset + '/access', actor: 'learner', kind: 'range', scoped: true,
      stub: () => vi.spyOn(videos, 'access').mockImplementation(async () => freshRange()), args: () => [USER_ID, asset, OTHER_ID, 'bytes=2-5', expect.any(AbortSignal)] },
    { id: '130', path: ownDocuments, actor: 'tutor', paged: true, body: listing,
      stub: () => vi.spyOn(documents, 'list').mockResolvedValue(listing), args: () => [USER_ID, pageQuery] },
    { id: '131', path: ownDocuments + '/' + asset + '/access', actor: 'tutor', scoped: true,
      body: { id: asset, url: ownDocuments + '/' + asset + '/content', expiresIn: 0 },
      stub: () => vi.spyOn(documents, 'access').mockResolvedValue({ id: asset, url: ownDocuments + '/' + asset + '/content', expiresIn: 0 }),
      args: () => [USER_ID, asset] },
    { id: '132', path: ownDocuments + '/' + asset + '/content', actor: 'tutor', kind: 'image', scoped: true,
      stub: () => vi.spyOn(documents, 'content').mockResolvedValue(preview), args: () => [USER_ID, asset, expect.any(AbortSignal)] },
    { id: '137', path: ownVideos, actor: 'tutor', paged: true, body: listing,
      stub: () => vi.spyOn(videos, 'list').mockResolvedValue(listing), args: () => [USER_ID, pageQuery] },
    { id: '138', path: ownVideos + '/' + asset + '/access', actor: 'tutor', kind: 'range', scoped: true,
      stub: () => vi.spyOn(videos, 'access').mockImplementation(async () => freshRange()), args: () => [USER_ID, asset, undefined, 'bytes=2-5', expect.any(AbortSignal)] },
    { id: '139', path: otherAvatar, actor: 'learner', scoped: true, body: { userId: OTHER_ID, avatar: avatarRow },
      stub: () => vi.spyOn(avatars, 'read').mockResolvedValue({ userId: OTHER_ID, avatar: avatarRow }), args: () => [USER_ID, OTHER_ID] },
    { id: '140', path: otherAvatar + '/content', actor: 'learner', kind: 'image', scoped: true,
      stub: () => vi.spyOn(avatars, 'content').mockResolvedValue(preview), args: () => [USER_ID, OTHER_ID, expect.any(AbortSignal)] },
    { id: '141', path: ownAvatar, actor: 'learner', body: { userId: USER_ID, avatar: avatarRow },
      stub: () => vi.spyOn(avatars, 'read').mockResolvedValue({ userId: USER_ID, avatar: avatarRow }), args: () => [USER_ID, USER_ID] },
    { id: '142', path: ownAvatar + '/content', actor: 'learner', kind: 'image',
      stub: () => vi.spyOn(avatars, 'content').mockResolvedValue(preview), args: () => [USER_ID, USER_ID, expect.any(AbortSignal)] },
  ];

  it.each(mediaReads.map(row => ({ ...row, label: `T-API-${row.id}-CONTRACT T-API-${row.id}-AUTH-RBAC` })))(
    '$label verifies response projection, role and provider isolation', async (row) => {
      const proxy = row.stub();
      await http().get(row.path).expect(401);
      await auth(http().get(row.path), row.path.startsWith('/api/users/') ? 'super_admin' : row.actor === 'tutor' ? 'learner' : 'tutor').expect(403);
      expect(proxy).not.toHaveBeenCalled();
      const path = row.paged ? row.path + '?page=2&limit=5&order=asc' : row.path;
      const call = auth(http().get(path), row.actor);
      if (row.kind === 'range') call.set('Range', 'bytes=2-5');
      const res = await call.expect(row.kind === 'range' ? 206 : 200).expect('Cache-Control', 'private, no-store');
      if (row.kind === 'range') {
        expect(res.headers).toMatchObject({ 'accept-ranges': 'bytes', 'content-range': 'bytes 2-5/20', 'content-length': '4', 'content-type': 'video/mp4' });
        expect(res.headers.location).toBeUndefined();
      } else if (row.kind === 'image') {
        expect(res.headers).toMatchObject({ 'content-type': 'image/png', 'x-content-type-options': 'nosniff' });
        expect(Buffer.from(res.body)).toEqual(png);
      } else {
        expect(res.body).toEqual(row.body);
        expect(JSON.stringify(res.body)).not.toMatch(/storageKey|storage_key|service_role/);
      }
      expect(proxy).toHaveBeenCalledExactlyOnceWith(...row.args());
    },
  );

  it.each(mediaReads.filter(row => row.paged).map(row => ({ ...row, label: `T-API-${row.id}-QUERY-EDGE` })))(
    '$label rejects invalid page input without reaching media services', async (row) => {
      const proxy = row.stub();
      await auth(http().get(row.path + '?page=1&limit=51'), row.actor).expect(400);
      await auth(http().get(row.path + '?page=0&limit=5'), row.actor).expect(400);
      expect(proxy).not.toHaveBeenCalled();
    },
  );

  it.each(mediaReads.filter(row => row.scoped).map(row => ({ ...row, label: `T-API-${row.id}-SCOPE-ID` })))(
    '$label preserves absent resource response and canonical actor scope', async (row) => {
      const proxy = row.stub().mockRejectedValueOnce(new NotFoundException('Media unavailable'));
      const res = auth(http().get(row.paged ? row.path + '?page=2&limit=5&order=asc' : row.path), row.actor);
      if (row.kind === 'range') res.set('Range', 'bytes=2-5');
      await res.expect(404);
      expect(proxy).toHaveBeenCalledExactlyOnceWith(...row.args());
    },
  );

  const certificateUpload = { operationId, documentType: 'certificate', fileName: 'certificate.pdf', mimeType: 'application/pdf', sizeBytes: 128 };
  const videoUpload = { operationId, fileName: 'introduction.mp4', mimeType: 'video/mp4', sizeBytes: 128 };
  const avatarUpload = { operationId, fileName: 'avatar.png', mimeType: 'image/png', sizeBytes: png.length };
  const published = { operationId, published: true };
  const pending = { id: asset, status: 'pending_upload', upload: uploadGrant };
  const removed = { id: asset, status: 'deletion_requested', canRemove: false, retryRequired: false, retryAfter: 5 };
  const mutations: MutationCase[] = [
    { id: '006', path: ownDocuments + '/' + asset, method: 'delete', actor: 'tutor',
      stub: () => vi.spyOn(documents, 'remove').mockResolvedValue(removed), args: () => [USER_ID, asset, operationId] },
    { id: '008', path: ownVideos + '/' + asset, method: 'delete', actor: 'tutor',
      stub: () => vi.spyOn(videos, 'remove').mockResolvedValue(removed), args: () => [USER_ID, asset, operationId] },
    { id: '009', path: ownAvatar, method: 'delete', actor: 'learner',
      stub: () => vi.spyOn(avatars, 'remove').mockResolvedValue(removed), args: () => [USER_ID, operationId] },
    { id: '285', path: ownDocuments + '/' + asset + '/confirm', actor: 'tutor',
      stub: () => vi.spyOn(documents, 'confirm').mockResolvedValue(row), args: () => [USER_ID, asset, operationId] },
    { id: '286', path: ownDocuments + '/' + asset + '/publication', actor: 'tutor', payload: published,
      stub: () => vi.spyOn(documents, 'publication').mockResolvedValue({ id: asset, published: true }), args: () => [USER_ID, asset, operationId, true] },
    { id: '287', path: ownDocuments + '/upload-intents', actor: 'tutor', payload: certificateUpload, status: 201,
      stub: () => vi.spyOn(documents, 'createUploadIntent').mockResolvedValue(pending), args: () => [USER_ID, certificateUpload] },
    { id: '292', path: ownVideos + '/' + asset + '/confirm', actor: 'tutor',
      stub: () => vi.spyOn(videos, 'confirm').mockResolvedValue({ id: asset, status: 'processing' }), args: () => [USER_ID, asset, operationId] },
    { id: '293', path: ownVideos + '/' + asset + '/publication', actor: 'tutor', payload: published,
      stub: () => vi.spyOn(videos, 'publish').mockResolvedValue({ id: asset, published: true }), args: () => [USER_ID, asset, operationId, true] },
    { id: '294', path: ownVideos + '/upload-intents', actor: 'tutor', payload: videoUpload, status: 201,
      stub: () => vi.spyOn(videos, 'createUploadIntent').mockResolvedValue(pending), args: () => [USER_ID, videoUpload] },
    { id: '295', path: ownAvatar + '/' + asset + '/confirm', actor: 'learner',
      stub: () => vi.spyOn(avatars, 'confirm').mockResolvedValue(avatarRow), args: () => [USER_ID, asset, operationId] },
    { id: '296', path: ownAvatar + '/upload-intents', actor: 'learner', payload: avatarUpload, status: 201,
      stub: () => vi.spyOn(avatars, 'intent').mockResolvedValue(pending), args: () => [USER_ID, avatarUpload] },
  ];

  it.each(mutations.map(row => ({ ...row, label: `T-API-${row.id}-MUTATION T-API-${row.id}-AUTH-CSRF T-API-${row.id}-DTO-400` })))(
    '$label forwards only validated, authenticated owner input', async (row) => {
      const proxy = row.stub();
      const call = () => http()[row.method ?? 'post'](row.path);
      const body = row.payload ?? { operationId };
      await call().send(body).expect(401);
      await auth(call(), row.actor, false).send(body).expect(403);
      await auth(call(), 'super_admin').send(body).expect(403);
      await auth(call(), row.actor).send({ ...body, operationId: 'bad' }).expect(400);
      await auth(call(), row.actor).send({ ...body, ownerId: OTHER_ID }).expect(400);
      expect(proxy).not.toHaveBeenCalled();
      const res = await auth(call(), row.actor).send(body).expect(row.status ?? 200).expect('Cache-Control', 'private, no-store');
      expect(res.body.id).toBe(asset);
      expect(res.body).not.toHaveProperty('storageKey');
      expect(proxy).toHaveBeenCalledExactlyOnceWith(...row.args());
    },
  );
});
