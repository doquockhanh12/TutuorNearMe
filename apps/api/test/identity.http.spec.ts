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
import { AppSessionTokenCodec } from '../src/auth/app-session-token.js';
import { AuthFlowService } from '../src/auth/auth-flow.service.js';
import { IdentityProviderGateway } from '../src/auth/identity-provider.gateway.js';
import { IdentitySessionGateway } from '../src/auth/identity-session.gateway.js';
import { SupabaseJwtVerifier } from '../src/auth/supabase-jwt.verifier.js';

const owner = '11111111-1111-4111-8111-111111111111';
const operationId = '22222222-2222-4222-8222-222222222222';
const contextId='33333333-3333-4333-8333-333333333333';
const grantId='44444444-4444-4444-8444-444444444444';
const accountHeaders={'X-Account-Id':owner,'X-Account-Context':contextId};
describe('Identity HTTP with real V5 app JWT / AuthGuard / CSRF / Roles and isolated DB/provider adapters', () => {
  let app: Awaited<ReturnType<typeof createApp>>;
  async function createApp() {
    const service = { startVerification: vi.fn().mockResolvedValue({ status: 'in_progress' }),
      getVerificationStatus: vi.fn().mockResolvedValue({ status: 'unverified', session: null }) };
    const account={role:'tutor',status:'active',sessionActive:true};
    const validity = { assertSession: vi.fn().mockResolvedValue(undefined) };
    const users={};
    const values: Record<string, string> = { NODE_ENV: 'development', FRONTEND_URL: 'http://localhost:5173',
      CSRF_HMAC_KEY: Buffer.alloc(32, 7).toString('base64url'), SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_PUBLISHABLE_KEY:'fixture', AUTH_SESSION_REGISTRY_MODE:'enforced',AUTH_SESSION_ADMISSION_READY:'true' };
    const accessToken=await new AppSessionTokenCodec(values.CSRF_HMAC_KEY).issue({accountId:owner,authUserId:owner,sessionId:operationId,grantId,loginMethod:'email_password',context:contextId,credentialRevision:'1',grantRevision:'1'},300);
    const db={$connect:vi.fn(),$disconnect:vi.fn(),$queryRaw:vi.fn(async()=>account.sessionActive&&account.status==='active'?[{account_id:owner,auth_user_id:owner,role:account.role,grant_id:grantId,method:'email_password',context_id:contextId,credential_revision:'1',grant_revision:'1',access_scope:'business',expires_at:new Date(Date.now()+300000)}]:[])};
    const module = await Test.createTestingModule({ imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), IdentityModule] })
      .overrideProvider(ConfigService).useValue({ get: (key: string) => values[key], getOrThrow: (key: string) => values[key] })
      .overrideProvider(PrismaService).useValue(db)
      .overrideProvider(AuthFlowService).useValue({})
      .overrideProvider(IdentityProviderGateway).useValue({})
      .overrideProvider(IdentitySessionGateway).useValue({})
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
    return { nest, service, account, accessToken, csrf: module.get(CsrfService) };
  }
  beforeEach(async () => { app = await createApp(); });
  afterEach(async () => { await app?.nest.close(); });
  const start = () => request(app.nest.getHttpServer()).post('/api/identity/verification/start').set(accountHeaders).set('Authorization', `Bearer ${app.accessToken}`);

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
    app.account.sessionActive=false;
    expect((await start().send({ operationId })).status).toBe(401);
    expect(app.service.startVerification).not.toHaveBeenCalled();
  });
  it('blocks admin and suspended accounts', async () => {
    app.account.role='admin';
    expect((await start().send({ operationId })).status).toBe(403);
    app.account.role='tutor';app.account.status='suspended';
    expect((await start().send({ operationId })).status).toBe(401);
    expect(app.service.startVerification).not.toHaveBeenCalled();
  });
  it('requires session-bound CSRF for cookie starts and rejects mixed transports', async () => {
    const cookieStart = () => request(app.nest.getHttpServer()).post('/api/identity/verification/start')
      .set(accountHeaders).set('Origin', 'http://localhost:5173');
    expect((await cookieStart().set('Cookie', `tnm_access_dev=${app.accessToken}`).send({ operationId })).status).toBe(403);
    const pair = app.csrf.issue({ kind: 'authenticated', sessionId: operationId });
    expect((await cookieStart().set('Cookie', `tnm_access_dev=${app.accessToken}; tnm_csrf_dev=${pair.nonce}`)
      .set('X-CSRF-Token', pair.token).send({ operationId })).status).toBe(201);
    expect((await start().set('Cookie', `tnm_access_dev=${app.accessToken}`).send({ operationId })).status).toBe(401);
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
    const get = () => request(app.nest.getHttpServer()).get('/api/identity/verification/status').set(accountHeaders).set('Authorization', `Bearer ${app.accessToken}`);
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(app.service.getVerificationStatus).toHaveBeenCalledWith(owner);
    expect((await get().query({ userId: operationId })).status).toBe(400);
  });
});
