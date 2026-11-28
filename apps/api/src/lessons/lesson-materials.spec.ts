import { UnauthorizedException, ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { createHash, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { RolesGuard } from '../auth/roles.guard.js';
import type { AuthenticatedRequest, AuthPrincipal } from '../auth/supabase-auth.guard.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { LessonMaterialsController } from './lesson-materials.controller.js';
import { LESSON_MATERIAL_MAX_BYTES, LessonMaterialsService, materialAttachment } from './lesson-materials.service.js';

const lessonId = randomUUID();
const materialId = randomUUID();
const actor = { userId: randomUUID(), authUserId: randomUUID(), sessionId: randomUUID(), role: 'tutor', expiresAt: 2000000000 } as AuthPrincipal;
const uploaded = Buffer.from([0, 255, 6, 51, 7]);
const sha256 = createHash('sha256').update(uploaded).digest('hex');
const input = { operationId: randomUUID(), kind: 'homework', originalName: 'Bài tập.zip' } as const;
const metadata = { id: materialId, kind: input.kind, originalName: input.originalName, sizeBytes: uploaded.length,
  readyAt: '2031-01-01T08:00:00Z', deadlineAt: '2031-01-01T09:00:00Z', onTime: true };
const objectKey = `${lessonId}/${materialId}`;

function storageFixture() {
  const command = vi.fn(async (action: string, _body?: object): Promise<unknown> => {
    if (action === 'intent') return { id: materialId, objectKey, readyAt: null };
    if (action === 'list') return { items: [{ ...metadata, objectKey, sha256 }] };
    if (action === 'download') return { ...metadata, objectKey, sha256 };
    return { ...metadata, objectKey, sha256 };
  });
  const tx = { $executeRaw: vi.fn(), $queryRaw: vi.fn(async (_parts: TemplateStringsArray, ...args: string[]) => {
    expect(args.slice(0, 3)).toEqual([actor.userId, actor.sessionId, lessonId]);
    return [{ data: await command(args[3], JSON.parse(args[4])) }];
  }) };
  const db = { $transaction: async (work: (value: typeof tx) => Promise<unknown>) => work(tx) } as unknown as PrismaService;
  const config = new ConfigService({ SUPABASE_URL: 'https://storage.invalid', SUPABASE_SERVICE_ROLE_KEY: 'test-secret' });
  const transport = vi.fn(async (url: URL, options: RequestInit) => {
    if (url.pathname.startsWith('/storage/v1/bucket/')) return Response.json({ id: 'lesson-materials-private', public: false });
    if (options.method === 'POST') return new Response(null, { status: 409 });
    return new Response(new Uint8Array(uploaded));
  });
  vi.stubGlobal('fetch', transport);
  return { service: new LessonMaterialsService(config, db), command, transport };
}

describe('private lesson material transport', () => {
  afterEach(() => vi.unstubAllGlobals());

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

describe('lesson material multipart HTTP and attachments', () => {
  let app: INestApplication;
  const path = `/lessons/${lessonId}/materials`;
  const materials = { upload: vi.fn(), list: vi.fn(), download: vi.fn() };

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
  });
  afterAll(async () => { await app?.close(); });

  const attach = (file: Buffer, role = 'tutor') => request(app.getHttpServer()).post(path).set('x-role', role)
    .field('operationId', input.operationId).field('kind', input.kind).field('originalName', input.originalName)
    .attach('file', file, { filename: 'uncategorized.exe', contentType: 'application/x-msdownload' });

  it('accepts opaque multipart without a type whitelist, enforces role and bounds', async () => {
    await attach(uploaded, 'learner').expect(403);
    await attach(Buffer.alloc(LESSON_MATERIAL_MAX_BYTES + 1)).expect(413);
    await attach(uploaded).expect(201).expect('Cache-Control', 'private, no-store');
    expect(materials.upload).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ role: 'tutor' }), lessonId, input, uploaded);
    await attach(Buffer.alloc(LESSON_MATERIAL_MAX_BYTES)).expect(201);
    expect(materials.upload.mock.calls[1].at(-1)).toHaveLength(LESSON_MATERIAL_MAX_BYTES);
  });

  it('serves only an inert attachment while retaining scoped list/download roles', async () => {
    await request(app.getHttpServer()).get(path).expect(401);
    await request(app.getHttpServer()).get(path).set('x-role', 'learner').expect(200);
    const response = await request(app.getHttpServer()).get(`${path}/${materialId}/download`).set('x-role', 'learner')
      .expect(200).expect('Content-Type', 'application/octet-stream').expect('X-Content-Type-Options', 'nosniff');
    expect(response.headers['content-disposition']).toMatch(/^attachment; filename="[^"]+"; filename\*=UTF-8''/u);
    expect(response.headers['content-disposition']).not.toMatch(/[\r\n/]/u);
    expect(response.body).toEqual(uploaded);
  });
});
