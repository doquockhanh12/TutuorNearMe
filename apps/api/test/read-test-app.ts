import 'reflect-metadata';
import { UnauthorizedException, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { AuthSessionService } from '../src/auth/auth-session.service.js';
import { AccountSessionService } from '../src/auth/account-session.service.js';
import { AppSessionTokenCodec } from '../src/auth/app-session-token.js';
import { AuthFlowService } from '../src/auth/auth-flow.service.js';
import { IdentityProviderGateway } from '../src/auth/identity-provider.gateway.js';
import { IdentitySessionGateway } from '../src/auth/identity-session.gateway.js';
import { SupabaseJwtVerifier } from '../src/auth/supabase-jwt.verifier.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { SchedulingService } from '../src/scheduling/scheduling.service.js';

export const USER_ID = '11111111-1111-4111-8111-111111111111';
export const OTHER_ID = '22222222-2222-4222-8222-222222222222';
export const TUTOR_ID = '33333333-3333-4333-8333-333333333333';
export const READ_CONTEXT_ID = '44444444-4444-4444-8444-444444444444';
export const READ_GRANT_ID = '55555555-5555-4555-8555-555555555555';
export const READ_CONTEXT_HEADERS = { 'X-Account-Id': USER_ID, 'X-Account-Context': READ_CONTEXT_ID };

// Test-only adapter emulates Prisma select rather than returning unrestricted rows.
export function project(row: Record<string, any>, select: Record<string, any>): Record<string, any> {
  return Object.fromEntries(Object.entries(select).map(([key, rule]) => {
    const value = row[key];
    return [key, rule === true || value == null ? value : Array.isArray(value)
      ? value.map((item) => project(item, rule.select)) : project(value, rule.select)];
  }));
}

export async function createReadTestApp({ chatV2 = false, identityProxySecret }: {
  chatV2?: boolean; identityProxySecret?: string;
} = {}) {
  const identity = { role: 'learner', status: 'active', identity_verification_status: 'verified' };
  const profile = { id: USER_ID, role: 'learner', full_name: 'Self', display_name: 'Self',
    email: 'self@test.invalid', phone_e164: null, user_addresses: [], learner_profiles: null,
    auth_user_id: OTHER_ID, legal_name: 'private', metadata: { secret: 'private' } };
  const db = {
    sessions: { findUnique: vi.fn().mockResolvedValue({ user_id: OTHER_ID, not_after: null }) },
    public_users: { findUnique: vi.fn(({ where, select }) => where.auth_user_id
      ? { id: USER_ID, ...identity } : where.id === USER_ID ? project({ ...profile, ...identity }, select) : null) },
    tutor_profiles: { findUnique: vi.fn().mockResolvedValue(null) },
    tutoring_requests: { findMany: vi.fn().mockResolvedValue([]), findFirst: vi.fn().mockResolvedValue(null) },
    lessons: { findMany: vi.fn().mockResolvedValue([]), findFirst: vi.fn().mockResolvedValue(null) },
    ledger_entries: { findMany: vi.fn().mockResolvedValue([]) },
    notifications: { findMany: vi.fn().mockResolvedValue([]) },
    $queryRaw: vi.fn().mockResolvedValue([]),
    $executeRaw: vi.fn().mockResolvedValue(1),
  };
  const values: Record<string, string> = {
    NODE_ENV: 'development', FRONTEND_URL: 'http://localhost:5173',
    ...(chatV2 ? { CHAT_V2_ENABLED: 'true' } : {}),
    ...(identityProxySecret ? { EKYC_PROXY_AUTH_SECRET: identityProxySecret } : {}),
    SUPABASE_URL: 'https://gxplhjprdiomwdrmjwge.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'test-only-publishable',
    VIDEO_PROCESSING_WORKER_ENABLED: 'false', ATTENDANCE_CLEANUP_ENABLED: 'false',
    CSRF_HMAC_KEY: Buffer.alloc(32, 7).toString('base64url'),
  };
  const config = new ConfigService(values);
  // Test fixtures must never inherit real Staging endpoints or provider switches from the shell.
  (config as unknown as { skipProcessEnv: boolean }).skipProcessEnv = true;
  const accountRow = async () => {
    const session = await db.sessions.findUnique({ where: { id: TUTOR_ID } });
    if(!session || session.user_id !== OTHER_ID || session.not_after && session.not_after <= new Date() || identity.status !== 'active') return [];
    return [{ account_id: USER_ID, auth_user_id: OTHER_ID, role: identity.role, grant_id: READ_GRANT_ID,
      method: 'email_password', context_id: READ_CONTEXT_ID, credential_revision:'1', grant_revision:'1',
      expires_at:new Date(2000000000000), access_scope:'business' }];
  };
  const query = async (parts:TemplateStringsArray,...args:unknown[]) => {
    if(parts.join('?').includes('tnm_private.auth_v5_session_lookup')) return accountRow();
    return db.$queryRaw(parts,...args);
  };
  const transaction = Object.assign(Object.create(db), { $queryRaw: query });
  const database = Object.assign(Object.create(db), { $queryRaw: query,
    $transaction: async (work:(tx:typeof transaction)=>Promise<unknown>)=>work(transaction) });
  const accounts = new AccountSessionService(database, config);
  // Only the decoder/DB are mocked. Real V5 context, live binding and role checks still execute.
  vi.spyOn((accounts as unknown as { codec: AppSessionTokenCodec }).codec,'verify').mockImplementation(async token=>{
    if(token!=='valid')throw new UnauthorizedException();
    return { accountId:USER_ID,authUserId:OTHER_ID,sessionId:TUTOR_ID,grantId:READ_GRANT_ID,
      loginMethod:'email_password',context:READ_CONTEXT_ID,credentialRevision:'1',grantRevision:'1',
      issuedAt:Math.floor(Date.now()/1000),expiresAt:2000000000 };
  });
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ConfigService).useValue(config)
    .overrideProvider(PrismaService).useValue(database)
    .overrideProvider(AccountSessionService).useValue(accounts)
    .overrideProvider(AuthFlowService).useValue({})
    .overrideProvider(IdentitySessionGateway).useValue({})
    .overrideProvider(IdentityProviderGateway).useValue({})
    .overrideProvider(AuthSessionService).useValue({})
    .overrideProvider(SupabaseJwtVerifier).useValue({ verifyAccessToken: vi.fn().mockRejectedValue(new UnauthorizedException('Raw provider token is not a business credential')) }).compile();
  const app = module.createNestApplication();
  // HTTP boundary tests do not claim worker execution; scheduling has its own processor tests.
  vi.spyOn(module.get(SchedulingService), 'startWorker').mockImplementation(() => {});
  app.use(cookieParser());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.init();
  return { app, db, identity, profile };
}
