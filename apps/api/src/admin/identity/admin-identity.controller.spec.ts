import 'reflect-metadata';
import { ForbiddenException, UnauthorizedException, ValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminIdentityController } from './admin-identity.controller.js';
import { AdminIdentityService } from './admin-identity.service.js';
import { RolesGuard } from '../../auth/roles.guard.js';
import type { AuthPrincipal } from '../../auth/supabase-auth.guard.js';

const operationId = '10000000-0000-4000-8000-000000000004';
const assignmentId = '10000000-0000-4000-8000-000000000005';
const actor: AuthPrincipal = { userId: operationId, authUserId: operationId, sessionId: operationId, expiresAt: 2000000000, role: 'admin' };

describe('Admin blind-review HTTP boundary (auth and RPC doubles; no database)', () => {
  let app: INestApplication;
  let role: AuthPrincipal['role'] = 'admin';
  const service = { claimNext: vi.fn(), current: vi.fn(), readEvidence: vi.fn(), decide: vi.fn() };
  const get = (path: string) => request(app.getHttpServer()).get(`/api/admin/identity${path}`).set('Authorization', 'Bearer valid');
  const post = (path: string, body: object) => request(app.getHttpServer()).post(`/api/admin/identity${path}`).set('Authorization', 'Bearer valid').send(body);
  const body = () => ({ operationId, expectedAssignmentId: assignmentId, reason: '  All trusted evidence reviewed  ', evidenceReviewed: true });

  beforeAll(async () => {
    const module = await Test.createTestingModule({ controllers: [AdminIdentityController], providers: [{ provide: AdminIdentityService, useValue: service }] }).compile();
    app = module.createNestApplication(); app.setGlobalPrefix('api');
    app.useGlobalGuards({ canActivate(context) {
      const req = context.switchToHttp().getRequest();
      if (req.headers.authorization !== 'Bearer valid') throw new UnauthorizedException();
      req.auth = { ...actor, role }; return true;
    } }, new RolesGuard(new Reflector()));
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.init();
  });
  beforeEach(() => {
    role = 'admin'; vi.clearAllMocks();
    service.current.mockResolvedValue(null); service.claimNext.mockResolvedValue({ assignmentId });
    service.decide.mockResolvedValue({ status: 'verified', assignmentId });
    service.readEvidence.mockResolvedValue({ buffer: Buffer.from('private-image'), mimeType: 'image/jpeg' });
  });
  afterAll(async () => { await app?.close(); });

  it('requires authenticated Admin for both reads and decisions, including SuperAdmin', async () => {
    await request(app.getHttpServer()).get('/api/admin/identity/reviews/current').expect(401);
    for (const denied of ['learner', 'tutor', 'super_admin'] as const) {
      role = denied; await get('/reviews/current').expect(403); await post('/reviews/current/approve', body()).expect(403);
    }
    expect(service.current).not.toHaveBeenCalled(); expect(service.decide).not.toHaveBeenCalled();
  });

  it('retires every legacy browse, UUID detail and arbitrary decision route without calling the service', async () => {
    for (const path of ['', '/queue/next', `/${operationId}`, `/${operationId}/history`]) await get(path).expect(410);
    for (const decision of ['approve', 'reject']) await post(`/${operationId}/${decision}`, body()).expect(410);
    expect(service.current).not.toHaveBeenCalled(); expect(service.decide).not.toHaveBeenCalled();
  });

  it('rejects selection fields and query extras while retaining strict claim idempotency', async () => {
    await post('/reviews/claim-next', { operationId, userId: actor.userId }).expect(400);
    await post('/reviews/claim-next', { operationId: 'invalid' }).expect(400);
    await post('/reviews/claim-next?verificationId=choose', { operationId }).expect(400);
    await get('/reviews/current?userId=choose').expect(400);
    await post('/reviews/claim-next', { operationId }).expect(200).expect('Cache-Control', 'private, no-store');
    expect(service.claimNext).toHaveBeenCalledWith(actor, { operationId }, expect.any(String));
  });

  it.each([{ reason: '          short  ' }, { evidenceReviewed: false }, { evidenceReviewed: 'true' }, { expectedAssignmentId: undefined }, { userId: operationId }, { verified: true }])(
    'rejects unsafe approval body %j', async patch => { await post('/reviews/current/approve', { ...body(), ...patch }).expect(400); expect(service.decide).not.toHaveBeenCalled(); });

  it('trims reasons and permits an evidence-deficient rejection without bypassing assignment validation', async () => {
    await post('/reviews/current/approve', body()).expect(200);
    expect(service.decide).toHaveBeenLastCalledWith(actor, 'approve', { ...body(), reason: body().reason.trim() }, expect.any(String));
    await post('/reviews/current/reject', { ...body(), evidenceReviewed: false }).expect(200);
    expect(service.decide).toHaveBeenLastCalledWith(actor, 'reject', { ...body(), reason: body().reason.trim(), evidenceReviewed: false }, expect.any(String));
  });

  it('serves only assignment-bound image kinds as private binary and propagates authorization failures', async () => {
    await get('/reviews/current/evidence/raw_provider?expectedAssignmentId=' + assignmentId).expect(400);
    await get('/reviews/current/evidence/document_front').expect(400);
    await get('/reviews/current/evidence/document_front?expectedAssignmentId=' + assignmentId).expect(200)
      .expect('Cache-Control', 'private, no-store').expect('Content-Type', 'image/jpeg');
    expect(service.readEvidence).toHaveBeenCalledWith(actor, 'document_front', assignmentId);
    service.readEvidence.mockRejectedValueOnce(new ForbiddenException());
    await get('/reviews/current/evidence/nfc_portrait?expectedAssignmentId=' + assignmentId).expect(403);
  });
});
