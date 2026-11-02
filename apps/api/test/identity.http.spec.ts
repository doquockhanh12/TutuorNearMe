import 'reflect-metadata';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { UnauthorizedException } from '@nestjs/common';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IdentityModule } from '../src/identity/identity.module.js';
import { IdentityService } from '../src/identity/identity.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { UsersService } from '../src/users/users.service.js';
import { SessionValidityService } from '../src/auth/session-validity.service.js';
import { AuthSessionService } from '../src/auth/auth-session.service.js';
import { CsrfService } from '../src/auth/csrf.service.js';
import { SupabaseJwtVerifier } from '../src/auth/supabase-jwt.verifier.js';

const owner = '11111111-1111-4111-8111-111111111111';
const operationId = '22222222-2222-4222-8222-222222222222';
describe('Identity HTTP with real AuthGuard / CSRF / Roles pipeline', () => {
  let app: Awaited<ReturnType<typeof createApp>>;
  async function createApp() {
    const service = { startVerification: vi.fn().mockResolvedValue({ status: 'in_progress' }),
      getVerificationStatus: vi.fn().mockResolvedValue({ status: 'unverified', session: null }) };
    const users = { findByAuthUserId: vi.fn().mockResolvedValue({ id: owner, role: 'tutor', status: 'active' }) };
    const validity = { assertSession: vi.fn().mockResolvedValue(undefined) };
    const values: Record<string, string> = { NODE_ENV: 'development', FRONTEND_URL: 'http://localhost:5173',
      CSRF_HMAC_KEY: Buffer.alloc(32, 7).toString('base64url') };
    const module = await Test.createTestingModule({ imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), IdentityModule] })
      .overrideProvider(ConfigService).useValue({ get: (key: string) => values[key], getOrThrow: (key: string) => values[key] })
      .overrideProvider(PrismaService).useValue({ $connect: vi.fn(), $disconnect: vi.fn() })
      .overrideProvider(UsersService).useValue(users)
      .overrideProvider(SessionValidityService).useValue(validity)
      .overrideProvider(AuthSessionService).useValue({})
      .overrideProvider(SupabaseJwtVerifier).useValue({ verifyAccessToken: vi.fn(async (token: string) => {
        if (token !== 'valid') throw new UnauthorizedException();
        return { authUserId: owner, sessionId: operationId, expiresAt: Math.floor(Date.now() / 1000) + 300 };
      }) })
      .overrideProvider(IdentityService).useValue(service).compile();
    const nest = module.createNestApplication();
    nest.use(cookieParser());
    nest.setGlobalPrefix('api');
    await nest.init();
    return { nest, service, users, validity, csrf: module.get(CsrfService) };
  }
  beforeEach(async () => { app = await createApp(); });
  afterEach(async () => { await app?.nest.close(); });
  const start = () => request(app.nest.getHttpServer()).post('/api/identity/verification/start').set('Authorization', 'Bearer valid');

  it('takes owner only from AuthGuard and disables caching', async () => {
    const response = await start().send({ operationId });
    expect(response.status).toBe(201);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(app.service.startVerification).toHaveBeenCalledWith(owner, operationId, false, '');
  });
  it.each([{}, { operationId: 'bad' }, { operationId, userId: owner }, { operationId, verified: true }])('rejects invalid or additional client fields %#', async body => {
    expect((await start().send(body)).status).toBe(400);
    expect(app.service.startVerification).not.toHaveBeenCalled();
  });
  it('rejects start query parameters', async () => {
    expect((await start().query({ userId: owner }).send({ operationId })).status).toBe(400);
  });
  it('rejects unauthenticated, invalid and revoked sessions before Identity', async () => {
    expect((await request(app.nest.getHttpServer()).post('/api/identity/verification/start').send({ operationId })).status).toBe(401);
    expect((await request(app.nest.getHttpServer()).post('/api/identity/verification/start').set('Authorization', 'Bearer invalid').send({ operationId })).status).toBe(401);
    app.validity.assertSession.mockRejectedValueOnce(new UnauthorizedException());
    expect((await start().send({ operationId })).status).toBe(401);
    expect(app.service.startVerification).not.toHaveBeenCalled();
  });
  it('blocks admin and suspended accounts', async () => {
    app.users.findByAuthUserId.mockResolvedValueOnce({ id: owner, role: 'admin', status: 'active' });
    expect((await start().send({ operationId })).status).toBe(403);
    app.users.findByAuthUserId.mockResolvedValueOnce({ id: owner, role: 'tutor', status: 'suspended' });
    expect((await start().send({ operationId })).status).toBe(403);
    expect(app.service.startVerification).not.toHaveBeenCalled();
  });
  it('requires session-bound CSRF for cookie starts and rejects mixed transports', async () => {
    const cookieStart = () => request(app.nest.getHttpServer()).post('/api/identity/verification/start')
      .set('Origin', 'http://localhost:5173');
    expect((await cookieStart().set('Cookie', 'tnm_access_dev=valid').send({ operationId })).status).toBe(403);
    const pair = app.csrf.issue({ kind: 'authenticated', sessionId: operationId });
    expect((await cookieStart().set('Cookie', `tnm_access_dev=valid; tnm_csrf_dev=${pair.nonce}`)
      .set('X-CSRF-Token', pair.token).send({ operationId })).status).toBe(201);
    expect((await start().set('Cookie', 'tnm_access_dev=valid').send({ operationId })).status).toBe(401);
    expect(app.service.startVerification).toHaveBeenCalledOnce();
  });
  it('rejects cross-site Bearer mutations and enforces the start limit', async () => {
    expect((await start().set('Origin', 'https://untrusted.invalid').send({ operationId })).status).toBe(403);
    expect((await start().set('Sec-Fetch-Site', 'cross-site').send({ operationId })).status).toBe(403);
    for (let i = 0; i < 3; i++) expect((await start().send({ operationId })).status).toBe(201);
    expect((await start().send({ operationId })).status).toBe(429);
    expect(app.service.startVerification).toHaveBeenCalledTimes(3);
  });
  it('reads status for the authenticated owner and rejects owner overrides', async () => {
    const get = () => request(app.nest.getHttpServer()).get('/api/identity/verification/status').set('Authorization', 'Bearer valid');
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(app.service.getVerificationStatus).toHaveBeenCalledWith(owner);
    expect((await get().query({ userId: operationId })).status).toBe(400);
  });
});
