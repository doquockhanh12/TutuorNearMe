import request from 'supertest';
import { ServiceUnavailableException } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { CsrfService } from '../src/auth/csrf.service.js';
import { TutorDocumentsService, type TutorDocument, type TutorDocumentDeletion } from '../src/tutors/tutor-documents.service.js';
import { createReadTestApp, OTHER_ID, TUTOR_ID, USER_ID , READ_CONTEXT_HEADERS} from './read-test-app.js';

const DOCUMENT_ID = '44444444-4444-4444-8444-444444444444';
const OPERATION_ID = '55555555-5555-4555-8555-555555555555';
const ENDPOINT = '/api/tutors/me/documents';
const publicDocument: TutorDocument = {
  id: DOCUMENT_ID, documentType: 'certificate', fileName: 'degree.pdf', issuer: 'University',
  status: 'pending_review', reviewStatus: 'pending', sizeBytes: 128, mimeType: 'application/pdf',
  createdAt: '2026-10-31T00:00:00.000Z', canRemove: true,
};

describe('Tutor credential HTTP contract (service adapter mocked)', () => {
  let h: Awaited<ReturnType<typeof createReadTestApp>>;
  let service: TutorDocumentsService;
  let list: MockInstance<TutorDocumentsService['list']>;
  let createUploadIntent: MockInstance<TutorDocumentsService['createUploadIntent']>;
  let confirm: MockInstance<TutorDocumentsService['confirm']>;
  let access: MockInstance<TutorDocumentsService['access']>;
  let remove: MockInstance<TutorDocumentsService['remove']>;

  beforeAll(async () => {
    h = await createReadTestApp();
    service = h.app.get(TutorDocumentsService);
    list = vi.spyOn(service, 'list').mockImplementation(async (_userId, query) => ({
      data: [publicDocument], meta: { page: query.page, limit: query.limit, hasMore: false },
    }));
    createUploadIntent = vi.spyOn(service, 'createUploadIntent').mockResolvedValue({
      id: DOCUMENT_ID, status: 'pending_upload',
      upload: { url: 'https://storage.test/object/upload/sign/private/opaque?token=opaque', token: 'opaque', expiresAt: '2026-10-31T00:05:00.000Z' },
    });
    confirm = vi.spyOn(service, 'confirm').mockResolvedValue(publicDocument);
    access = vi.spyOn(service, 'access').mockResolvedValue({ id: DOCUMENT_ID, url: 'https://storage.test/object/sign/private/opaque?token=opaque', expiresIn: 60 });
    remove = vi.spyOn(service, 'remove').mockResolvedValue({
      id: DOCUMENT_ID, status: 'deletion_requested', canRemove: false, retryRequired: false, retryAfter: 5,
    });
  });

  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(h.identity, { role: 'tutor', status: 'active', identity_verification_status: 'unverified' });
  });

  afterAll(async () => { await h.app.close(); vi.restoreAllMocks(); });

  const auth = (r: request.Test) => {
    const csrf = h.app.get(CsrfService).issue({ kind: 'authenticated', sessionId: TUTOR_ID });
    return r.set('Cookie', `tnm_access_dev=valid; tnm_csrf_dev=${csrf.nonce}`).set(READ_CONTEXT_HEADERS)
      .set('Origin', 'http://localhost:5173').set('X-CSRF-Token', csrf.token);
  };
  const uploadBody = (overrides: Record<string, unknown> = {}) => ({
    operationId: OPERATION_ID, documentType: 'degree', fileName: 'degree.pdf',
    mimeType: 'application/pdf', sizeBytes: 128, issuer: 'University', ...overrides,
  });

  it('lists caller documents as a paged public projection', async () => {
    const response = await auth(request(h.app.getHttpServer()).get(`${ENDPOINT}?page=2&limit=10&order=asc`)).expect(200);
    expect(list).toHaveBeenCalledExactlyOnceWith(USER_ID, { page: 2, limit: 10, order: 'asc' });
    expect(response.body).toEqual({ data: [publicDocument], meta: { page: 2, limit: 10, hasMore: false } });
    expect(Object.keys(response.body.data[0]).sort()).toEqual([
      'canRemove', 'createdAt', 'documentType', 'fileName', 'id', 'issuer', 'mimeType', 'reviewStatus', 'sizeBytes', 'status',
    ]);
    expect(JSON.stringify(response.body)).not.toMatch(/storageKey|storage_key|service_role|upload.*token/i);
    expect(response.headers['cache-control']).toBe('private, no-store');
  });

  it('creates an upload intent for the authenticated Tutor and returns only the upload capability', async () => {
    const response = await auth(request(h.app.getHttpServer()).post(`${ENDPOINT}/upload-intents`).send(uploadBody())).expect(201);
    expect(createUploadIntent).toHaveBeenCalledExactlyOnceWith(USER_ID, uploadBody());
    expect(response.body).toEqual({
      id: DOCUMENT_ID, status: 'pending_upload',
      upload: { url: expect.stringContaining('token=opaque'), token: 'opaque', expiresAt: '2026-10-31T00:05:00.000Z' },
    });
    expect(response.body).not.toHaveProperty('storageKey');
  });

  it.each([
    ['invalid UUID4', { operationId: 'not-a-uuid' }],
    ['unknown document type', { documentType: 'license' }],
    ['unsupported MIME', { mimeType: 'image/svg+xml' }],
    ['path-like filename', { fileName: '../degree.pdf' }],
    ['over 10 MiB', { sizeBytes: 10 * 1024 * 1024 + 1 }],
    ['zero bytes', { sizeBytes: 0 }],
    ['protected state field', { status: 'verified' }],
    ['caller identity field', { tutorId: OTHER_ID }],
  ])('rejects %s before invoking the upload adapter', async (_label, body) => {
    await auth(request(h.app.getHttpServer()).post(`${ENDPOINT}/upload-intents`).send(uploadBody(body))).expect(400);
    expect(createUploadIntent).not.toHaveBeenCalled();
  });

  it('confirms only a validated document command and accepts no caller state', async () => {
    await auth(request(h.app.getHttpServer()).post(`${ENDPOINT}/${DOCUMENT_ID}/confirm`).send({ operationId: OPERATION_ID })).expect(200);
    expect(confirm).toHaveBeenCalledExactlyOnceWith(USER_ID, DOCUMENT_ID, OPERATION_ID);
    await auth(request(h.app.getHttpServer()).post(`${ENDPOINT}/${DOCUMENT_ID}/confirm`).send({ operationId: OPERATION_ID, status: 'verified' })).expect(400);
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it('returns a short-lived caller-scoped access capability', async () => {
    const response = await auth(request(h.app.getHttpServer()).get(`${ENDPOINT}/${DOCUMENT_ID}/access`)).expect(200);
    expect(access).toHaveBeenCalledExactlyOnceWith(USER_ID, DOCUMENT_ID);
    expect(response.body).toEqual({ id: DOCUMENT_ID, url: expect.stringContaining('token=opaque'), expiresIn: 60 });
  });

  it.each([
    { status: 'deletion_requested', retryRequired: false, retryAfter: 5 },
    { status: 'purging', retryRequired: false, retryAfter: 2 },
    { status: 'purging', retryRequired: true, retryAfter: 10 },
    { status: 'deleted', retryRequired: false },
  ] as const)('returns the DELETE operation state $status without claiming early completion', async operationState => {
    const responseState: TutorDocumentDeletion = { id: DOCUMENT_ID, canRemove: false, ...operationState };
    remove.mockResolvedValue(responseState);
    const response = await auth(request(h.app.getHttpServer()).delete(`${ENDPOINT}/${DOCUMENT_ID}`).send({ operationId: OPERATION_ID })).expect(200);
    expect(remove).toHaveBeenCalledExactlyOnceWith(USER_ID, DOCUMENT_ID, OPERATION_ID);
    expect(response.body).toEqual(responseState);
    expect(response.body).not.toHaveProperty('storageKey');
    expect(response.body.status === 'deleted').toBe(operationState.status === 'deleted');
  });

  it('rejects caller-controlled delete state', async () => {
    await auth(request(h.app.getHttpServer()).delete(`${ENDPOINT}/${DOCUMENT_ID}`).send({ operationId: OPERATION_ID, status: 'deleted' })).expect(400);
    expect(remove).not.toHaveBeenCalled();
  });

  it('does not turn an unpersisted delete intent failure into success', async () => {
    remove.mockRejectedValueOnce(new ServiceUnavailableException({ code: 'DOCUMENT_STORAGE_UNAVAILABLE' }));
    await auth(request(h.app.getHttpServer()).delete(`${ENDPOINT}/${DOCUMENT_ID}`).send({ operationId: OPERATION_ID })).expect(503);
  });

  it('rejects unauthenticated, cross-role, and restricted accounts before document operations', async () => {
    await request(h.app.getHttpServer()).get(ENDPOINT).expect(401);
    h.identity.role = 'learner';
    await auth(request(h.app.getHttpServer()).get(ENDPOINT)).expect(403);
    Object.assign(h.identity, { role: 'tutor', status: 'suspended' });
    await auth(request(h.app.getHttpServer()).post(`${ENDPOINT}/upload-intents`).send(uploadBody())).expect(401);
    expect(list).not.toHaveBeenCalled();
    expect(createUploadIntent).not.toHaveBeenCalled();
  });

  it('validates document IDs and rejects unknown access query parameters before service invocation', async () => {
    await auth(request(h.app.getHttpServer()).get(`${ENDPOINT}/not-a-uuid/access`)).expect(400);
    await auth(request(h.app.getHttpServer()).get(`${ENDPOINT}/${DOCUMENT_ID}/access?download=true`)).expect(400);
    expect(access).not.toHaveBeenCalled();
  });

  it('rejects invalid pagination before listing', async () => {
    await auth(request(h.app.getHttpServer()).get(`${ENDPOINT}?page=0`)).expect(400);
    await auth(request(h.app.getHttpServer()).get(`${ENDPOINT}?limit=51`)).expect(400);
    expect(list).not.toHaveBeenCalled();
  });
});
