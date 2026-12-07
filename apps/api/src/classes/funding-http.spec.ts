import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { IdentityVerificationGuard } from '../authorization/identity-verification.guard.js';
import { AuthAdmissionGuard } from '../auth/auth-admission.guard.js';
import { CsrfGuard } from '../auth/csrf.guard.js';
import { CsrfService } from '../auth/csrf.service.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ClassesController } from './classes.controller.js';
import { ClassesService } from './classes.service.js';

const learnerId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const requestId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const operationId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const sessionId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

describe('tuition funding HTTP authorization and payload', () => {
  let app: INestApplication;
  let pair: { nonce: string; token: string };
  let identityStatus = 'verified';
  const hits = new Map<string, number>();
  const funding = { requestId, fundingStatus: 'reserved', amountMinor: '440000', currency: 'VND', sessionCount: 2,
    expiresAt: '2030-10-15T10:00:00.000Z' };
  const service = { fundPendingRequest: vi.fn().mockResolvedValue(funding), acceptApplication: vi.fn(), acceptOffer: vi.fn() };

  beforeAll(async () => {
    const prisma = { public_users: { findUnique: vi.fn(async () => ({ role: 'learner', status: 'active', identity_verification_status: identityStatus })) } };
    const config = new ConfigService({ FRONTEND_URL: 'http://localhost:5173', CSRF_HMAC_KEY: Buffer.alloc(32, 7).toString('base64url'),
      CHAT_V2_ENABLED: 'true' });
    const csrf = new CsrfService(config);
    const admission = new AuthAdmissionGuard([{ ttl: 60000, limit: 120 }], { increment: async (key, _ttl, limit) => {
      const totalHits = (hits.get(key) ?? 0) + 1;
      hits.set(key, totalHits);
      return { totalHits, timeToExpire: 60, isBlocked: totalHits > limit, timeToBlockExpire: 60 };
    } }, new Reflector(), config);
    await admission.onModuleInit();
    pair = csrf.issue({ kind: 'authenticated', sessionId });
    const module = await Test.createTestingModule({ controllers: [ClassesController], providers: [
      { provide: ClassesService, useValue: service }, { provide: PrismaService, useValue: prisma }, { provide: ConfigService, useValue: config },
      { provide: IdentityVerificationGuard, useValue: new IdentityVerificationGuard(prisma as unknown as PrismaService) },
    ] }).overrideGuard(IdentityVerificationGuard).useValue(new IdentityVerificationGuard(prisma as unknown as PrismaService)).compile();
    app = module.createNestApplication();
    app.use(cookieParser());
    app.use((req: { headers: Record<string, string>; auth?: unknown }, _res: unknown, next: () => void) => {
      if (req.headers['x-test-role']) req.auth = { userId: learnerId, role: req.headers['x-test-role'], sessionId, authTransport: 'cookie' };
      next();
    });
    app.useGlobalGuards(new RolesGuard(new Reflector()), new CsrfGuard(config, csrf), admission);
    await app.init();
  });
  beforeEach(() => { vi.clearAllMocks(); hits.clear(); identityStatus = 'verified'; });
  afterAll(async () => { await app?.close(); });

  function post(path = `/requests/${requestId}/fund`, role = 'learner') {
    return request(app.getHttpServer()).post(path).set('x-test-role', role).set('Origin', 'http://localhost:5173')
      .set('Cookie', `tnm_csrf_dev=${pair.nonce}`).set('x-csrf-token', pair.token);
  }

  it('dispatches the verified Learner operation and returns the complete canonical funding summary', async () => {
    const result = await post().send({ operationId }).expect(200);
    expect(result.body).toEqual(funding);
    expect(result.headers['cache-control']).toBe('private, no-store');
    expect(service.fundPendingRequest).toHaveBeenCalledExactlyOnceWith(learnerId, requestId, operationId);
  });

  it('rejects unauthenticated, Tutor, and unverified funding without invoking the mutation', async () => {
    await post(undefined, '').send({ operationId }).expect(401);
    await post(undefined, 'tutor').send({ operationId }).expect(403);
    identityStatus = 'pending';
    await post().send({ operationId }).expect(403);
    expect(service.fundPendingRequest).not.toHaveBeenCalled();
  });

  it('requires a valid session-bound browser CSRF token and trusted origin', async () => {
    await post().set('x-csrf-token', 'forged').send({ operationId }).expect(403);
    await post().set('Origin', 'https://untrusted.example').send({ operationId }).expect(403);
    expect(service.fundPendingRequest).not.toHaveBeenCalled();
  });

  it('rejects invalid operation IDs, unknown tuition input, and invalid request IDs', async () => {
    await post().send({ operationId: 'invalid' }).expect(400);
    await post().send({ operationId, amountMinor: '1' }).expect(400);
    await post('/requests/invalid/fund').send({ operationId }).expect(400);
    expect(service.fundPendingRequest).not.toHaveBeenCalled();
  });

  it('enforces the funding route limit even when forwarding headers change', async () => {
    for (let index = 0; index < 20; index++) {
      await post().set('X-Forwarded-For', `203.0.113.${index}`).send({ operationId }).expect(200);
    }
    await post().set('X-Forwarded-For', '203.0.113.99').send({ operationId }).expect(429);
    expect(service.fundPendingRequest).toHaveBeenCalledTimes(20);
  });

  it.each([
    `/classes/${requestId}/applications/${learnerId}/accept`, `/commercial-offers/${requestId}/accept`,
  ])('requires explicit boolean consent and an operation ID for %s', async path => {
    for (const body of [{}, { operationId }, { operationId, paymentConsent: false }, { operationId, paymentConsent: 'true' }]) {
      await post(path).send(body).expect(400);
    }
    expect(service.acceptApplication).not.toHaveBeenCalled();
    expect(service.acceptOffer).not.toHaveBeenCalled();
  });
});
