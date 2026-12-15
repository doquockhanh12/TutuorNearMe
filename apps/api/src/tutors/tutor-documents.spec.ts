import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import sharp from 'sharp';
import { PrismaService } from '../prisma/prisma.service.js';
import { TutorDocumentsService, type TutorDocument } from './tutor-documents.service.js';
import { credentialMaximumBytes } from './credential-content.js';

const id = '11111111-1111-4111-8111-111111111111';
const operationId = '22222222-2222-4222-8222-222222222222';
const key = `${id}/${operationId}`;
const document: TutorDocument = { id, documentType: 'degree', fileName: 'degree.png', issuer: null,
  status: 'pending_upload', reviewStatus: null, sizeBytes: 1, mimeType: 'image/png', createdAt: new Date().toISOString(), canRemove: true };
function setup() {
  const raw = vi.fn(); const execute = vi.fn();
  const transaction = vi.fn(async (work: (tx: unknown) => Promise<unknown>) => work({ $queryRaw: raw, $executeRaw: execute }));
  const config = new ConfigService({ SUPABASE_URL: 'https://project.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'test-secret', TUTOR_CREDENTIAL_CLEANUP_ENABLED: 'true' });
  const service = new TutorDocumentsService({ $transaction: transaction, $queryRaw: raw } as unknown as PrismaService, config);
  const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
  const internal = { document, storageKey: key, state: 'pending_upload', expiresAt: new Date(Date.now() + 2 * 3600000 + 60000).toISOString() };
  const bucket = () => new Response(JSON.stringify({ id: 'tutor-credentials-private', public: false }));
  return { service, raw, execute, fetch, internal, bucket, transaction };
}
afterEach(() => vi.unstubAllGlobals());

describe('Tutor credential storage and owner RPC', () => {
  it('sets actor context and forwards only sanitized paginated data', async () => {
    const { service, raw, execute } = setup(); raw.mockResolvedValue([{ data: [document] }]);
    const query = { page: 1, limit: 20, order: 'desc' as const };
    expect(await service.list('owner', query)).toEqual({ data: [document], meta: { page: 1, limit: 20, hasMore: false } });
    expect(execute.mock.calls[0].slice(1)).toEqual(['owner']);
  });
  it('returns a non-upsert two-hour upload capability with persisted upper bound', async () => {
    const { service, raw, fetch, internal, bucket } = setup(); raw.mockResolvedValue([{ data: internal }]);
    const token = `e30.${Buffer.from(JSON.stringify({ exp: Math.floor((Date.now() + 7200000) / 1000) })).toString('base64url')}.sig`;
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response(JSON.stringify({ url: `/object/upload/sign/tutor-credentials-private/${key}?token=${token}` })));
    const result = await service.createUploadIntent('owner', { operationId, documentType: 'degree', fileName: 'degree.png', mimeType: 'image/png', sizeBytes: 1 });
    expect(result).toMatchObject({ id, status: 'pending_upload', upload: { token } });
    expect(result.upload.url).toBe(`https://project.supabase.co/storage/v1/object/upload/sign/tutor-credentials-private/${key}?token=${token}`);
    expect(fetch.mock.calls[1][1].headers.get('x-upsert')).toBe('false');
    expect(JSON.parse(raw.mock.calls[0].at(-1))).toMatchObject({ documentType: 'certificate' });
  });
  it('rejects a public bucket before minting a grant', async () => {
    const { service, raw, fetch } = setup();
    fetch.mockResolvedValue(new Response(JSON.stringify({ id: 'tutor-credentials-private', public: true })));
    await expect(service.createUploadIntent('owner', { operationId, documentType: 'degree', fileName: 'degree.png', mimeType: 'image/png', sizeBytes: 1 })).rejects.toMatchObject({ status: 503 });
    expect(raw).not.toHaveBeenCalled();
  });
  it('rejects signed response URLs to another origin without leaking credentials', async () => {
    const { service, raw, fetch, internal, bucket } = setup(); raw.mockResolvedValue([{ data: internal }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response(JSON.stringify({ url: 'https://attacker.test/object?token=secret' })));
    await expect(service.createUploadIntent('owner', { operationId, documentType: 'degree', fileName: 'degree.png', mimeType: 'image/png', sizeBytes: 1 })).rejects.toMatchObject({ status: 503 });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('missing-object confirm remains retryable and never inserts a public document', async () => {
    const { service, raw, fetch, internal, bucket } = setup(); raw.mockResolvedValue([{ data: internal }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response('', { status: 404 }));
    await expect(service.confirm('owner', id, operationId)).rejects.toMatchObject({ status: 409, response: { code: 'CREDENTIAL_OBJECT_MISSING' } });
    expect(raw).toHaveBeenCalledTimes(1);
  });
  it('maps actual Storage legacy HTTP400 nested404 to retryable missing object', async () => {
    const { service, raw, fetch, internal, bucket } = setup(); raw.mockResolvedValue([{ data: internal }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response(JSON.stringify({ statusCode: '404', error: 'not_found', message: 'not used for classification' }), { status: 400 }));
    await expect(service.confirm('owner', id, operationId)).rejects.toMatchObject({ status: 409, response: { code: 'CREDENTIAL_OBJECT_MISSING' } });
    expect(raw).toHaveBeenCalledTimes(1);
  });
  it.each([
    { statusCode: '400', error: 'InvalidRequest', message: 'Object not found' },
    { statusCode: '404', error: 'AccessDenied' },
    { statusCode: '403', error: 'not_found' },
    { message: 'not_found' },
  ])('unexpected HTTP400 stays unavailable without matching error messages: %j', async body => {
    const { service, raw, fetch, internal, bucket } = setup(); raw.mockResolvedValue([{ data: internal }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response(JSON.stringify(body), { status: 400 }));
    await expect(service.confirm('owner', id, operationId)).rejects.toMatchObject({ status: 503, response: { code: 'DOCUMENT_STORAGE_UNAVAILABLE' } });
    expect(raw).toHaveBeenCalledTimes(1);
  });
  it('invalid bytes never reach finalize', async () => {
    const { service, raw, fetch, internal, bucket } = setup(); raw.mockResolvedValue([{ data: { ...internal, document: { ...document, sizeBytes: 5 } } }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response('hello'));
    await expect(service.confirm('owner', id, operationId)).rejects.toMatchObject({ status: 422 });
    expect(raw).toHaveBeenCalledTimes(1);
  });
  it('bounds download buffers before parser admission, including concurrent confirms', async () => {
    const { service, raw, fetch, internal, bucket } = setup();
    raw.mockResolvedValue([{ data: { ...internal, document: { ...document, sizeBytes: 5, mimeType: 'invalid' } } }]);
    let resume!: () => void;
    const hold = new Promise<void>(resolve => { resume = resolve; });
    fetch.mockImplementation(async (url: URL) => {
      if (url.pathname.includes('/bucket/')) return bucket();
      await hold; return new Response('hello');
    });
    const pending = Array.from({ length: 20 }, () => service.confirm('owner', id, operationId).catch(error => error));
    try {
      await vi.waitFor(() => expect(fetch.mock.calls.filter(call => !call[0].pathname.includes('/bucket/'))).toHaveLength(4));
      await expect(service.confirm('owner', id, operationId)).rejects.toMatchObject({ status: 503 });
    } finally { resume(); }
    expect((await Promise.all(pending)).every(error => error.status === 422)).toBe(true);
  });
  it('bounds streamed bytes even when Content-Length lies', async () => {
    const { service, raw, fetch, internal, bucket } = setup(); raw.mockResolvedValue([{ data: internal }]);
    const stream = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(credentialMaximumBytes)); controller.enqueue(new Uint8Array(1)); controller.close(); } });
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response(stream, { headers: { 'Content-Length': '1' } }));
    await expect(service.confirm('owner', id, operationId)).rejects.toMatchObject({ status: 400, response: { code: 'DOCUMENT_TOO_LARGE' } });
    expect(raw).toHaveBeenCalledTimes(1);
  });
  it('finalizes only after actual decoding and server-computed metadata', async () => {
    const { service, raw, fetch, internal, bucket } = setup();
    const bytes = await sharp({ create: { width: 1, height: 1, channels: 3, background: '#fff' } }).png().toBuffer();
    raw.mockResolvedValueOnce([{ data: { ...internal, document: { ...document, sizeBytes: bytes.length } } }])
      .mockResolvedValueOnce([{ data: { ...document, status: 'pending_review', reviewStatus: 'pending' } }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response(new Uint8Array(bytes)));
    expect(await service.confirm('owner', id, operationId)).toMatchObject({ status: 'pending_review' });
    const payload = JSON.parse(raw.mock.calls[1].at(-1));
    expect(payload).toMatchObject({ sizeBytes: bytes.length, mimeType: 'image/png', sha256: expect.stringMatching(/^[a-f0-9]{64}$/) });
    expect(raw.mock.calls[1].slice(1, 4)).toEqual(['confirm', id, operationId]);
  });
  it('replays confirmed documents without re-downloading', async () => {
    const { service, raw, fetch, internal } = setup();
    raw.mockResolvedValueOnce([{ data: { ...internal, state: 'confirmed' } }]).mockResolvedValueOnce([{ data: { ...document, status: 'verified' } }]);
    expect(await service.confirm('owner', id, operationId)).toMatchObject({ status: 'verified' });
    expect(fetch).not.toHaveBeenCalled();
  });
  it('returns an authenticated content URL without a bearer Storage capability', async () => {
    const { service, raw, fetch, internal } = setup(); raw.mockResolvedValue([{ data: internal }]);
    expect(await service.access('owner', id)).toEqual({ id, url: `/api/tutors/me/documents/${id}/content`, expiresIn: 60 });
    expect(fetch).not.toHaveBeenCalled();
  });
  it('owner delivery verifies the persisted digest and reauthorizes after download', async () => {
    const { service, raw, fetch, internal, bucket } = setup();
    const bytes = Buffer.from('synthetic image');
    raw.mockResolvedValue([{ data: { ...internal, document: { ...document, sizeBytes: bytes.length },
      sha256: createHash('sha256').update(bytes).digest('hex') } }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response(bytes));
    expect(await service.content('owner', id)).toEqual({ buffer: bytes, mimeType: 'image/png' });
    expect(raw).toHaveBeenCalledTimes(2);
  });
  it('rejects substituted owner bytes without returning a URL or marking validation', async () => {
    const { service, raw, fetch, internal, bucket } = setup();
    raw.mockResolvedValue([{ data: { ...internal, sha256: 'a'.repeat(64), document: { ...document, sizeBytes: 1 } } }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response('x'));
    await expect(service.content('owner', id)).rejects.toMatchObject({ status: 503 });
    expect(raw).toHaveBeenCalledTimes(1);
  });
  it('sanitizes SQL permission errors and ownership denials', async () => {
    const { service, raw } = setup(); raw.mockRejectedValueOnce({ code: 'TC003', message: 'private storage key' });
    await expect(service.remove('intruder', id, operationId)).rejects.toMatchObject({ status: 404, response: { code: 'DOCUMENT_NOT_FOUND' } });
    raw.mockRejectedValueOnce(new Error('secret postgres password'));
    await expect(service.remove('owner', id, operationId)).rejects.toMatchObject({ status: 503, response: { code: 'DOCUMENT_DATABASE_UNAVAILABLE' } });
  });
  it('claims an empty scheduled batch atomically and keeps interactive deletion scoped', async () => {
    const { service, raw, transaction } = setup();
    raw.mockResolvedValue([{ data: [] }]);
    await service.cleanupOrphans();
    expect(raw).toHaveBeenCalledOnce();
    expect(transaction).not.toHaveBeenCalled();
    await service.retryDeletion(id);
    expect(transaction).toHaveBeenCalledOnce();
  });
  it('orphan cleanup deletes only exact claimed keys then acknowledges lease', async () => {
    const { service, raw, execute, fetch, bucket } = setup(); raw.mockResolvedValueOnce([{ data: [{ id, storageKey: key, lease: operationId }] }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response('[]')).mockResolvedValueOnce(new Response('', { status: 404 }));
    await service.cleanupOrphans();
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ prefixes: [key] });
    const completion = execute.mock.calls.find(call => call[0].join('').includes('tutor_credential_cleanup_complete'));
    expect(completion?.slice(1)).toEqual([id, operationId]);
    expect(raw).toHaveBeenCalledTimes(1); // VOID-returning commands cannot use Prisma $queryRaw.
    expect(fetch.mock.calls[2][0].toString()).toContain(`/storage/v1/object/tutor-credentials-private/${key}`);
  });
  it('never completes when Storage still returns the object after DELETE', async () => {
    const { service, raw, execute, fetch, bucket } = setup();
    raw.mockResolvedValueOnce([{ data: [{ id, storageKey: key, lease: operationId }] }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response('[]')).mockResolvedValueOnce(new Response('still present'));
    await service.cleanupOrphans();
    expect(execute.mock.calls.some(call => call[0].join('').includes('tutor_credential_cleanup_failed'))).toBe(true);
    expect(execute.mock.calls.some(call => call[0].join('').includes('cleanup_complete'))).toBe(false);
    expect(raw).toHaveBeenCalledTimes(1);
  });
  it('records retry after a database finalization failure even when the object is absent', async () => {
    const { service, raw, execute, fetch, bucket } = setup();
    raw.mockResolvedValueOnce([{ data: [{ id, storageKey: key, lease: operationId }] }]);
    execute.mockImplementation(async (statement: TemplateStringsArray) => {
      if (statement.join('').includes('tutor_credential_cleanup_complete')) throw new Error('transaction failed');
      return 1;
    });
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response('[]')).mockResolvedValueOnce(new Response('', { status: 404 }));
    await service.cleanupOrphans();
    expect(execute.mock.calls.some(call => call[0].join('').includes('tutor_credential_cleanup_failed'))).toBe(true);
    expect(raw).toHaveBeenCalledTimes(1);
  });
  it('deletion during content I/O wins before any bytes are returned', async () => {
    const { service, raw, fetch, internal, bucket } = setup(); const bytes = Buffer.from('x');
    raw.mockResolvedValueOnce([{ data: { ...internal, sha256: createHash('sha256').update(bytes).digest('hex') } }])
      .mockRejectedValueOnce({ code: 'TC003' });
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response(bytes));
    await expect(service.content('owner', id)).rejects.toMatchObject({ status: 404 });
  });
  it('targets an explicit delete even with orphan cleanup disabled, then reports current state', async () => {
    const { raw, fetch } = setup();
    const transaction = vi.fn(async (work: (tx: unknown) => Promise<unknown>) => work({ $queryRaw: raw, $executeRaw: vi.fn() }));
    const service = new TutorDocumentsService({ $transaction: transaction } as unknown as PrismaService, new ConfigService({ TUTOR_CREDENTIAL_CLEANUP_ENABLED: 'false' }));
    raw.mockResolvedValueOnce([{ data: { id, status: 'deletion_requested', canRemove: false } }])
      .mockResolvedValueOnce([{ data: [] }]).mockResolvedValueOnce([{ data: { id, status: 'deletion_requested', canRemove: false, retryAfter: 7200 } }]);
    expect(await service.remove('owner', id, operationId)).toMatchObject({ status: 'deletion_requested', retryAfter: 7200 });
    expect(raw.mock.calls[1].slice(1)).toEqual([id, false]);
    expect(fetch).not.toHaveBeenCalled();
  });
});
