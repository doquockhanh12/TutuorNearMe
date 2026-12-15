import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { UnprocessableEntityException } from '@nestjs/common';
import { randomUUID, createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
const { validateFile } = vi.hoisted(() => ({ validateFile: vi.fn() }));
vi.mock('./video-content.js', () => ({ prepareVideoFile: validateFile, videoMaximumBytes: 50_000_000 }));
import { VideoProcessingService } from './video-processing.service.js';
const queryResult = vi.fn();
const query = vi.fn((statement: TemplateStringsArray, ...values: unknown[]) => {
  if (/tutor_video_processing_(?:failed|cleanup_complete)\s*\(/.test(statement.join(''))) {
    throw new Error('Prisma cannot deserialize a void result through $queryRaw');
  }
  return queryResult(statement, ...values);
});
const executeMock = vi.fn<(statement: TemplateStringsArray, ...values: unknown[]) => Promise<number>>();
const directQuery = vi.fn((statement: TemplateStringsArray, ...values: unknown[]) => query(statement, ...values));
const directExecute = vi.fn((statement: TemplateStringsArray, ...values: unknown[]) => executeMock(statement, ...values));
const transaction = vi.fn(async (work: (tx: unknown) => Promise<unknown>) => work({ $executeRaw: executeMock, $queryRaw: query }));
const service = () => {
  const worker = new VideoProcessingService({ $transaction: transaction, $queryRaw: directQuery, $executeRaw: directExecute } as never, new ConfigService({ VIDEO_PROCESSING_WORKER_ENABLED: 'false' }));
  vi.spyOn(worker as unknown as { cleanupTemporaryFiles: () => Promise<void> }, 'cleanupTemporaryFiles').mockResolvedValue(undefined);
  return worker;
};
beforeEach(() => { vi.clearAllMocks(); queryResult.mockReset(); executeMock.mockReset().mockResolvedValue(1); validateFile.mockReset(); });

describe('Durable video processing HTTP boundary', () => {
  it('returns the existing synchronous successful confirmation shape', async () => {
    const result = { id: 'video', status: 'pending_review', published: false };
    queryResult.mockResolvedValueOnce([{ data: { state: 'succeeded', result } }]);
    expect(await service().enqueueAndWait('user', 'video', 'operation', 0)).toEqual(result);
    expect(transaction).toHaveBeenCalledTimes(1);
  });
  it('bounds HTTP waiting and explicitly reports pending without fake success', async () => {
    queryResult.mockResolvedValueOnce([{ data: { state: 'queued' } }]);
    await expect(service().enqueueAndWait('user', 'video', 'operation', 0)).rejects.toMatchObject({
      status: 503, response: { code: 'VIDEO_PROCESSING_PENDING' },
    });
    expect(transaction).toHaveBeenCalledTimes(1);
  });
  it('shares one bounded confirmation wait for simultaneous same-operation retries', async () => {
    let release!: (rows: unknown) => void;
    let started!: () => void;
    const claimed = new Promise<void>(resolve => { started = resolve; });
    queryResult.mockImplementationOnce(() => new Promise(resolve => { release = resolve; started(); }));
    const worker = service();
    const first = worker.enqueueAndWait('user', 'video', 'operation', 0);
    const second = worker.enqueueAndWait('user', 'video', 'operation', 0);
    expect(first).toBe(second);
    await claimed;
    release([{ data: { state: 'succeeded', result: { id: 'video', status: 'pending_review' } } }]);
    await expect(first).resolves.toMatchObject({ id: 'video' });
    expect(transaction).toHaveBeenCalledTimes(1);
  });
  it('uses at most ten status polls during a fifteen-second pending confirmation', async () => {
    vi.useFakeTimers();
    try {
      queryResult.mockResolvedValue([{ data: { state: 'queued' } }]);
      const result = service().enqueueAndWait('user', 'video', 'operation').catch(error => error);
      await vi.advanceTimersByTimeAsync(15_000);
      expect(await result).toMatchObject({ status: 503, response: { code: 'VIDEO_PROCESSING_PENDING' } });
      expect(transaction.mock.calls.length).toBeLessThanOrEqual(11);
    } finally { vi.useRealTimers(); }
  });
  it('replays permanent media rejection and dead letters transient exhaustion', async () => {
    queryResult.mockResolvedValueOnce([{ data: { state: 'dead', errorCode: 'VIDEO_CONTENT_INVALID' } }]);
    await expect(service().enqueueAndWait('user', 'video', 'operation', 0)).rejects.toMatchObject({ status: 422 });
    queryResult.mockResolvedValueOnce([{ data: { state: 'dead', errorCode: 'VIDEO_PROCESSOR_UNAVAILABLE' } }]);
    await expect(service().enqueueAndWait('user', 'video', 'operation', 0)).rejects.toMatchObject({ status: 503, response: { code: 'VIDEO_PROCESSING_FAILED' } });
  });
  it('does not run a worker when explicitly disabled', async () => {
    const worker = service(); worker.onModuleInit(); await worker.onModuleDestroy();
    expect(transaction).not.toHaveBeenCalled();
    expect(directQuery).not.toHaveBeenCalled();
  });
  it('never claims concurrent work in one process', async () => {
    let release!: (rows: unknown) => void;
    queryResult.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const worker = service(); const first = worker.tick();
    await Promise.resolve(); await Promise.resolve();
    await worker.tick();
    expect(directQuery).toHaveBeenCalledTimes(1);
    release([{ data: null }]);
    queryResult.mockResolvedValueOnce([{ data: [] }]);
    queryResult.mockResolvedValueOnce([{ data: { queued: 0, running: 0, succeeded: 0, dead: 0 } }]);
    await first;
    expect(directQuery).toHaveBeenCalledTimes(3);
    expect(transaction).not.toHaveBeenCalled();
  });
  it('waits for active work before module teardown closes database dependencies', async () => {
    let release!: () => void;
    const worker = service();
    vi.spyOn(worker as unknown as { work: () => Promise<void> }, 'work').mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const first = worker.tick(); let destroyed = false;
    const closing = worker.onModuleDestroy().then(() => { destroyed = true; });
    await Promise.resolve(); expect(destroyed).toBe(false);
    release(); await first; await closing;
    expect(destroyed).toBe(true);
  });
  it.each([true, false])('commits the immutable validated snapshot when immediate raw cleanup succeeds=%s', async cleanupSucceeds => {
    const worker = service(); const bytes = Buffer.from('synthetic private video bytes');
    const job = { id: randomUUID(), lease: randomUUID(), userId: randomUUID(), videoId: randomUUID(), operationId: randomUUID(),
      rawKey: `${randomUUID()}/${randomUUID()}`, canonicalKey: `${randomUUID()}/${randomUUID()}`, mimeType: 'video/mp4', sizeBytes: bytes.length };
    queryResult.mockResolvedValueOnce([{ data: job }]).mockResolvedValueOnce([]);
    validateFile.mockImplementationOnce(async (path: string) => ({ path, mimeType: 'video/mp4', sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), durationSeconds: 2,
      sourceMimeType: 'video/mp4', sourceSizeBytes: bytes.length, sourceSha256: createHash('sha256').update(bytes).digest('hex'), sourceDurationSeconds: 2, transcoded: false }));
    const request = vi.spyOn(worker as unknown as { request: (path: string, init?: RequestInit) => Promise<Response> }, 'request');
    request.mockResolvedValueOnce(Response.json({ id: 'tutor-videos-private', public: false }));
    request.mockResolvedValueOnce(new Response(bytes));
    request.mockImplementationOnce(async (path, init) => {
      expect(path).toContain(job.canonicalKey); expect(path).not.toContain(job.rawKey);
      expect(new Headers(init?.headers).get('x-upsert')).toBe('false');
      if (!init?.body) throw new Error('Missing streamed upload body');
      const parts: Uint8Array[] = [];
      for await (const part of init.body as unknown as AsyncIterable<Uint8Array>) parts.push(part);
      expect(Buffer.concat(parts)).toEqual(bytes);
      return new Response('{}');
    });
    request.mockResolvedValueOnce(new Response(null, { headers: { etag: '"immutable-version"', 'content-length': String(bytes.length) } }));
    request.mockResolvedValueOnce(Response.json({ id: 'tutor-videos-private', public: false }));
    let committedBeforeCleanup = false;
    request.mockImplementationOnce(async () => {
      committedBeforeCleanup = query.mock.calls.length === 2 && query.mock.calls[1][0].join('').includes('tutor_video_processing_complete');
      return new Response('{}', { status: cleanupSucceeds ? 200 : 503 });
    });
    if (cleanupSucceeds) request.mockResolvedValueOnce(new Response(null, { status: 404 }));
    await worker.tick();
    expect(validateFile).toHaveBeenCalledTimes(1);
    expect(validateFile.mock.calls[0][3].deadline).toBeGreaterThan(Date.now() + 200_000);
    expect(validateFile.mock.calls[0][3].deadline).toBeLessThanOrEqual(Date.now() + 225_000);
    expect(query.mock.calls[1][3]).toContain('"storageEtag":"\\"immutable-version\\""');
    expect(request).toHaveBeenCalledTimes(cleanupSucceeds ? 7 : 6);
    expect(committedBeforeCleanup).toBe(true);
    const [deletePath, deleteRequest] = request.mock.calls[5];
    expect(deletePath).toBe('/storage/v1/object/tutor-videos-private');
    expect(deleteRequest?.method).toBe('DELETE');
    if (typeof deleteRequest?.body !== 'string') throw new Error('Missing raw deletion request body');
    expect(JSON.parse(deleteRequest.body)).toEqual({ prefixes: [job.rawKey] });
    if (cleanupSucceeds) expect(request.mock.calls[6][0]).toBe(`/storage/v1/object/tutor-videos-private/${job.rawKey}`);
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls.some(call => call[0].join('').includes('tutor_video_processing_failed'))).toBe(false);
    expect(executeMock.mock.calls.some(call => call[0].join('').includes('tutor_video_processing_failed'))).toBe(false);
  });
  it.each(['size mismatch', 'decoder rejection'])('persists a permanent validation failure through executeRaw for %s', async reason => {
    const worker = service();
    const bytes = Buffer.from('corrupt video');
    const job = { id: randomUUID(), lease: randomUUID(), userId: randomUUID(), videoId: randomUUID(), operationId: randomUUID(),
      rawKey: `${randomUUID()}/${randomUUID()}`, canonicalKey: `${randomUUID()}/${randomUUID()}`, mimeType: 'video/mp4', sizeBytes: reason === 'size mismatch' ? 1 : bytes.length };
    queryResult.mockResolvedValueOnce([{ data: job }]);
    validateFile.mockRejectedValueOnce(new UnprocessableEntityException({ code: 'VIDEO_CONTENT_INVALID' }));
    vi.spyOn(worker as unknown as { assertPrivateBucket: () => Promise<void> }, 'assertPrivateBucket').mockResolvedValue(undefined);
    const request = vi.spyOn(worker as unknown as { request: (path: string, init?: RequestInit) => Promise<Response> }, 'request')
      .mockResolvedValueOnce(new Response(bytes));
    await worker.tick();
    expect(validateFile).toHaveBeenCalledTimes(reason === 'size mismatch' ? 0 : 1);
    expect(request).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledTimes(1);
    const failed = executeMock.mock.calls.find(call => call[0].join('').includes('tutor_video_processing_failed'));
    expect(failed?.slice(1)).toEqual([job.id, job.lease, 'VIDEO_CONTENT_INVALID', false]);
  });
  it('uploads only the canonical MP4 and commits both original and canonical byte identities for MOV', async () => {
    const worker = service();
    const original = Buffer.from('synthetic mov bytes');
    const canonical = Buffer.from('independently validated synthetic mp4 bytes');
    const job = { id: randomUUID(), lease: randomUUID(), userId: randomUUID(), videoId: randomUUID(), operationId: randomUUID(),
      rawKey: `${randomUUID()}/${randomUUID()}`, canonicalKey: `${randomUUID()}/${randomUUID()}`, mimeType: 'video/quicktime', sizeBytes: original.length };
    queryResult.mockResolvedValueOnce([{ data: job }]).mockResolvedValueOnce([]);
    validateFile.mockImplementationOnce(async (path: string) => {
      const canonicalPath = join(dirname(path), 'canonical.mp4');
      await writeFile(canonicalPath, canonical);
      return { path: canonicalPath, mimeType: 'video/mp4', sizeBytes: canonical.length,
        sha256: createHash('sha256').update(canonical).digest('hex'), durationSeconds: 2,
        sourceMimeType: 'video/quicktime', sourceSizeBytes: original.length,
        sourceSha256: createHash('sha256').update(original).digest('hex'), sourceDurationSeconds: 2, transcoded: true };
    });
    vi.spyOn(worker as unknown as { assertPrivateBucket: () => Promise<void> }, 'assertPrivateBucket').mockResolvedValue(undefined);
    vi.spyOn(worker as unknown as { deleteObjectAndVerify: (key: string) => Promise<void> }, 'deleteObjectAndVerify').mockResolvedValue(undefined);
    const request = vi.spyOn(worker as unknown as { request: (path: string, init?: RequestInit) => Promise<Response> }, 'request')
      .mockResolvedValueOnce(new Response(original))
      .mockImplementationOnce(async (_path, init) => {
        expect(new Headers(init?.headers).get('content-type')).toBe('video/mp4');
        expect(new Headers(init?.headers).get('content-length')).toBe(String(canonical.length));
        if (!init?.body) throw new Error('Missing canonical upload body');
        const parts: Uint8Array[] = [];
        for await (const part of init.body as unknown as AsyncIterable<Uint8Array>) parts.push(part);
        expect(Buffer.concat(parts)).toEqual(canonical);
        return new Response('{}');
      })
      .mockResolvedValueOnce(new Response(null, { headers: { etag: '"canonical-version"', 'content-length': String(canonical.length) } }));
    await worker.tick();
    expect(request).toHaveBeenCalledTimes(3);
    const metadata = JSON.parse(query.mock.calls[1][3] as string);
    expect(metadata).toMatchObject({ mimeType: 'video/mp4', sizeBytes: canonical.length,
      sourceMimeType: 'video/quicktime', sourceSizeBytes: original.length, transcoded: true });
    expect(metadata.path).toBeUndefined();
    expect(metadata.sha256).not.toBe(metadata.sourceSha256);
  });
  it('completes verified orphan deletion through executeRaw without deserializing a void query result', async () => {
    const worker = service(); const key = `${randomUUID()}/${randomUUID()}`; const lease = randomUUID();
    queryResult.mockResolvedValueOnce([{ data: null }])
      .mockResolvedValueOnce([{ data: [{ key, lease }] }])
      .mockResolvedValueOnce([{ data: { queued: 0, running: 0, succeeded: 0, dead: 0 } }]);
    const removed = vi.spyOn(worker as unknown as { deleteObjectAndVerify: (key: string) => Promise<void> }, 'deleteObjectAndVerify').mockResolvedValue(undefined);
    await worker.tick();
    expect(removed).toHaveBeenCalledWith(key);
    const completed = executeMock.mock.calls.find(call => call[0].join('').includes('tutor_video_processing_cleanup_complete'));
    expect(directExecute).toHaveBeenCalledWith(...completed!);
    expect(completed?.slice(1)).toEqual([key, lease]);
    expect(query.mock.calls.some(call => call[0].join('').includes('tutor_video_processing_cleanup_complete'))).toBe(false);
  });
});
