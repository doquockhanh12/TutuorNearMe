import 'reflect-metadata';
import { Controller, HttpCode, HttpStatus, Injectable, Post, Req, UnauthorizedException, ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { vi } from 'vitest';
import { AccountSessionService } from '../src/auth/account-session.service.js';
import { AppSessionTokenCodec } from '../src/auth/app-session-token.js';
import { AuthModule } from '../src/auth/auth.module.js';
import { AuthFlowService } from '../src/auth/auth-flow.service.js';
import { AuthSessionService } from '../src/auth/auth-session.service.js';
import { IdentityProviderGateway } from '../src/auth/identity-provider.gateway.js';
import { IdentitySessionGateway } from '../src/auth/identity-session.gateway.js';
import { Roles } from '../src/auth/roles.decorator.js';
import type { AuthenticatedRequest, AuthPrincipal } from '../src/auth/supabase-auth.guard.js';
import { SupabaseJwtVerifier } from '../src/auth/supabase-jwt.verifier.js';
import { ApiErrorFilter } from '../src/common/api-error.filter.js';
import { PrismaModule } from '../src/prisma/prisma.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { UsersService } from '../src/users/users.service.js';

export const FRONTEND_ORIGIN = 'http://localhost:5173';
export const AUTH_USER_ID = '11111111-1111-4111-8111-111111111111';
export const SESSION_ID = '22222222-2222-4222-8222-222222222222';
export const ACCOUNT_ID = '33333333-3333-4333-8333-333333333333';
export const CONTEXT_ID = '44444444-4444-4444-8444-444444444444';
export const GRANT_ID = '55555555-5555-4555-8555-555555555555';
export const ACCOUNT_HEADERS = { 'X-Account-Id': ACCOUNT_ID, 'X-Account-Context': CONTEXT_ID };
export const NEW_TOKENS = { accessToken: 'new-application-access-test-token', refreshToken: `${SESSION_ID}.${'a'.repeat(43)}`, expiresIn: 300 };
export const verified = { accountId: ACCOUNT_ID, authUserId: AUTH_USER_ID, sessionId: SESSION_ID, grantId: GRANT_ID,
  loginMethod: 'email_password' as const, context: CONTEXT_ID, credentialRevision: '1', grantRevision: '1',
  issuedAt: Math.floor(Date.now() / 1000), expiresAt: Math.floor(Date.now() / 1000) + 300 };
export const validAccountRow = { account_id: ACCOUNT_ID, auth_user_id: AUTH_USER_ID, role: 'learner', grant_id: GRANT_ID,
  method: 'email_password', context_id: CONTEXT_ID, credential_revision: '1', grant_revision: '1',
  expires_at: new Date(Date.now() + 300_000), access_scope: 'business' };

@Injectable()
class AuthTestMutationProbe {
  readonly execute = vi.fn((principal: AuthPrincipal) => ({ accepted: true, userId: principal.userId, role: principal.role, transport: principal.authTransport ?? null }));
}
@Controller('test-auth')
class AuthTestController {
  constructor(private readonly mutation: AuthTestMutationProbe) {}
  @Post('mutation') @Roles('learner') @HttpCode(HttpStatus.OK)
  mutate(@Req() request: AuthenticatedRequest) {
    if (!request.auth) throw new UnauthorizedException();
    return this.mutation.execute(request.auth);
  }
  @Post('admin-mutation') @Roles('admin') @HttpCode(HttpStatus.OK)
  adminMutation(@Req() request: AuthenticatedRequest) {
    if (!request.auth) throw new UnauthorizedException();
    return this.mutation.execute(request.auth);
  }
}

/** HTTP contracts and real guards/account binding checks; provider and DB adapters are isolated mocks, not Cloud E2E. */
export async function createAuthTestApp(_legacyRegistryMode = true, { apiErrorFilter = false } = {}) {
  const values = { NODE_ENV: 'development', AUTH_SESSION_REGISTRY_MODE: 'enforced', AUTH_SESSION_ADMISSION_READY: 'true',
    FRONTEND_URL: FRONTEND_ORIGIN, SUPABASE_URL: 'https://gxplhjprdiomwdrmjwge.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'test-only-publishable',
    CSRF_HMAC_KEY: Buffer.alloc(32, 7).toString('base64url') };
  const config = new ConfigService(values);
  const validSession = { user_id: AUTH_USER_ID, not_after: null as Date | null };
  const sessionRecords = { findUnique: vi.fn().mockResolvedValue(validAccountRow) };
  const prisma = { $queryRaw: vi.fn().mockResolvedValue([validAccountRow]), $transaction: vi.fn(),
    $connect: vi.fn().mockResolvedValue(undefined), $disconnect: vi.fn().mockResolvedValue(undefined), sessions: sessionRecords };
  const database = Object.assign(Object.create(prisma), {
    $queryRaw: async (parts: TemplateStringsArray, ...args: unknown[]) => {
      if (parts.join('?').includes('auth_v5_session_lookup')) {
        const record: unknown = await sessionRecords.findUnique({ where: { id: args[0] } });
        if (!record) return [];
        const rows: unknown = await prisma.$queryRaw(parts, ...args);
        return rows;
      }
      return prisma.$queryRaw(parts, ...args);
    },
  });
  // Only the decoder is mocked in this HTTP harness; the codec's cryptography has independent signature tests.
  const verifyAccessToken = vi.spyOn(AppSessionTokenCodec.prototype, 'verify').mockImplementation(async token => {
    if (token !== 'valid-access' && token !== NEW_TOKENS.accessToken) throw new UnauthorizedException('Invalid application session');
    return { ...verified };
  });
  const accounts = new AccountSessionService(database as unknown as PrismaService, config);
  const sessionResult = { state: 'authenticated' as const, user: { id: ACCOUNT_ID, role: 'learner' }, context: { accountId: ACCOUNT_ID, context: CONTEXT_ID }, tokens: NEW_TOKENS };
  vi.spyOn(accounts, 'login').mockResolvedValue(sessionResult);
  vi.spyOn(accounts, 'refresh').mockImplementation(async (_token, _operation, expected) => {
    await accounts.authenticate(NEW_TOKENS.accessToken, expected);
    return sessionResult;
  });
  vi.spyOn(accounts, 'revoke').mockResolvedValue([]);
  vi.spyOn(accounts, 'revokeIssued').mockResolvedValue(undefined);
  vi.spyOn(accounts, 'changePassword').mockResolvedValue(undefined);
  const flows = Object.fromEntries(['signup','verify','setPhone','complete','getFlow','providerStart','providerCallback','selectAccount',
    'forgotPassword','resetPassword','createAccount','methods','accounts','linkMethod','unlinkMethod','contactsAdd','contactsRemove',
    'primaryStart','primaryConsent','primaryVerify'].map(name => [name, vi.fn().mockResolvedValue({ body: {} })]));
  flows.webPasswordLogin = vi.fn().mockResolvedValue(undefined);
  flows.forgotPassword.mockResolvedValue({ body: { state: 'verification_required', kind: 'recovery', flowId: ACCOUNT_ID, nextStep: 'email_verification', message: 'If eligible, verification instructions will be sent' } });
  flows.resetPassword.mockResolvedValue({ body: { state: 'password_changed' } });
  const sessions = { signInWithPassword: vi.fn(), refreshSession: vi.fn(), revokeSession: vi.fn(), revokeSessionWithOutcome: vi.fn() };
  const users = { findAccountByAuthUserId: vi.fn() };
  const moduleRef = await Test.createTestingModule({
    imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), PrismaModule, AuthModule],
    controllers: [AuthTestController], providers: [AuthTestMutationProbe],
  }).overrideProvider(ConfigService).useValue(config)
    .overrideProvider(PrismaService).useValue(database)
    .overrideProvider(UsersService).useValue(users)
    .overrideProvider(AccountSessionService).useValue(accounts)
    .overrideProvider(AuthFlowService).useValue(flows)
    .overrideProvider(AuthSessionService).useValue(sessions)
    .overrideProvider(IdentityProviderGateway).useValue({})
    .overrideProvider(IdentitySessionGateway).useValue({})
    .overrideProvider(SupabaseJwtVerifier).useValue({ verifyAccessToken: vi.fn().mockRejectedValue(new UnauthorizedException('Raw provider JWT is not a business credential')) })
    .compile();
  const app: INestApplication = moduleRef.createNestApplication();
  app.use(cookieParser()); app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  if (apiErrorFilter) app.useGlobalFilters(new ApiErrorFilter());
  await app.init();
  return { app, accounts, flows, sessions, verifier: { verifyAccessToken }, users, sessionRecords, prisma, validSession,
    validAccountRow, mutations: moduleRef.get(AuthTestMutationProbe).execute };
}
