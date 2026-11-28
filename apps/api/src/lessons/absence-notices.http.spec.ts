import { UnauthorizedException, ValidationPipe, type INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { RolesGuard } from '../auth/roles.guard.js';
import type { AuthenticatedRequest } from '../auth/supabase-auth.guard.js';
import { AbsenceNoticesController } from './absence-notices.controller.js';
import { AbsenceNoticesService } from './absence-notices.service.js';

// HTTP contract only: the service double does not prove ownership, DB transactions or idempotency.
describe('absence notice HTTP admission', () => {
  let app: INestApplication;
  const lessonId = randomUUID(), noticeId = randomUUID(), accountId = randomUUID();
  const base = `/lessons/${lessonId}/absence-notices`;
  const service = { list: vi.fn(), mutate: vi.fn() };
  const validReport = () => ({ operationId: randomUUID(), reasonCode: 'illness', note: 'Unable to attend', evidenceRefs: [randomUUID()] });
  const validRevision = () => ({ operationId: randomUUID(), expectedRevision: 1 });
  const post = (url: string, body: object, role = 'tutor') => request(app.getHttpServer()).post(url)
    .set('Authorization', 'Bearer unit-session').set('X-Test-Role', role).send(body);
  const get = (url: string, role = 'tutor') => request(app.getHttpServer()).get(url)
    .set('Authorization', 'Bearer unit-session').set('X-Test-Role', role);

  beforeAll(async () => {
    const module = await Test.createTestingModule({ controllers: [AbsenceNoticesController],
      providers: [{ provide: AbsenceNoticesService, useValue: service }] }).compile();
    app = module.createNestApplication();
    app.useGlobalGuards({ canActivate(context) {
      const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
      if (req.headers.authorization !== 'Bearer unit-session') throw new UnauthorizedException();
      req.auth = { userId: accountId, authUserId: accountId, sessionId: accountId,
        role: String(req.headers['x-test-role']) as 'learner' | 'tutor' | 'admin', expiresAt: Math.floor(Date.now() / 1000) + 60 };
      return true;
    } }, new RolesGuard(new Reflector()));
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.init();
  });
  beforeEach(() => { service.list.mockReset().mockResolvedValue({ notices: [] }); service.mutate.mockReset().mockResolvedValue({ id: noticeId }); });
  afterAll(async () => { await app?.close(); });

  it('requires authentication and participant roles before invoking the service', async () => {
    await request(app.getHttpServer()).get(base).expect(401);
    await request(app.getHttpServer()).post(base).send(validReport()).expect(401);
    for (const role of ['admin', 'super_admin']) {
      await get(base, role).expect(403);
      await post(base, validReport(), role).expect(403);
      await post(`${base}/${noticeId}/respond`, { ...validRevision(), agreed: true }, role).expect(403);
      await post(`${base}/${noticeId}/withdraw`, validRevision(), role).expect(403);
    }
    expect(service.list).not.toHaveBeenCalled(); expect(service.mutate).not.toHaveBeenCalled();
  });

  it.each(['learner', 'tutor'])('routes the %s actor with expected HTTP defaults and private cache', async role => {
    const actor = expect.objectContaining({ role, userId: accountId });
    const report = validReport(), response = { ...validRevision(), agreed: false }, withdrawal = validRevision();
    await get(base, role).expect(200).expect('Cache-Control', 'private, no-store');
    await post(base, report, role).expect(201).expect('Cache-Control', 'private, no-store');
    await post(`${base}/${noticeId}/respond`, response, role).expect(200).expect('Cache-Control', 'private, no-store');
    await post(`${base}/${noticeId}/withdraw`, withdrawal, role).expect(200).expect('Cache-Control', 'private, no-store');
    expect(service.list).toHaveBeenCalledExactlyOnceWith(actor, lessonId);
    expect(service.mutate).toHaveBeenNthCalledWith(1, actor, lessonId, 'report', null, report);
    expect(service.mutate).toHaveBeenNthCalledWith(2, actor, lessonId, 'respond', noticeId, response);
    expect(service.mutate).toHaveBeenNthCalledWith(3, actor, lessonId, 'withdraw', noticeId, withdrawal);
  });

  it.each([
    { operationId: 'invalid' }, { operationId: '00000000-0000-1000-8000-000000000000' },
    { reasonCode: '' }, { reasonCode: 'bad reason' }, { reasonCode: 'a'.repeat(65) },
    { note: null }, { note: 'a'.repeat(2001) }, { evidenceRefs: ['bad'] },
    { evidenceRefs: Array(11).fill(randomUUID()) }, { forgedStatus: 'verified' },
  ])('rejects invalid report fields before the service: %j', async changes => {
    await post(base, { ...validReport(), ...changes }).expect(400);
    expect(service.mutate).not.toHaveBeenCalled();
  });

  it('rejects duplicate evidence references', async () => {
    const evidence = randomUUID();
    await post(base, { ...validReport(), evidenceRefs: [evidence, evidence] }).expect(400);
    expect(service.mutate).not.toHaveBeenCalled();
  });

  it.each([
    { expectedRevision: 0 }, { expectedRevision: -1 }, { expectedRevision: 1.5 }, { expectedRevision: 2147483648 },
    { expectedRevision: '1' }, { expectedRevision: null }, { operationId: 'invalid' },
    { agreed: 'true' }, { agreed: null }, { noticeId: randomUUID() }, { decidedAt: '2030-01-01' },
  ])('rejects invalid response fields and forged path identity: %j', async changes => {
    await post(`${base}/${noticeId}/respond`, { ...validRevision(), agreed: true, ...changes }).expect(400);
    expect(service.mutate).not.toHaveBeenCalled();
  });

  it('rejects extra withdrawal fields and malformed path or query IDs before the service', async () => {
    await post(`${base}/${noticeId}/withdraw`, { ...validRevision(), noticeId: randomUUID() }).expect(400);
    await post(`${base}/bad-id/withdraw`, validRevision()).expect(400);
    await post(`/lessons/bad-id/absence-notices/${noticeId}/respond`, { ...validRevision(), agreed: true }).expect(400);
    await get(`${base}?ownerId=${randomUUID()}`).expect(400);
    expect(service.list).not.toHaveBeenCalled(); expect(service.mutate).not.toHaveBeenCalled();
  });
});
