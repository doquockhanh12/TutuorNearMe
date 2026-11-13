import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import { ServiceUnavailableException, UnauthorizedException, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SupabaseAuthGuard, type AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { ApiErrorFilter } from '../common/api-error.filter.js';
import { EkycUploadAuthController } from './ekyc-upload-auth.controller.js';
import { EkycUploadGrantService } from './ekyc-upload-grant.service.js';

const principal: AuthPrincipal = { userId: '11111111-1111-4111-8111-111111111111',
  authUserId: '22222222-2222-4222-8222-222222222222', sessionId: '33333333-3333-4333-8333-333333333333',
  role: 'learner', expiresAt: Math.floor(Date.now() / 1000) + 3600 };
const verificationId = '44444444-4444-4444-8444-444444444444';
const nonce = '55555555-5555-4555-8555-555555555555';
const transactionId = '66666666-6666-4666-8666-666666666666';
const endpoint = '/api/internal/ekyc/upload/authorize';

describe('Internal Document authorization HTTP contract (synthetic dependencies)', () => {
  let app: INestApplication, grants: EkycUploadGrantService;
  const entries: Record<string, string> = { EKYC_PROXY_AUTH_SECRET: randomBytes(32).toString('base64'),
    EKYC_UPLOAD_GRANT_SIGNING_KEY: randomBytes(32).toString('base64'), EKYC_UPLOAD_GRANT_TTL_SECONDS: '300',
    EKYC_DOCUMENT_UPLOAD_GATEWAY_URL: 'https://upload.example.test' };
  const sessions = { resolveAccountPrincipal: vi.fn() };
  const users = { findAccountByAuthUserId: vi.fn() };
  const identity = { getVerificationChallenge: vi.fn(), getVerificationStatus: vi.fn() };
  const verification = { bindTransaction: vi.fn() };
  const transport = { request: vi.fn() };
  const jwt = { verifyAccessToken: vi.fn().mockRejectedValue(new UnauthorizedException()) };

  beforeAll(async () => {
    const config = new ConfigService(entries);
    grants = new EkycUploadGrantService(config, identity as never, verification as never,
      transport as never, sessions as never, users as never);
    const module = await Test.createTestingModule({ controllers: [EkycUploadAuthController],
      providers: [{ provide: EkycUploadGrantService, useValue: grants }] }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalGuards(new SupabaseAuthGuard(new Reflector(), config, { authenticate: jwt.verifyAccessToken } as never));
    app.useGlobalFilters(new ApiErrorFilter());
    await app.init();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    sessions.resolveAccountPrincipal.mockResolvedValue({...principal,context:transactionId,grantId:transactionId,loginMethod:'email_password',credentialRevision:'1',grantRevision:'1'});
    users.findAccountByAuthUserId.mockResolvedValue({ id: principal.userId, role: 'learner', status: 'active' });
    identity.getVerificationChallenge.mockResolvedValue({ verificationId, challengeNonce: nonce });
    identity.getVerificationStatus.mockResolvedValue({ verificationStatus: 'in_progress', session: { verificationId, documentCompleted: false } });
    transport.request.mockResolvedValue({ transactionId, tag: nonce });
    verification.bindTransaction.mockResolvedValue(undefined);
  });
  afterAll(async () => { await app?.close(); });

  async function authorize(path = '/api/v2/transaction/start') {
    const issued = await grants.issue(principal, verificationId, nonce, new Date(Date.now() + 600000).toISOString());
    return request(app.getHttpServer()).get(endpoint).set('X-Ekyc-Internal-Key', entries.EKYC_PROXY_AUTH_SECRET!)
      .set('Authorization', issued.httpHeaders.Authorization).set('X-Kyc-Verification-Id', verificationId)
      .set('X-Upload-Method', 'POST').set('X-Upload-Path', path);
  }

  it('denies an external call without the proxy secret', async () => {
    await request(app.getHttpServer()).get(endpoint).expect(401);
    expect(sessions.resolveAccountPrincipal).not.toHaveBeenCalled();
  });
  it('accepts a dedicated grant with 204 instead of passing it to the Supabase JWT verifier', async () => {
    const response = await authorize();
    expect(response.status).toBe(204); expect(response.text).toBe('');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(jwt.verifyAccessToken).not.toHaveBeenCalled();
    expect(sessions.resolveAccountPrincipal).toHaveBeenCalledWith({ accountId: principal.userId, authUserId: principal.authUserId, sessionId: principal.sessionId },expect.any(Number));
  });
  it('checks metadata ownership and binds the transaction before permitting upload', async () => {
    expect((await authorize(`/api/v2/transaction/${transactionId}`)).status).toBe(204);
    expect(verification.bindTransaction).toHaveBeenCalledWith(principal.userId, verificationId, 'document', transactionId);
    transport.request.mockResolvedValue({ transactionId, tag: verificationId });
    verification.bindTransaction.mockClear();
    const denied = await authorize(`/api/v2/transaction/${transactionId}`);
    expect(denied.status).toBe(403); expect(denied.body.code).toBe('KYC_UPLOAD_TRANSACTION_BINDING_INVALID');
    expect(verification.bindTransaction).not.toHaveBeenCalled();
  });
  it('rejects revoked authentication and completed captures', async () => {
    sessions.resolveAccountPrincipal.mockRejectedValueOnce(new UnauthorizedException({ code: 'AUTH_SESSION_INVALID' }));
    expect((await authorize()).status).toBe(401);
    identity.getVerificationStatus.mockResolvedValue({ verificationStatus: 'in_progress', session: { verificationId, documentCompleted: true } });
    const denied = await authorize();
    expect(denied.status).toBe(403); expect(denied.body.code).toBe('KYC_UPLOAD_SESSION_CLOSED');
    expect(transport.request).not.toHaveBeenCalled();
  });
  it('reports provider unavailability without exposing raw errors or issuing an authorization success', async () => {
    transport.request.mockRejectedValueOnce(new ServiceUnavailableException({ code: 'KYC_PROVIDER_NETWORK_ERROR', message: 'secret-canary' }));
    const response = await authorize(`/api/v2/transaction/${transactionId}`);
    expect(response.status).toBe(503); expect(response.body.code).toBe('KYC_PROVIDER_NETWORK_ERROR');
    expect(response.body.requestId).toMatch(/^[a-f0-9-]{36}$/);
    expect(JSON.stringify(response.body)).not.toContain('secret-canary');
    expect(verification.bindTransaction).not.toHaveBeenCalled();
  });
});
