import { BadRequestException, Logger, ServiceUnavailableException, UnauthorizedException, ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { createHash, randomUUID } from 'node:crypto';
import { get } from 'node:http';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { RolesGuard } from '../auth/roles.guard.js';
import type { AuthenticatedRequest, AuthPrincipal } from '../auth/supabase-auth.guard.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { LearningScanInput, SecurityScanGateService } from '../security/security-scan-gate.service.js';
import { LessonMaterialsController } from './lesson-materials.controller.js';
import { LESSON_MATERIAL_MAX_BYTES, LessonMaterialsService, materialAttachment } from './lesson-materials.service.js';

const lessonId = randomUUID();
const materialId = randomUUID();
const actor = { userId: randomUUID(), authUserId: randomUUID(), sessionId: randomUUID(), role: 'tutor', expiresAt: 2000000000 } as AuthPrincipal;
const learner = { ...actor, role: 'learner' } as AuthPrincipal;
const assignmentId = randomUUID();
const uploaded = Buffer.from([0, 255, 6, 51, 7]);
const sha256 = createHash('sha256').update(uploaded).digest('hex');
const input = { operationId: randomUUID(), kind: 'homework', originalName: 'Bài tập.zip' } as const;
const metadata = { id: materialId, kind: input.kind, originalName: input.originalName, sizeBytes: uploaded.length,
  readyAt: '2031-01-01T08:00:00Z', deadlineAt: '2031-01-01T09:00:00Z', onTime: true };
const objectKey = `${lessonId}/${materialId}`;

function storageFixture(homework = false, gate?: Pick<SecurityScanGateService, 'upload' | 'download' | 'scope'>) {
  const command = vi.fn(async (action: string, _body?: object): Promise<unknown> => {
    if (action === 'intent') return { id: materialId, objectKey, readyAt: null };
    if (action === 'list') return { items: [{ ...metadata, objectKey, sha256 }] };
    if (action === 'download') return { ...metadata, objectKey, sha256 };
    return { ...metadata, objectKey, sha256 };
  });
  const blocked = vi.fn(() => false);
  const tx = { $executeRaw: vi.fn(), $queryRaw: vi.fn(async (_parts: TemplateStringsArray, ...args: string[]) => {
    if (_parts.join('').includes('learning_file_is_blocked')) return [{ blocked: blocked() }];
    expect(args.slice(0, 3)).toEqual([actor.userId, actor.sessionId, lessonId]);
    if (homework) expect(args[3]).toBe(assignmentId);
    const index = homework ? 4 : 3;
    return [{ data: await command(args[index], JSON.parse(args[index + 1])) }];
  }) };
  const cleanup = vi.fn(async (_parts: TemplateStringsArray, ..._args: unknown[]): Promise<unknown[]> => []);
  const db = { $transaction: async (work: (value: typeof tx) => Promise<unknown>) => work(tx), $queryRaw: cleanup } as unknown as PrismaService;
  const config = new ConfigService({ SUPABASE_URL: 'https://storage.invalid', SUPABASE_SERVICE_ROLE_KEY: 'test-secret' });
  const transport = vi.fn(async (url: URL, options: RequestInit) => {
    if (url.pathname.startsWith('/storage/v1/bucket/')) return Response.json({ id: 'lesson-materials-private', public: false });
    if (options.method === 'POST') return new Response(null, { status: 409 });
    return new Response(new Uint8Array(uploaded));
  });
  vi.stubGlobal('fetch', transport);
  return { service: new LessonMaterialsService(config, db, gate as SecurityScanGateService | undefined), command, transport, cleanup, blocked };
}

describe('isolated learning file gate at the business boundary', () => {
  afterEach(() => vi.unstubAllGlobals());
  const storageObjectId=randomUUID(), storageVersion=randomUUID();
  const reference={...metadata,id:materialId,objectKey,storageObjectId,storageVersion,sha256,contentRevision:2};
  function securityFixture() {
    const check=vi.fn(async()=>{});
    const inspect=vi.fn(async (operation: LearningScanInput)=>{
      const signal=new AbortController().signal;
      expect(operation.object).toEqual({fileId:materialId,storageKey:objectKey,
        objectVersion:JSON.stringify([storageObjectId,storageVersion]),sizeBytes:uploaded.length,sha256});
      expect(await operation.verify(signal)).toBe(true);
      expect(await operation.read(signal)).toEqual(uploaded);
      return {check: async () => { expect(await operation.verify(signal)).toBe(true); await check(); }};
    });
    return {scope:vi.fn(async()=>true),upload:inspect,download:inspect,check};
  }

  it('checks the persisted object then the durable block fence immediately before material READY',async()=>{
    const gate=securityFixture(), f=storageFixture(false,gate);
    f.command.mockImplementation(async action=>action==='intent'
      ? {id:materialId,objectKey,readyAt:null,storageObjectId,storageVersion} : metadata);
    await expect(f.service.upload(actor,lessonId,input,uploaded)).resolves.toMatchObject({id:materialId});
    expect(gate.upload).toHaveBeenCalledTimes(1);
    expect(gate.check.mock.invocationCallOrder[0]).toBeLessThan(f.blocked.mock.invocationCallOrder[0]);
    expect(f.blocked.mock.invocationCallOrder[0]).toBeLessThan(f.command.mock.invocationCallOrder.at(-1)!);
    expect(f.command.mock.calls.at(-1)).toEqual(['complete',{operationId:input.operationId,storageObjectId,storageVersion}]);
    f.blocked.mockReturnValue(true);
    f.command.mockClear();
    await expect(f.service.upload(actor,lessonId,input,uploaded)).rejects.toMatchObject({status:503});
    expect(f.command.mock.calls.some(([action])=>action==='complete')).toBe(false);
  });

  it('keeps final delivery behind the durable Tutor lock, current revision and final gate check',async()=>{
    const gate=securityFixture(),f=storageFixture(true,gate);
    f.command.mockResolvedValue(reference);
    gate.check.mockRejectedValueOnce(new Error('scanner generation changed'));
    await expect(f.service.downloadHomework(actor,lessonId,assignmentId,materialId)).rejects.toThrow('generation changed');
    expect(f.command.mock.calls.map(([action])=>action)).toEqual(['download','download-check','download-check']);
    expect(f.command.mock.invocationCallOrder[0]).toBeLessThan(gate.download.mock.invocationCallOrder[0]);
    expect(f.command.mock.invocationCallOrder.at(-1)!).toBeLessThan(gate.check.mock.invocationCallOrder[0]);
  });

  it('passes the caller signal to the upload gate and does not complete a disconnected upload', async () => {
    const gate = securityFixture(), f = storageFixture(false, gate);
    const client = new AbortController();
    f.command.mockResolvedValue({ id: materialId, objectKey, readyAt: null, storageObjectId, storageVersion });
    gate.upload.mockImplementationOnce(async operation => {
      expect(operation.signal).toBe(client.signal);
      client.abort();
      return { check: async () => {} };
    });
    await expect(f.service.upload(actor, lessonId, input, uploaded, client.signal)).rejects.toMatchObject({ status: 503 });
    expect(f.command.mock.calls.map(([action]) => action)).toEqual(['intent']);
  });

  it('fails closed before scan for unauthorized lesson roles and missing Storage identity',async()=>{
    const gate=securityFixture(),f=storageFixture(false,gate);
    f.command.mockRejectedValueOnce({code:'LM002'});
    await expect(f.service.download(actor,lessonId,materialId)).rejects.toMatchObject({status:403});
    f.command.mockResolvedValueOnce({...reference,storageVersion:null});
    await expect(f.service.download(actor,lessonId,materialId)).rejects.toMatchObject({status:503});
    expect(gate.download).not.toHaveBeenCalled();
    expect(f.transport).not.toHaveBeenCalled();
  });

  it('checks upload scope before opening the Storage bucket or reserving an intent',async()=>{
    const gate=securityFixture(), f=storageFixture(false,gate);
    gate.scope.mockRejectedValueOnce(new ServiceUnavailableException());
    await expect(f.service.upload(actor,lessonId,input,uploaded)).rejects.toMatchObject({status:503});
    expect(gate.scope).toHaveBeenCalledWith(lessonId,actor.userId,'upload');
    expect(f.command).not.toHaveBeenCalled();
    expect(f.transport).not.toHaveBeenCalled();
  });

  it('queues only terminal upload rejections and keeps temporary scanner failure retryable',async()=>{
    for (const homework of [false,true]) {
      const gate=securityFixture(), f=storageFixture(homework,gate);
      const observed={id:materialId,objectKey,storageObjectId,storageVersion,readyAt:null};
      f.command.mockResolvedValue(observed);
      const perform=()=>homework
        ? f.service.submitHomework(learner,lessonId,assignmentId,input,uploaded)
        : f.service.upload(actor,lessonId,input,uploaded);
      for (const code of ['FILE_SCAN_INFECTED','FILE_SCAN_UNSCANNABLE','FILE_SCAN_LIMIT_EXCEEDED']) {
        gate.upload.mockRejectedValueOnce(new BadRequestException({code}));
        await expect(perform()).rejects.toMatchObject({status:400});
        expect(f.command.mock.calls.at(-1)).toEqual(['discard',expect.objectContaining({storageObjectId,storageVersion})]);
        f.command.mockClear();
      }
      gate.upload.mockRejectedValueOnce(new ServiceUnavailableException());
      await expect(perform()).rejects.toMatchObject({status:503});
      expect(f.command.mock.calls.map(([action])=>action)).toEqual(['intent']);
    }
  });

  it('passes an ordinary homework attachment through the gated HTTP route only when final authorization succeeds',async()=>{
    const gate=securityFixture(), f=storageFixture(true,gate);
    f.command.mockResolvedValue(reference);
    const module=await Test.createTestingModule({controllers:[LessonMaterialsController],
      providers:[{provide:LessonMaterialsService,useValue:f.service}]}).compile();
    const app=module.createNestApplication();
    app.useGlobalGuards({canActivate(context) {
      context.switchToHttp().getRequest<AuthenticatedRequest>().auth=actor;
      return true;
    }},new RolesGuard(new Reflector()));
    await app.init();
    try {
      const path=`/lessons/${lessonId}/materials/${assignmentId}/submissions/${materialId}/download`;
      const good=await request(app.getHttpServer()).get(path).expect(200).expect('X-Content-Type-Options','nosniff');
      expect(good.body).toEqual(uploaded);
      gate.check.mockRejectedValueOnce(new ServiceUnavailableException());
      await request(app.getHttpServer()).get(path).expect(503).expect('Content-Type',/json/);
      expect(gate.download).toHaveBeenCalledTimes(2);
    } finally {await app.close();}
  });

  it('cancels an in-flight homework scan on client disconnect after recording the Tutor request lock', async () => {
    const gate = securityFixture(), f = storageFixture(true, gate);
    f.command.mockResolvedValue(reference);
    const started = Promise.withResolvers<AbortSignal | undefined>();
    const cancelled = Promise.withResolvers<void>();
    gate.download.mockImplementationOnce(async operation => {
      started.resolve(operation.signal);
      if (!operation.signal) throw new ServiceUnavailableException();
      await new Promise<void>(resolve => operation.signal!.addEventListener('abort', () => resolve(), { once: true }));
      cancelled.resolve();
      throw new ServiceUnavailableException();
    });
    const module = await Test.createTestingModule({ controllers: [LessonMaterialsController],
      providers: [{ provide: LessonMaterialsService, useValue: f.service }] }).compile();
    const app = module.createNestApplication();
    app.useGlobalGuards({ canActivate(context) {
      context.switchToHttp().getRequest<AuthenticatedRequest>().auth = actor;
      return true;
    } }, new RolesGuard(new Reflector()));
    await app.listen(0, '127.0.0.1');
    const path = `/lessons/${lessonId}/materials/${assignmentId}/submissions/${materialId}/download`;
    const client = get(new URL(path, await app.getUrl()));
    client.on('error', () => {});
    try {
      const signal = await started.promise;
      expect(signal).toBeInstanceOf(AbortSignal);
      expect(signal?.aborted).toBe(false);
      expect(f.command.mock.calls.map(([action]) => action)).toEqual(['download']);
      client.destroy();
      await cancelled.promise;
      expect(signal?.aborted).toBe(true);
      expect(f.command.mock.calls.map(([action]) => action)).toEqual(['download']);
      expect(f.transport).not.toHaveBeenCalled();
    } finally {
      client.destroy();
      await app.close();
    }
  });

  it('serves the original verified homework bytes and refuses a recovered Storage identity that changes before delivery',async()=>{
    const gate=securityFixture(), f=storageFixture(true,gate);
    f.command.mockResolvedValue(reference);
    await expect(f.service.downloadHomework(actor,lessonId,assignmentId,materialId))
      .resolves.toMatchObject({bytes:uploaded});
    expect(f.command.mock.calls.map(([action])=>action)).toEqual(['download','download-check','download-check']);

    f.command.mockClear();
    f.command.mockResolvedValueOnce(reference).mockResolvedValueOnce(reference)
      .mockResolvedValueOnce({...reference,storageVersion:randomUUID()});
    await expect(f.service.downloadHomework(actor,lessonId,assignmentId,materialId))
      .rejects.toMatchObject({status:409});
  });

  it('refuses historical homework when the candidate bytes do not match the recorded hash',async()=>{
    const gate=securityFixture(), f=storageFixture(true,gate);
    f.command.mockResolvedValue(reference);
    f.transport.mockImplementation(async url=>url.pathname.startsWith('/storage/v1/bucket/')
      ? Response.json({id:'lesson-materials-private',public:false})
      : new Response(new Uint8Array(uploaded.length)));
    await expect(f.service.downloadHomework(actor,lessonId,assignmentId,materialId))
      .rejects.toMatchObject({status:503});
    expect(gate.check).not.toHaveBeenCalled();
  });
});

describe('private lesson material transport', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('retries only the material list when the transaction expires', async () => {
    const h = storageFixture();
    const expired = Object.assign(new Error('Transaction expired'), { code: 'P2028' });
    h.command.mockRejectedValueOnce(expired);
    await expect(h.service.list(actor, lessonId)).resolves.toEqual({ items: [metadata] });
    h.command.mockRejectedValueOnce(expired);
    await expect(h.service.upload(actor, lessonId, input, uploaded)).rejects.toBe(expired);
    expect(h.command.mock.calls.map(([action]) => action)).toEqual(['list', 'list', 'intent']);
    expect(h.transport).not.toHaveBeenCalled();
  });

  it('recovers a duplicate only after a verified private read and strips storage fields', async () => {
    const h = storageFixture();
    await expect(h.service.upload(actor, lessonId, input, uploaded)).resolves.toEqual(metadata);
    expect(h.command.mock.calls).toEqual([
      ['intent', { ...input, sizeBytes: uploaded.length, sha256 }], ['complete', { operationId: input.operationId }],
    ]);
    const [url, options] = h.transport.mock.calls[1];
    expect(url.pathname).toBe(`/storage/v1/object/lesson-materials-private/${objectKey}`);
    expect(options.method).toBe('POST');
    expect(new Headers(options.headers).get('x-upsert')).toBe('false');
    expect(new Headers(options.headers).get('Content-Type')).toBe('application/octet-stream');
    expect(Buffer.from(options.body as Uint8Array)).toEqual(uploaded);
    await expect(h.service.list(actor, lessonId)).resolves.toEqual({ items: [metadata] });
  });

  it('rejects a different stored hash without completing an upload', async () => {
    const h = storageFixture();
    h.transport.mockImplementation(async url => url.pathname.startsWith('/storage/v1/bucket/')
      ? Response.json({ id: 'lesson-materials-private', public: false }) : new Response(new Uint8Array(uploaded.length)));
    await expect(h.service.upload(actor, lessonId, input, uploaded)).rejects.toMatchObject({ status: 503 });
    expect(h.command.mock.calls.map(call => call[0])).toEqual(['intent']);
  });

  it('returns the committed snapshot on exact replay without uploading again', async () => {
    const h = storageFixture();
    h.command.mockResolvedValueOnce({ id: materialId, objectKey, readyAt: metadata.readyAt });
    await expect(h.service.upload(actor, lessonId, input, uploaded)).resolves.toEqual(metadata);
    expect(h.transport).not.toHaveBeenCalled();
  });

  it('checks current authorization again before returning verified bytes', async () => {
    const h = storageFixture();
    h.command.mockResolvedValueOnce({ ...metadata, objectKey, sha256 }).mockRejectedValueOnce({ code: 'LM002' });
    await expect(h.service.download(actor, lessonId, materialId)).rejects.toMatchObject({ status: 403 });
    expect(h.command.mock.calls).toEqual([['download', { materialId }], ['download', { materialId }]]);
  });
});

