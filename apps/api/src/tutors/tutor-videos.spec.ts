import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { TutorVideosService } from './tutor-videos.service.js';
import { VideoProcessingService } from './video-processing.service.js';

const id = '11111111-1111-4111-8111-111111111111';
const operationId = '22222222-2222-4222-8222-222222222222';
const key = `${id}/${operationId}`;
const video = { id, status: 'pending_upload', sizeBytes: 5, mimeType: 'video/mp4' };
const sha256 = createHash('sha256').update('hello').digest('hex');
function setup() {
  const raw = vi.fn(); const execute = vi.fn();
  const transaction = vi.fn(async (work: (tx: unknown) => Promise<unknown>) => work({ $queryRaw: raw, $executeRaw: execute }));
  const config = new ConfigService({ SUPABASE_URL: 'https://project.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'test-secret' });
  const processing = { enqueueAndWait: vi.fn().mockResolvedValue({ ...video, status: 'pending_review' }) };
  const service = new TutorVideosService({ $transaction: transaction, $queryRaw: raw } as unknown as PrismaService, config, processing as unknown as VideoProcessingService);
  const fetch = vi.fn();
  vi.stubGlobal('fetch', async (url: URL, init: RequestInit) => {
    const response: Response = await fetch(url, init);
    if (!url.pathname.includes('/object/tutor-videos-private/') || !response.ok || init.method === 'HEAD') return response;
    const body = Buffer.from(await response.arrayBuffer()); const range = new Headers(init.headers).get('Range');
    const match = range ? /^bytes=(\d+)-(\d+)$/.exec(range) : null;
    const selected = match ? body.subarray(Number(match[1]), Number(match[2]) + 1) : body;
    return new Response(selected, { status: match ? 206 : 200, headers: {
      'Content-Type': 'video/mp4', 'Content-Length': String(selected.length), ETag: body.toString() === 'other' ? '"changed"' : '"sealed"',
      ...(match ? { 'Content-Range': `bytes ${match[1]}-${match[2]}/${body.length}` } : {}),
    } });
  });
  const internal = { video, storageKey: key, storageEtag: '"sealed"', state: 'pending_upload', sha256, expiresAt: new Date(Date.now() + 7_260_000).toISOString() };
  const bucket = () => new Response(JSON.stringify({ id: 'tutor-videos-private', public: false }));
  return { service, raw, execute, fetch, internal, bucket, processing };
}
async function consume(result: Awaited<ReturnType<TutorVideosService['access']>>) {
  const parts: Uint8Array[] = []; for await (const chunk of result.stream) parts.push(chunk);
  return { ...result, buffer: Buffer.concat(parts) };
}
afterEach(() => vi.unstubAllGlobals());

describe('Tutor video private lifecycle', () => {
  it('applies actor context and paginates owner metadata without storage references', async () => {
    const { service, raw, execute } = setup(); raw.mockResolvedValue([{ data: [video] }]);
    expect(await service.list('owner', { page: 1, limit: 20, order: 'desc' })).toMatchObject({ data: [video], meta: { hasMore: false } });
    expect(execute.mock.calls[0].slice(1)).toEqual(['owner']);
  });
  it('mints a no-upsert grant only after private bucket verification and atomic intent reservation', async () => {
    const { service, raw, fetch, internal, bucket } = setup(); raw.mockResolvedValue([{ data: internal }]);
    const token = `e30.${Buffer.from(JSON.stringify({ exp: Math.floor((Date.now() + 7_200_000) / 1000) })).toString('base64url')}.sig`;
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response(JSON.stringify({ url: `/object/upload/sign/tutor-videos-private/${key}?token=${token}` })));
    expect(await service.createUploadIntent('owner', { operationId, fileName: 'video.mp4', mimeType: 'video/mp4', sizeBytes: 5, replacesVideoId: operationId })).toMatchObject({ id, upload: { token } });
    expect(fetch.mock.calls[1][1].headers.get('x-upsert')).toBe('false');
    expect(raw.mock.calls[0].slice(1, 4)).toEqual(['intent', null, operationId]);
    expect(JSON.parse(raw.mock.calls[0].at(-1)).replacesVideoId).toBe(operationId);
  });
  it('fails closed for public buckets', async () => {
    const { service, fetch, raw } = setup(); fetch.mockResolvedValue(new Response(JSON.stringify({ id: 'tutor-videos-private', public: true })));
    await expect(service.createUploadIntent('owner', { operationId, fileName: 'video.mp4', mimeType: 'video/mp4', sizeBytes: 5 })).rejects.toMatchObject({ status: 503 });
    expect(raw).not.toHaveBeenCalled();
  });
  it('leaves missing uploads retryable without finalization', async () => {
    const { service, raw, fetch, internal, bucket } = setup(); raw.mockResolvedValue([{ data: internal }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response('', { status: 404 }));
    await expect(service.confirm('owner', id, operationId)).rejects.toMatchObject({ status: 409, response: { code: 'VIDEO_OBJECT_MISSING' } });
    expect(raw).toHaveBeenCalledTimes(1);
  });
  it('preserves the worker validation failure without pretending confirmation succeeded', async () => {
    const { service, raw, fetch, internal, bucket, processing } = setup(); raw.mockResolvedValue([{ data: internal }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response('hello'));
    processing.enqueueAndWait.mockRejectedValueOnce(new Error('invalid video'));
    await expect(service.confirm('owner', id, operationId)).rejects.toThrow('invalid video');
    expect(raw).toHaveBeenCalledTimes(1);
  });
  it('delegates validation to durable processing without passing client metadata', async () => {
    const { service, raw, fetch, internal, bucket, processing } = setup();
    raw.mockResolvedValueOnce([{ data: internal }]).mockResolvedValueOnce([{ data: { ...video, status: 'pending_review' } }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response('hello'));
    expect(await service.confirm('owner', id, operationId)).toMatchObject({ status: 'pending_review' });
    expect(processing.enqueueAndWait).toHaveBeenCalledExactlyOnceWith('owner', id, operationId);
    expect(raw).toHaveBeenCalledTimes(1);
  });
  it('replays finalized confirms without storage or processing', async () => {
    const { service, raw, fetch, internal, processing } = setup(); raw.mockResolvedValueOnce([{ data: { ...internal, state: 'approved' } }]);
    processing.enqueueAndWait.mockResolvedValueOnce({ ...video, status: 'approved' });
    expect(await service.confirm('owner', id, operationId)).toMatchObject({ status: 'approved' });
    expect(fetch).not.toHaveBeenCalled();
  });
  it('sanitizes ownership failures before any storage call', async () => {
    const { service, raw, fetch } = setup(); raw.mockRejectedValue({ code: 'TV003', message: 'private reference' });
    await expect(service.access('intruder', id)).rejects.toMatchObject({ status: 404, response: { code: 'VIDEO_NOT_FOUND' } });
    expect(fetch).not.toHaveBeenCalled();
  });
  it('rechecks publication after private storage I/O and supports ranged playback', async () => {
    const { service, raw, fetch, internal, bucket } = setup(); raw.mockResolvedValue([{ data: internal }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response('hello'));
    expect(await consume(await service.access('learner', id, operationId, 'bytes=1-3'))).toMatchObject({ buffer: Buffer.from('ell'), status: 206, contentRange: 'bytes 1-3/5', mimeType: 'video/mp4' });
    expect(raw.mock.calls).toHaveLength(2);
    expect(raw.mock.calls[0].slice(1, 3)).toEqual(['learner_access', id]);
    expect(JSON.parse(raw.mock.calls[0].at(-1))).toEqual({ tutorId: operationId });
  });
  it('does not return bytes if deletion wins during Storage I/O', async () => {
    const { service, raw, fetch, internal, bucket } = setup(); raw.mockResolvedValueOnce([{ data: internal }]).mockRejectedValueOnce({ code: 'TV003' });
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response('hello'));
    await expect(service.access('owner', id)).rejects.toMatchObject({ status: 404 });
  });
  it.each(['bytes=6-', 'bytes=2-1', 'bytes=-0', 'bytes=0-1,3-4', 'nonsense'])('rejects invalid or multipart byte range %s', async range => {
    const { service, raw, fetch, internal, bucket } = setup(); raw.mockResolvedValue([{ data: internal }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response('hello'));
    await expect(service.access('owner', id, undefined, range)).rejects.toMatchObject({ status: 416 });
  });
  it('supports suffix ranges and end clamping', async () => {
    const { service, raw, fetch, internal, bucket } = setup(); raw.mockResolvedValue([{ data: internal }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response('hello'));
    expect(await consume(await service.access('owner', id, undefined, 'bytes=-2'))).toMatchObject({ buffer: Buffer.from('lo'), status: 206, contentRange: 'bytes 3-4/5' });
  });
  it('rejects modified objects even if Storage still returns success', async () => {
    const { service, raw, fetch, internal, bucket } = setup(); raw.mockResolvedValue([{ data: internal }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response('other'));
    await expect(service.access('owner', id)).rejects.toMatchObject({ status: 503 });
  });
  it('maps quota/ownership SQL errors without exposing private database details', async () => {
    const { service, raw, fetch, bucket } = setup(); fetch.mockResolvedValue(bucket());
    raw.mockRejectedValue({ code: 'TC004', message: 'private SQL detail' });
    await expect(service.createUploadIntent('owner', { operationId, fileName: 'video.mp4', mimeType: 'video/mp4', sizeBytes: 5 })).rejects.toMatchObject({ status: 409 });
  });
  it('streams blind assigned review evidence and records viewed only after validation', async () => {
    const { service, raw, fetch, bucket } = setup();
    raw.mockResolvedValue([{ data: { storageKey: key, storageEtag: '"sealed"', sha256, mimeType: 'video/mp4', sizeBytes: 5 } }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response('hello'));
    expect(await consume(await service.reviewAccess('admin', id, operationId))).toMatchObject({ buffer: Buffer.from('hello'), status: 200 });
    expect(raw.mock.calls[2].slice(1, 3)).toEqual(['viewed', id]);
    expect(JSON.parse(raw.mock.calls[2].at(-1))).toEqual({ leaseToken: operationId });
  });
  it('forwards decision reason and lease to the assigned review transaction', async () => {
    const { service, raw } = setup(); raw.mockResolvedValue([{ data: { status: 'approved' } }]);
    expect(await service.decide('admin', id, { operationId, leaseToken: operationId, decision: 'approved', reason: 'Video content is acceptable' })).toMatchObject({ status: 'approved' });
    expect(JSON.parse(raw.mock.calls[0].at(-1))).toEqual({ leaseToken: operationId, decision: 'approved', reason: 'Video content is acceptable' });
  });
  it('queues deletion without pretending an outstanding upload capability is revoked', async () => {
    const { service, raw, fetch } = setup(); raw.mockResolvedValueOnce([{ data: { id, status: 'deletion_requested', retryRequired: true } }]).mockResolvedValueOnce([{ data: [] }]);
    expect(await service.remove('owner', id, operationId)).toMatchObject({ status: 'deletion_requested', retryRequired: true, cleanupPending: true });
    expect(raw.mock.calls[1].slice(1)).toEqual([id]);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('immediately deletes only the rejected video and reports verified deletion', async () => {
    const { service, raw, fetch, bucket } = setup();
    raw.mockResolvedValueOnce([{ data: { status: 'rejected', videoId: id } }]).mockResolvedValueOnce([{ data: [{ id, storageKey: key, lease: operationId }] }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response('[]')).mockResolvedValueOnce(new Response('', { status: 404 }));
    expect(await service.decide('admin', operationId, { operationId, leaseToken: operationId, decision: 'rejected', reason: 'Video contains unsuitable content' })).toMatchObject({ status: 'rejected', cleanupPending: false });
    expect(raw.mock.calls[1].slice(1)).toEqual([id]);
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ prefixes: [key] });
  });
  it('reports cleanup pending when immediate rejection deletion fails', async () => {
    const { service, raw, fetch, bucket } = setup();
    raw.mockResolvedValueOnce([{ data: { status: 'rejected', videoId: id } }]).mockResolvedValueOnce([{ data: [{ id, storageKey: key, lease: operationId }] }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response('', { status: 503 }));
    expect(await service.decide('admin', operationId, { operationId, leaseToken: operationId, decision: 'rejected', reason: 'Video contains unsuitable content' })).toMatchObject({ status: 'rejected', cleanupPending: true });
  });
  it('only acknowledges deletion after exact private object absence', async () => {
    const { service, raw, execute, fetch, bucket } = setup(); raw.mockResolvedValueOnce([{ data: [{ id, storageKey: key, lease: operationId }] }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response('[]')).mockResolvedValueOnce(new Response('', { status: 404 }));
    await service.cleanup();
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ prefixes: [key] });
    expect(execute.mock.calls.some(call => call[0].join('').includes('tutor_video_cleanup_complete'))).toBe(true);
  });
  it('leaves failed Storage deletions retryable', async () => {
    const { service, raw, execute, fetch, bucket } = setup(); raw.mockResolvedValueOnce([{ data: [{ id, storageKey: key, lease: operationId }] }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response('', { status: 503 }));
    await service.cleanup();
    expect(execute.mock.calls.some(call => call[0].join('').includes('tutor_video_cleanup_failed'))).toBe(true);
    expect(execute.mock.calls.some(call => call[0].join('').includes('tutor_video_cleanup_complete'))).toBe(false);
  });
});
