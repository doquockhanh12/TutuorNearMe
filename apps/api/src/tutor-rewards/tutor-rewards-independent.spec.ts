import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { type INestApplication, UnauthorizedException, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import http from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountSessionService } from '../auth/account-session.service.js';
import { AuthScopeMiddleware } from '../auth/auth-scope.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { SupabaseAuthGuard } from '../auth/supabase-auth.guard.js';
import { AdminTutorRewardsController, TutorRewardsController } from './tutor-rewards.controller.js';
import { TutorRewardsService } from './tutor-rewards.service.js';

function session(role: 'learner' | 'tutor' | 'admin', authUserId = randomUUID(), accessScope = 'business') {
  return {
    accountId: randomUUID(),
    authUserId,
    sessionId: randomUUID(),
    context: randomUUID(),
    grantId: randomUUID(),
    role,
    accessScope,
    loginMethod: 'email_password',
    credentialRevision: '1',
    grantRevision: '1',
    expiresAt: Math.floor(Date.now() / 1000) + 600,
  };
}

describe('Tutor Rewards HTTP contract with isolated sessions and service doubles', () => {
  let app: INestApplication;
  const tutor = session('tutor');
  const learner = session('learner', tutor.authUserId);
  const otherTutor = session('tutor');
  const limitedTutor = session('tutor', randomUUID(), 'limited');
  const admin = session('admin');
  const actors = [tutor, otherTutor, limitedTutor, learner, admin];
  const service = {
    status: vi.fn(),
    cycle: vi.fn(),
    reviewQueue: vi.fn(),
    adminStatus: vi.fn(),
    decideCourse: vi.fn(),
  };
  const tutorRoute = '/api/tutor/rewards';
  const cycleId = randomUUID();
  const cycleRoute = `${tutorRoute}/cycles/${cycleId}`;
  const adminRoute = '/api/admin/tutor-rewards';
  const detailRoute = `${adminRoute}/tutors/${tutor.accountId}`;
  const courseId = randomUUID();
  const decisions = `${detailRoute}/courses/${courseId}/decisions`;

  const as = (req: ReturnType<ReturnType<typeof http>['get']>, actor: typeof tutor) => req
    .set('Authorization', `Bearer ${actor.sessionId}`)
    .set('X-Account-Id', actor.accountId)
    .set('X-Account-Context', actor.context);

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [TutorRewardsController, AdminTutorRewardsController],
      providers: [{ provide: TutorRewardsService, useValue: service }],
    }).compile();
    app = module.createNestApplication({ logger: false });
    const accounts = {
      async authenticate(token: string, expected?: { accountId: string; context: string }) {
        const actor = actors.find(s => s.sessionId === token &&
          s.accountId === expected?.accountId && s.context === expected?.context);
        if (!actor) throw new UnauthorizedException();
        return actor;
      },
    };
    const middleware = new AuthScopeMiddleware();
    const reflector = new Reflector();
    app.use(middleware.use.bind(middleware));
    app.setGlobalPrefix('api');
    app.useGlobalGuards(
      new SupabaseAuthGuard(reflector, new ConfigService(), accounts as AccountSessionService),
      new RolesGuard(reflector),
    );
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.init();
  });

  afterAll(async () => { await app?.close(); });

  beforeEach(() => {
    vi.resetAllMocks();
    service.status.mockResolvedValue({ rewardStatus: 'disabled' });
    service.cycle.mockResolvedValue({ cycleId });
    service.reviewQueue.mockResolvedValue([]);
    service.adminStatus.mockResolvedValue({ rewardStatus: 'disabled' });
    service.decideCourse.mockResolvedValue({ state: 'hold' });
  });

  it('reads only the signed-in Tutor account and sends a private response', async () => {
    await http(app.getHttpServer()).get(tutorRoute).expect(401);
    await as(http(app.getHttpServer()).get(tutorRoute), learner).expect(403);
    await as(http(app.getHttpServer()).get(tutorRoute), admin).expect(403);
    await as(http(app.getHttpServer()).get(tutorRoute), limitedTutor).expect(403);
    await as(http(app.getHttpServer()).get(tutorRoute), tutor).expect(200).expect('Cache-Control', 'private, no-store');
    await as(http(app.getHttpServer()).get(tutorRoute), otherTutor).expect(200);
    expect(service.status.mock.calls).toEqual([
      [expect.objectContaining({ userId: tutor.accountId, authUserId: tutor.authUserId, role: 'tutor' })],
      [expect.objectContaining({ userId: otherTutor.accountId, authUserId: otherTutor.authUserId, role: 'tutor' })],
    ]);
  });

  it('uses the authenticated Tutor account for cycle detail and validates the cycle identifier', async () => {
    await as(http(app.getHttpServer()).get(cycleRoute), learner).expect(403);
    await as(http(app.getHttpServer()).get(`${tutorRoute}/cycles/incomplete`), tutor).expect(400);
    await as(http(app.getHttpServer()).get(cycleRoute), tutor)
      .expect(200).expect('Cache-Control', 'private, no-store');
    expect(service.cycle).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ userId: tutor.accountId }), cycleId);
  });

  it('limits Admin queue and account review to the Admin role and applies the requested page', async () => {
    await as(http(app.getHttpServer()).get(adminRoute), learner).expect(403);
    await as(http(app.getHttpServer()).get(detailRoute), tutor).expect(403);
    await as(http(app.getHttpServer()).get(`${adminRoute}?order=asc`), admin).expect(400);
    await as(http(app.getHttpServer()).get(`${adminRoute}?page=3&limit=4`), admin)
      .expect(200).expect('Cache-Control', 'private, no-store');
    await as(http(app.getHttpServer()).get(detailRoute), admin)
      .expect(200).expect('Cache-Control', 'private, no-store');
    expect(service.reviewQueue).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ userId: admin.accountId }), 4, 8);
    expect(service.adminStatus).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ userId: admin.accountId }), tutor.accountId);
  });

  it('accepts an auditable Admin course decision and validates the mutation contract', async () => {
    const input = {
      operationId: randomUUID(), state: 'hold', reason: 'r'.repeat(2_000),
      evidence: 'e'.repeat(250),
    };
    await as(http(app.getHttpServer()).post(decisions), tutor).send(input).expect(403);
    await as(http(app.getHttpServer()).post(decisions), admin).send({ ...input, operationId: '' }).expect(400);
    await as(http(app.getHttpServer()).post(decisions), admin).send({ ...input, reason: '' }).expect(400);
    await as(http(app.getHttpServer()).post(decisions), admin).send({ ...input, reason: 'r'.repeat(2_001) }).expect(400);
    await as(http(app.getHttpServer()).post(decisions), admin).send({ ...input, evidence: 'e'.repeat(251) }).expect(400);
    await as(http(app.getHttpServer()).post(decisions), admin).send({ ...input, state: 'posted' }).expect(400);
    await as(http(app.getHttpServer()).post(decisions), admin).send({ ...input, rateBps: 5000 }).expect(400);
    await as(http(app.getHttpServer()).post(decisions), admin).send(input)
      .expect(200).expect('Cache-Control', 'private, no-store');
    expect(service.decideCourse).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ userId: admin.accountId }), tutor.accountId, courseId, input,
    );
  });
});