describe('versioned homework Storage boundary', () => {
  const operationId = randomUUID();
  const uploadInput = { operationId, originalName: 'Bài làm.txt' };
  const intentId = randomUUID();
  const storageObjectId = randomUUID();
  const storageVersion = randomUUID();
  const proof = { operationId, storageObjectId, storageVersion };
  const objectKey = `${lessonId}/homework-submissions/${intentId}`;
  const observed = { id: intentId, objectKey, storageObjectId, storageVersion };
  const replacement = { ...uploadInput, expectedRevision: 1 };
  const reference = { ...observed, id: materialId, contentRevision: 2, sha256,
    sizeBytes: uploaded.length, originalName: uploadInput.originalName };
  const receipt = { id: materialId, contentRevision: 2, grade: null };
  afterEach(() => vi.unstubAllGlobals());

  it('captures a replacement intent then completes the verified version under the same operation', async () => {
    const h = storageFixture(true);
    h.command.mockResolvedValueOnce({ id: intentId, objectKey, allowUpload: true }).mockResolvedValueOnce(observed)
      .mockResolvedValueOnce(receipt);
    await expect(h.service.replaceHomework(learner, lessonId, assignmentId, materialId, replacement, uploaded)).resolves.toEqual(receipt);
    const plan = { ...replacement, submissionId: materialId, sizeBytes: uploaded.length, sha256, storageProtocol: 2 };
    expect(h.command.mock.calls).toEqual([
      ['replace-intent', plan],
      ['replace-intent', { ...plan, uploadOutcomeUnknown: true }],
      ['complete', { ...proof, storageProtocol: 2 }],
    ]);
    expect(h.transport.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1);
    await h.service.onModuleDestroy();
    expect(h.cleanup).toHaveBeenCalledTimes(1);
  });

  it('skips Storage if the operation is already committed and waits when another writer holds the lease', async () => {
    const h = storageFixture(true);
    h.command.mockResolvedValueOnce({ id: intentId, objectKey, allowUpload: false });
    await expect(h.service.submitHomework(learner, lessonId, assignmentId, uploadInput, uploaded)).rejects.toMatchObject({ status: 503 });
    expect(h.command.mock.calls.map(([action]) => action)).toEqual(['intent']);

    h.command.mockResolvedValueOnce({ id: intentId, objectKey, readyAt: metadata.readyAt }).mockResolvedValueOnce(receipt);
    await expect(h.service.submitHomework(learner, lessonId, assignmentId, uploadInput, uploaded)).resolves.toEqual(receipt);
    expect(h.transport).not.toHaveBeenCalled();
  });

  it('discards a definitively mismatched persisted file without promoting it', async () => {
    const h = storageFixture(true);
    h.command.mockResolvedValueOnce(observed)
      .mockResolvedValueOnce({ rejected: true, reason: 'verification', intentId });
    h.transport.mockImplementation(async url => url.pathname.startsWith('/storage/v1/bucket/')
      ? Response.json({ id: 'lesson-materials-private', public: false }) : new Response(new Uint8Array(uploaded.length)));
    await expect(h.service.replaceHomework(learner, lessonId, assignmentId, materialId, replacement, uploaded))
      .rejects.toMatchObject({ status: 409, response: { code: 'HOMEWORK_UPLOAD_VERIFICATION_FAILED' } });
    expect(h.command.mock.calls.slice(1)).toEqual([['discard', { ...proof, storageProtocol: 2 }]]);
    await h.service.onModuleDestroy();
    expect(h.cleanup.mock.calls[0][1]).toBe(intentId);
  });

  it('returns the committed Storage deadline rejection and schedules the matching intent cleanup', async () => {
    const h = storageFixture(true);
    h.command.mockResolvedValueOnce({ rejected: true, reason: 'deadline', intentId });
    await expect(h.service.submitHomework(learner, lessonId, assignmentId, uploadInput, uploaded))
      .rejects.toMatchObject({ status: 409, response: { code: 'HOMEWORK_SUBMISSION_CLOSED' } });
    await h.service.onModuleDestroy();
    expect(h.cleanup.mock.calls[0][1]).toBe(intentId);
    expect(h.transport).not.toHaveBeenCalled();
  });

  it('keeps observed uploads private and retryable when verification is interrupted', async () => {
    const h = storageFixture(true);
    h.command.mockResolvedValueOnce(observed);
    h.transport.mockImplementation(async url => url.pathname.startsWith('/storage/v1/bucket/')
      ? Response.json({ id: 'lesson-materials-private', public: false }) : new Response(null, { status: 503 }));
    await expect(h.service.replaceHomework(learner, lessonId, assignmentId, materialId, replacement, uploaded))
      .rejects.toMatchObject({ status: 503 });
    expect(h.command.mock.calls.map(([action]) => action)).toEqual(['replace-intent']);
    expect(h.cleanup).not.toHaveBeenCalled();
  });

  it('passes authoritative submission permission through even on an empty page', async () => {
    const h = storageFixture(true);
    const submissionState = { canSubmit: true, kind: 'resubmission', awaitingGrade: false };
    h.command.mockResolvedValueOnce({ items: [], submissionState });
    await expect(h.service.listHomework(learner, lessonId, assignmentId, 3, 5)).resolves.toEqual({
      items: [], page: 3, limit: 5, hasMore: false, submissionState,
    });
    expect(h.command.mock.calls).toEqual([['list', { limit: 6, offset: 10, storageProtocol: 2 }]]);
  });

  it('invokes the download command before Storage I/O and uses a read-only post-I/O version check', async () => {
    const h = storageFixture(true);
    h.command.mockResolvedValueOnce(reference).mockResolvedValueOnce(reference);
    await expect(h.service.downloadHomework(actor, lessonId, assignmentId, materialId)).resolves.toMatchObject({ bytes: uploaded });
    expect(h.command.mock.invocationCallOrder[0]).toBeLessThan(h.transport.mock.invocationCallOrder[0]);
    expect(h.command.mock.invocationCallOrder[1]).toBeGreaterThan(h.transport.mock.invocationCallOrder.at(-1)!);
    expect(h.command.mock.calls).toEqual([
      ['download', { materialId, storageProtocol: 2 }],
      ['download-check', { submissionId: materialId, contentRevision: 2, storageProtocol: 2 }],
    ]);
  });

  it('does not return bytes on Storage failure or a changed version', async () => {
    const h = storageFixture(true);
    h.command.mockResolvedValueOnce(reference).mockResolvedValueOnce({ ...reference, contentRevision: 3 });
    await expect(h.service.downloadHomework(actor, lessonId, assignmentId, materialId))
      .rejects.toMatchObject({ status: 409, response: { code: 'HOMEWORK_SUBMISSION_CONFLICT' } });
    h.transport.mockResolvedValueOnce(new Response(null, { status: 503 }));
    h.command.mockClear().mockResolvedValueOnce(reference);
    await expect(h.service.downloadHomework(actor, lessonId, assignmentId, materialId)).rejects.toMatchObject({ status: 503 });
    expect(h.command.mock.calls.map(([action]) => action)).toEqual(['download']);
  });

  it('acknowledges cleanup only after verification of Storage absence', async () => {
    const h = storageFixture(true);
    const cleanupId = randomUUID();
    h.command.mockResolvedValueOnce({ id: materialId, deletedAt: metadata.readyAt });
    h.cleanup.mockResolvedValueOnce([{ id: cleanupId, object_key: objectKey }]).mockResolvedValueOnce([{ acknowledged: true }]);
    h.transport.mockImplementation(async (url, options) => {
      if (url.pathname.startsWith('/storage/v1/bucket/')) return Response.json({ id: 'lesson-materials-private', public: false });
      if (options.method === 'DELETE') return new Response(null, { status: 200 });
      return new Response(null, { status: 404 });
    });
    await h.service.deleteHomework(learner, lessonId, assignmentId, materialId, { operationId, expectedRevision: 2 });
    await h.service.onModuleDestroy();
    expect(h.cleanup.mock.calls[1].slice(1)).toEqual([cleanupId, objectKey]);
    expect(h.cleanup.mock.invocationCallOrder[1]).toBeGreaterThan(h.transport.mock.invocationCallOrder.at(-1)!);
  });

  it('warns about overdue cleanup on a periodic worker pass', async () => {
    const h = storageFixture(true);
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    h.cleanup.mockResolvedValueOnce([]).mockResolvedValueOnce([{ overdue: true }]);
    vi.useFakeTimers();
    try {
      h.service.onModuleInit();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(h.cleanup.mock.calls[1][0].join('')).toContain('homework_storage_cleanup_overdue()');
      expect(warn).toHaveBeenCalledWith('Homework Storage cleanup has unresolved files older than six minutes');
    } finally {
      await h.service.onModuleDestroy();
      vi.useRealTimers();
      warn.mockRestore();
    }
  });
});

