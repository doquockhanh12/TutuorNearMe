import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { RolesGuard } from '../auth/roles.guard.js';
import type { AuthenticatedRequest, AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ClassPostReportsController } from './class-post-reports.controller.js';
import { ClassPostReportsService } from './class-post-reports.service.js';

const tutor = {
  userId: randomUUID(), authUserId: randomUUID(), sessionId: randomUUID(),
  role: 'tutor', expiresAt: Math.floor(Date.now() / 1000) + 60,
} satisfies AuthPrincipal;
const classId = randomUUID();
const input = { operationId: randomUUID(), expectedRevision: '2' };
const report = vi.fn();
const lookup = vi.fn();
let app: INestApplication;

beforeAll(async () => {
  const module = await Test.createTestingModule({
    controllers: [ClassPostReportsController],
    providers: [
      { provide: ClassPostReportsService, useValue: { report } },
      { provide: PrismaService, useValue: { public_users: { findUnique: lookup } } },
    ],
  }).compile();
  app = module.createNestApplication();
  app.useGlobalGuards({
    canActivate(context) {
      const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
      if (req.headers.authorization === 'Bearer tutor') req.auth=tutor;
      if (req.headers.authorization === 'Bearer admin') req.auth={ ...tutor, role: 'admin' };
      return true;
    },
  }, new RolesGuard(new Reflector()));
  await app.init();
});
afterAll(async () => { await app?.close(); });

it('enforces role, verified identity, UUID and exact revision string before a report reaches the service', async () => {
  const route = `/classes/${classId}/reports`;
  await request(app.getHttpServer()).post(route).send(input).expect(401);
  await request(app.getHttpServer()).post(route).set('Authorization','Bearer admin').send(input).expect(403);
  lookup.mockResolvedValueOnce({ role: 'tutor', status: 'active', identity_verification_status: 'unverified' });
  await request(app.getHttpServer()).post(route).set('Authorization','Bearer tutor').send(input).expect(403);
  lookup.mockResolvedValue({ role: 'tutor', status: 'active', identity_verification_status: 'verified' });
  await request(app.getHttpServer()).post(route).set('Authorization','Bearer tutor')
    .send({ ...input, expectedRevision: 2 }).expect(400);
  await request(app.getHttpServer()).post(route).set('Authorization','Bearer tutor')
    .send({ ...input, reporterId: randomUUID() }).expect(400);
  await request(app.getHttpServer()).post('/classes/invalid/reports').set('Authorization','Bearer tutor')
    .send(input).expect(400);
  expect(report).not.toHaveBeenCalled();
  const receipt = {classId, revision:'2', state:'queued'};
  report.mockResolvedValueOnce(receipt);
  const response = await request(app.getHttpServer()).post(route).set('Authorization','Bearer tutor')
    .send(input).expect(200).expect('Cache-Control','private, no-store');
  expect(response.body).toEqual(receipt);
  expect(report).toHaveBeenCalledExactlyOnceWith(tutor,classId,input);
});
