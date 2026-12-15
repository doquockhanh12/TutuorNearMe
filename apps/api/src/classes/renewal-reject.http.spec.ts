import 'reflect-metadata';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException, ServiceUnavailableException, UnauthorizedException, type INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { IdentityVerificationGuard } from '../authorization/identity-verification.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import type { AuthPrincipal, AuthenticatedRequest } from '../auth/supabase-auth.guard.js';
import { ChatV2Guard } from '../messaging/chat-v2.guard.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { SchedulingService } from '../scheduling/scheduling.service.js';
import { offlineRouting } from '../../test/location-fixture.js';
import { ClassCreationGuard } from './class-creation.guard.js';
import { ClassesController } from './classes.controller.js';
import { ClassesService } from './classes.service.js';

// HTTP admission and service-RPC mapping only; PostgreSQL constraints/triggers run in DB tests.
describe('renewal proposal reject HTTP admission', () => {
  let app: INestApplication;
  const account = randomUUID(), session = randomUUID(), original = randomUUID(), proposal = randomUUID();
  const service = {
    createRenewalProposal: vi.fn(),
    acceptRenewalProposal: vi.fn(),
    rejectRenewalProposal: vi.fn(),
    readRenewalProposal: vi.fn(),
    listRenewalProposals: vi.fn(),
  };

  const rejectedPayload = (proposerRole: 'learner' | 'tutor', responderRole: 'learner' | 'tutor') => ({
    proposalId: proposal,
    originalRequestId: original,
    terms: {
      format: 'online',
      feePerSessionMinor: '175000',
      sessions: Array.from({ length: 4 }, (_, i) => ({
        startsAt: new Date(Date.UTC(2035, 0, 1 + 7 * i, 10)).toISOString(),
        endsAt: new Date(Date.UTC(2035, 0, 1 + 7 * i, 11)).toISOString(),
      })),
    },
    originalTerms: { sourceType: 'direct', currency: 'VND' },
    notifiedAt: '2035-01-01T00:00:00.000Z',
    consentDeadline: '2035-01-02T00:00:00.000Z',
    acceptedAt: null,
    addressConfirmed: null,
    proposerRole,
    responderRole,
    status: 'rejected',
    requestId: null,
    fundingDeadline: null,
    fundingStatus: 'unavailable',
    classCreated: false,
  });

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [ClassesController],
      providers: [{ provide: ClassesService, useValue: service }],
    })
      .overrideGuard(IdentityVerificationGuard).useValue({ canActivate: () => true })
      .overrideGuard(ClassCreationGuard).useValue({ canActivate: () => true })
      .overrideGuard(ChatV2Guard).useValue({ canActivate: () => false })
      .compile();
    app = module.createNestApplication();
    app.useGlobalGuards({
      canActivate(context) {
        const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
        if (!req.headers['x-role']) throw new UnauthorizedException();
        req.auth = {
          userId: account,
          authUserId: account,
          sessionId: session,
          role: String(req.headers['x-role']) as 'learner' | 'tutor',
          expiresAt: Math.floor(Date.now() / 1000) + 60,
        };
        return true;
      },
    }, new RolesGuard(new Reflector()));
    await app.init();
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('admits both participant roles with 200 and rejects unauthenticated or admin callers', async () => {
    const tutorOp = randomUUID();
    const learnerOp = randomUUID();

    await request(app.getHttpServer()).post(`/renewal-proposals/${proposal}/reject`).send({ operationId: tutorOp }).expect(401);
    await request(app.getHttpServer()).post(`/renewal-proposals/${proposal}/reject`).set('x-role', 'admin').send({ operationId: tutorOp }).expect(403);
    expect(service.rejectRenewalProposal).not.toHaveBeenCalled();

    service.rejectRenewalProposal.mockResolvedValueOnce(rejectedPayload('learner', 'tutor'));
    const tutorRes = await request(app.getHttpServer())
      .post(`/renewal-proposals/${proposal}/reject`)
      .set('x-role', 'tutor')
      .send({ operationId: tutorOp })
      .expect(200);
    expect(tutorRes.headers['cache-control']).toBe('private, no-store');
    expect(tutorRes.body).toEqual(rejectedPayload('learner', 'tutor'));
    expect(service.rejectRenewalProposal).toHaveBeenLastCalledWith(
      expect.objectContaining({ userId: account, sessionId: session, role: 'tutor' }),
      proposal,
      tutorOp,
    );

    service.rejectRenewalProposal.mockResolvedValueOnce(rejectedPayload('tutor', 'learner'));
    const learnerRes = await request(app.getHttpServer())
      .post(`/renewal-proposals/${proposal}/reject`)
      .set('x-role', 'learner')
      .send({ operationId: learnerOp })
      .expect(200);
    expect(learnerRes.headers['cache-control']).toBe('private, no-store');
    expect(learnerRes.body).toEqual(rejectedPayload('tutor', 'learner'));
    expect(service.rejectRenewalProposal).toHaveBeenLastCalledWith(
      expect.objectContaining({ userId: account, sessionId: session, role: 'learner' }),
      proposal,
      learnerOp,
    );
  });

  it('rejects malformed proposalId, invalid operationId, and extra fields before service dispatch', async () => {
    await request(app.getHttpServer())
      .post('/renewal-proposals/not-a-uuid/reject')
      .set('x-role', 'tutor')
      .send({ operationId: randomUUID() })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/renewal-proposals/${proposal}/reject`)
      .set('x-role', 'tutor')
      .send({})
      .expect(400);
    await request(app.getHttpServer())
      .post(`/renewal-proposals/${proposal}/reject`)
      .set('x-role', 'learner')
      .send({ operationId: 'not-a-uuid' })
      .expect(400);
    // Reject non-v4 UUID (v1)
    await request(app.getHttpServer())
      .post(`/renewal-proposals/${proposal}/reject`)
      .set('x-role', 'learner')
      .send({ operationId: '6ba7b810-9dad-11d1-80b4-00c04fd430c8' })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/renewal-proposals/${proposal}/reject`)
      .set('x-role', 'tutor')
      .send({ operationId: randomUUID(), addressConfirmed: false })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/renewal-proposals/${proposal}/reject`)
      .set('x-role', 'learner')
      .send({ operationId: randomUUID(), reason: 'extra' })
      .expect(400);
    expect(service.rejectRenewalProposal).not.toHaveBeenCalled();
  });
});

describe('ClassesService.rejectRenewalProposal', () => {
  const proposalId = randomUUID();
  const operationId = randomUUID();
  const makeActor = (role: 'learner' | 'tutor'): AuthPrincipal => {
    const id = randomUUID();
    return { userId: id, authUserId: id, sessionId: randomUUID(), role, expiresAt: Math.floor(Date.now() / 1000) + 60 };
  };

  function makeHarness() {
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      $queryRaw: vi.fn(),
    };
    const db = { $transaction: vi.fn(async (work: (t: unknown) => unknown) => work(tx)) };
    const service = new ClassesService(db as unknown as PrismaService, new SchedulingService(db as unknown as PrismaService), offlineRouting());
    return { service, tx, db };
  }

  it.each(['learner', 'tutor'] as const)('sets actor context and calls private reject RPC for %s', async role => {
    const { service, tx } = makeHarness();
    const actor = makeActor(role);
    const data = { proposalId, status: 'rejected', fundingStatus: 'unavailable', classCreated: false };
    tx.$queryRaw.mockResolvedValue([{ data }]);

    const result = await service.rejectRenewalProposal(actor, proposalId, operationId);
    expect(result).toEqual(data);
    expect(tx.$executeRaw).toHaveBeenCalledOnce();
    expect(tx.$executeRaw.mock.calls[0][0].join('')).toContain("set_config('tnm.actor_user_id'");
    expect(tx.$executeRaw.mock.calls[0][1]).toBe(actor.userId);
    expect(tx.$queryRaw).toHaveBeenCalledOnce();
    expect(tx.$queryRaw.mock.calls[0][0].join('')).toContain('tnm_private.reject_renewal_proposal(');
    expect(tx.$queryRaw.mock.calls[0].slice(1)).toEqual([actor.userId, actor.sessionId, proposalId, operationId]);
  });

  it('rejects non-UUIDv4 operationId before opening a transaction', async () => {
    const { service, db } = makeHarness();
    await expect(service.rejectRenewalProposal(makeActor('tutor'), proposalId, 'bad-op')).rejects.toThrow(BadRequestException);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    ['RN001', BadRequestException, 'INVALID_RENEWAL_PROPOSAL'],
    ['RN002', ForbiddenException, 'RENEWAL_ACCESS_DENIED'],
    ['RN003', NotFoundException, undefined],
    ['RN009', ConflictException, 'RENEWAL_EXPIRED'],
    ['RN010', ConflictException, 'RENEWAL_OPERATION_CONFLICT'],
    ['23505', ConflictException, undefined],
    ['23514', ConflictException, undefined],
  ] as const)('maps SQLSTATE %s to expected HTTP exception', async (sqlState, ErrorClass, code) => {
    const { service, tx } = makeHarness();
    tx.$queryRaw.mockRejectedValue({ code: 'P2010', meta: { driverAdapterError: { cause: { originalCode: sqlState, originalMessage: 'private detail' } } } });
    const promise = service.rejectRenewalProposal(makeActor('learner'), proposalId, operationId);
    await expect(promise).rejects.toThrow(ErrorClass);
    if (code) {
      await expect(promise).rejects.toMatchObject({ response: { code } });
    }
  });

  it('fails closed when the RPC returns no payload', async () => {
    const { service, tx } = makeHarness();
    tx.$queryRaw.mockResolvedValue([]);
    await expect(service.rejectRenewalProposal(makeActor('tutor'), proposalId, operationId)).rejects.toThrow(ServiceUnavailableException);
  });
});