describe('lesson material multipart HTTP and attachments', () => {
  let app: INestApplication;
  const path = `/lessons/${lessonId}/materials`;
  const submissionPath = `${path}/${assignmentId}/submissions/${materialId}`;
  const materials = { upload: vi.fn(), list: vi.fn(), download: vi.fn(), downloadHomework: vi.fn(), submitHomework: vi.fn(),
    replaceHomework: vi.fn(), deleteHomework: vi.fn(), saveHomeworkGrade: vi.fn() };

  beforeAll(async () => {
    const module = await Test.createTestingModule({ controllers: [LessonMaterialsController],
      providers: [{ provide: LessonMaterialsService, useValue: materials }] }).compile();
    app = module.createNestApplication();
    app.useGlobalGuards({ canActivate(context) {
      const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
      const role = req.headers['x-role'];
      if (!role) throw new UnauthorizedException();
      req.auth = { ...actor, role: role as AuthPrincipal['role'] };
      return true;
    } }, new RolesGuard(new Reflector()));
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.init();
    materials.upload.mockResolvedValue(metadata);
    materials.list.mockResolvedValue({ items: [metadata] });
    materials.download.mockResolvedValue({ bytes: uploaded, disposition: materialAttachment('Bài tập\r\n/x.zip') });
    materials.downloadHomework.mockResolvedValue({ bytes: uploaded, disposition: materialAttachment('Bài làm.txt') });
    materials.submitHomework.mockResolvedValue({ id: materialId });
    materials.replaceHomework.mockResolvedValue({ id: materialId, contentRevision: 2 });
    materials.deleteHomework.mockResolvedValue({ id: materialId, deletedAt: metadata.readyAt });
    materials.saveHomeworkGrade.mockResolvedValue({ score: 0 });
  });
  afterAll(async () => { await app?.close(); });

  const attach = (file: Buffer, role = 'tutor') => request(app.getHttpServer()).post(path).set('x-role', role)
    .field('operationId', input.operationId).field('kind', input.kind).field('originalName', input.originalName)
    .attach('file', file, { filename: 'uncategorized.exe', contentType: 'application/x-msdownload' });

  it('accepts opaque multipart without a type whitelist, enforces role and bounds', async () => {
    await attach(uploaded, 'learner').expect(403);
    await attach(Buffer.alloc(LESSON_MATERIAL_MAX_BYTES + 1)).expect(413);
    await attach(uploaded).expect(201).expect('Cache-Control', 'private, no-store');
    expect(materials.upload).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ role: 'tutor' }), lessonId, input, uploaded, expect.any(AbortSignal));
    await attach(Buffer.alloc(LESSON_MATERIAL_MAX_BYTES)).expect(201);
    expect(materials.upload.mock.calls[1].at(-2)).toHaveLength(LESSON_MATERIAL_MAX_BYTES);
  });

  it('serves only an inert attachment while retaining scoped list/download roles', async () => {
    await request(app.getHttpServer()).get(path).expect(401);
    await request(app.getHttpServer()).get(path).set('x-role', 'learner').expect(200);
    const response = await request(app.getHttpServer()).get(`${path}/${materialId}/download`).set('x-role', 'learner')
      .expect(200).expect('Content-Type', 'application/octet-stream').expect('X-Content-Type-Options', 'nosniff');
    expect(response.headers['content-disposition']).toMatch(/^attachment; filename="[^"]+"; filename\*=UTF-8''/u);
    expect(response.headers['content-disposition']).not.toMatch(/[\r\n/]/u);
    expect(response.body).toEqual(uploaded);
    expect(materials.download).toHaveBeenCalledWith(expect.objectContaining({ role: 'learner' }), lessonId, materialId, expect.any(AbortSignal));
  });

  it('passes a live disconnect signal when the Learner submits homework', async () => {
    await request(app.getHttpServer()).post(`${path}/${assignmentId}/submissions`).set('x-role', 'learner')
      .field('operationId', input.operationId).field('originalName', input.originalName)
      .attach('file', uploaded, { filename: 'work.zip' }).expect(201);
    expect(materials.submitHomework).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ role: 'learner' }), lessonId,
      assignmentId, { operationId: input.operationId, originalName: input.originalName }, uploaded, expect.any(AbortSignal));
    expect(materials.submitHomework.mock.calls[0].at(-1).aborted).toBe(false);
  });

  it('routes Learner file replacement and deletion with an exact content revision', async () => {
    const replace = (role: string, revision: string) => request(app.getHttpServer()).patch(submissionPath).set('x-role', role)
      .field('operationId', input.operationId).field('originalName', input.originalName).field('expectedRevision', revision)
      .attach('file', uploaded, { filename: 'work.zip' });
    await replace('tutor', '1').expect(403);
    await replace('learner', '1.5').expect(400);
    await replace('learner', '1').expect(200).expect({ id: materialId, contentRevision: 2 });
    const mutation = { operationId: input.operationId, expectedRevision: 1 };
    expect(materials.replaceHomework).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ role: 'learner' }), lessonId,
      assignmentId, materialId, { ...mutation, originalName: input.originalName }, uploaded, expect.any(AbortSignal));
    await request(app.getHttpServer()).delete(submissionPath).set('x-role', 'learner')
      .send({ ...mutation, expectedRevision: '1' }).expect(400);
    await request(app.getHttpServer()).delete(submissionPath).set('x-role', 'learner').send(mutation).expect(200);
    expect(materials.deleteHomework).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ role: 'learner' }), lessonId,
      assignmentId, materialId, mutation);
  });

  it('accepts explicit attachment downloads and skips HEAD or prefetch without invoking the download command', async () => {
    const url = `${submissionPath}/download`;
    await request(app.getHttpServer()).head(url).set('x-role', 'tutor').expect(405);
    await request(app.getHttpServer()).get(url).set('x-role', 'tutor').set('sec-purpose', 'prefetch;prerender').expect(405);
    expect(materials.downloadHomework).not.toHaveBeenCalled();
    await request(app.getHttpServer()).get(url).set('x-role', 'tutor').expect(200).expect('Content-Type', 'application/octet-stream');
    expect(materials.downloadHomework).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ role: 'tutor' }), lessonId,
      assignmentId, materialId, expect.any(AbortSignal));
  });

  it('passes a score of zero and leaves downloadable content revision under database control', async () => {
    const grade = { operationId: input.operationId, expectedRevision: 0, score: 0, feedback: 'Hãy sửa bước cuối.' };
    await request(app.getHttpServer()).post(`${submissionPath}/grade`).set('x-role', 'tutor')
      .send({ ...grade, contentRevision: 2 }).expect(400);
    await request(app.getHttpServer()).post(`${submissionPath}/grade`).set('x-role', 'tutor').send(grade).expect(200).expect({ score: 0 });
    expect(materials.saveHomeworkGrade).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ role: 'tutor' }), lessonId,
      assignmentId, materialId, grade);
  });
});
