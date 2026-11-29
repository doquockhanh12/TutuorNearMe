import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { expect, it, vi } from 'vitest';
import { RolesGuard } from '../../auth/roles.guard.js';
import type { AuthenticatedRequest, AuthPrincipal } from '../../auth/supabase-auth.guard.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { OfferingReportsController } from './offering-reports.controller.js';
import { OfferingReportsService } from './offering-reports.service.js';

it('requires a verified Learner and exact revision at the Tutor Offering report endpoint', async () => {
  const learner = { userId: randomUUID(), authUserId: randomUUID(), sessionId: randomUUID(), role: 'learner',
    expiresAt: Math.floor(Date.now() / 1000) + 60 } satisfies AuthPrincipal;
  const tutorId = randomUUID();
  const offeringId = randomUUID();
  const input = { operationId: randomUUID(), expectedRevision: '2' };
  const receipt = { offeringId, revision: '2', state: 'queued' };
  const report = vi.fn().mockResolvedValue(receipt);
  const lookup = vi.fn();
  const module = await Test.createTestingModule({
    controllers: [OfferingReportsController],
    providers: [
      { provide: OfferingReportsService, useValue: { report } },
      { provide: PrismaService, useValue: { public_users: { findUnique: lookup } } },
    ],
  }).compile();
  const app: INestApplication = module.createNestApplication();
  try {
    app.useGlobalGuards({
      canActivate(context) {
        const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
        if (req.headers.authorization === 'Bearer learner') req.auth = learner;
        if (req.headers.authorization === 'Bearer tutor') req.auth = { ...learner, role: 'tutor' };
        return true;
      },
    }, new RolesGuard(new Reflector()));
    await app.init();
    const route = `/tutors/${tutorId}/offerings/${offeringId}/reports`;
    const client = request(app.getHttpServer());
    await client.post(route).send(input).expect(401);
    await client.post(route).set('Authorization', 'Bearer tutor').send(input).expect(403);
    lookup.mockResolvedValueOnce({ role: 'learner', status: 'active', identity_verification_status: 'unverified' });
    await client.post(route).set('Authorization', 'Bearer learner').send(input).expect(403);
    lookup.mockResolvedValue({ role: 'learner', status: 'active', identity_verification_status: 'verified' });
    await client.post(route).set('Authorization', 'Bearer learner').send({ ...input, expectedRevision: 2 }).expect(400);
    await client.post(route).set('Authorization', 'Bearer learner').send({ ...input, actorId: learner.userId }).expect(400);
    expect(report).not.toHaveBeenCalled();
    const response = await client.post(route).set('Authorization', 'Bearer learner').send(input)
      .expect(200).expect('Cache-Control', 'private, no-store');
    expect(response.body).toEqual(receipt);
    expect(report).toHaveBeenCalledExactlyOnceWith(learner, tutorId, offeringId, input);
  } finally { await app.close(); }
});
