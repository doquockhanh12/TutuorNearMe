import 'reflect-metadata';
import { ForbiddenException, UnauthorizedException, ValidationPipe, type INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { RolesGuard } from '../auth/roles.guard.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { IdentityVerificationGuard } from '../authorization/identity-verification.guard.js';
import { CredentialPublicationController, CredentialReviewController, PublishedCredentialsController } from './credential-review.controller.js';
import { CredentialReviewService } from './credential-review.service.js';
import { TutorDocumentsService } from './tutor-documents.service.js';

const id = '11111111-1111-4111-8111-111111111111';
const lease = '22222222-2222-4222-8222-222222222222';
describe('Credential HTTP authorization and trust boundary (service doubles)', () => {
  let app: INestApplication; let role: AuthPrincipal['role'] = 'admin'; let verified = true;
  const reviews = { claim: vi.fn(), current: vi.fn(), evidence: vi.fn(), decide: vi.fn(), listPublished: vi.fn(), readPublished: vi.fn() };
  const documents = { publication: vi.fn() };
  const call = (method: 'get' | 'post', path: string, body?: object) => request(app.getHttpServer())[method](`/api/${path}`).set('Authorization', 'Bearer valid').send(body);
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [CredentialReviewController, CredentialPublicationController, PublishedCredentialsController],
      providers: [{ provide: CredentialReviewService, useValue: reviews }, { provide: TutorDocumentsService, useValue: documents }],
    }).overrideGuard(IdentityVerificationGuard).useValue({ canActivate() { if (!verified) throw new ForbiddenException(); return true; } }).compile();
    app = module.createNestApplication(); app.setGlobalPrefix('api');
    app.useGlobalGuards({ canActivate(context) {
      const req = context.switchToHttp().getRequest();
      if (req.headers.authorization !== 'Bearer valid') throw new UnauthorizedException();
      req.auth = { userId: id, role }; return true;
    } }, new RolesGuard(new Reflector()));
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.init();
  });
  beforeEach(() => { vi.clearAllMocks(); role = 'admin'; verified = true;
    reviews.claim.mockResolvedValue({ taskId: id }); reviews.current.mockResolvedValue(null);
    reviews.evidence.mockResolvedValue({ buffer: Buffer.from('private'), mimeType: 'image/png' });
    reviews.readPublished.mockResolvedValue({ buffer: Buffer.from('published'), mimeType: 'image/png' });
  });
  afterAll(async () => { await app.close(); });
  it('limits blind queue and decisions to authenticated admins', async () => {
    await request(app.getHttpServer()).get('/api/admin/tutor-credentials/reviews/current').expect(401);
    for (const denied of ['learner', 'tutor', 'super_admin'] as const) {
      role = denied; await call('get', 'admin/tutor-credentials/reviews/current').expect(403);
    }
    expect(reviews.current).not.toHaveBeenCalled();
  });
  it('forbids choosing a tutor and forging automatic or authenticity checks', async () => {
    await call('post', 'admin/tutor-credentials/reviews/claim-next', { operationId: id, tutorId: lease }).expect(400);
    await call('post', 'admin/tutor-credentials/reviews/claim-next?tutorId=' + lease, { operationId: id }).expect(400);
    const body = { operationId: id, leaseToken: lease, decision: 'approved', reason: 'Inspected content is acceptable', evidenceReviewed: true };
    for (const patch of [{ authenticityStatus: 'authenticated' }, { scannerPassed: true }, { evidenceReviewed: false }, { reason: 'short' }]) {
      await call('post', `admin/tutor-credentials/reviews/${id}/decide`, { ...body, ...patch }).expect(400);
    }
    await call('post', `admin/tutor-credentials/reviews/${id}/decide`, body).expect(200).expect('Cache-Control', 'private, no-store');
    expect(reviews.decide).toHaveBeenCalledTimes(1);
  });
  it('requires a lease and streams private evidence with no URL response', async () => {
    await call('get', `admin/tutor-credentials/reviews/${id}/evidence`).expect(400);
    await call('get', `admin/tutor-credentials/reviews/${id}/evidence?leaseToken=${lease}`).expect(200)
      .expect('Cache-Control', 'private, no-store').expect('X-Content-Type-Options', 'nosniff').expect('Content-Type', 'image/png');
    expect(reviews.evidence).toHaveBeenCalledWith(id, id, lease, expect.any(AbortSignal));
  });
  it('requires learner role and existing KYC before published certificate metadata or bytes', async () => {
    await call('get', `tutors/${id}/documents`).expect(403);
    role = 'learner'; verified = false;
    await call('get', `tutors/${id}/documents`).expect(403);
    await call('get', `tutors/${id}/documents/${lease}/content`).expect(403);
    expect(reviews.listPublished).not.toHaveBeenCalled(); expect(reviews.readPublished).not.toHaveBeenCalled();
    verified = true;
    await call('get', `tutors/${id}/documents?page=1&limit=5`).expect(200);
    expect(reviews.listPublished).toHaveBeenCalledWith(id, id, { page: 1, limit: 5, order: 'desc' });
    await call('get', `tutors/${id}/documents/${lease}/content`).expect(200).expect('Cache-Control', 'private, no-store');
  });
  it('accepts only owner publication boolean and operation ID', async () => {
    role = 'tutor';
    await call('post', `tutors/me/documents/${id}/publication`, { operationId: lease, published: 'true' }).expect(400);
    await call('post', `tutors/me/documents/${id}/publication`, { operationId: lease, published: true }).expect(200);
    expect(documents.publication).toHaveBeenCalledWith(id, id, lease, true);
  });
});
