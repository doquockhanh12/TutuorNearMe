
import 'reflect-metadata';

import {
  Controller,
  HttpCode,
  HttpStatus,
  Injectable,
  Post,
  Req,
  UnauthorizedException,
  ValidationPipe,
  type INestApplication,
} from '@nestjs/common';
import {
  ConfigModule,
  ConfigService,
} from '@nestjs/config';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { vi } from 'vitest';

import { AuthModule } from '../src/auth/auth.module.js';
import { AuthSessionService } from '../src/auth/auth-session.service.js';
import { Roles } from '../src/auth/roles.decorator.js';
import type {
  AuthenticatedRequest,
  AuthPrincipal,
} from '../src/auth/supabase-auth.guard.js';
import { SupabaseJwtVerifier } from '../src/auth/supabase-jwt.verifier.js';
import { PrismaModule } from '../src/prisma/prisma.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { UsersService } from '../src/users/users.service.js';

export const FRONTEND_ORIGIN =
  'http://localhost:5173';

export const AUTH_USER_ID =
  '11111111-1111-4111-8111-111111111111';

export const SESSION_ID =
  '22222222-2222-4222-8222-222222222222';

export const NEW_TOKENS = {
  accessToken: 'new-access-test-token',
  refreshToken: 'new-refresh-test-token',
  expiresIn: 300,
};

const verified = {
  authUserId: AUTH_USER_ID,
  sessionId: SESSION_ID,
  expiresAt:
    Math.floor(Date.now() / 1000) + 300,
};

/**
 * Test-only mutation probe.
 *
 * The spy is executed only after the global
 * authentication and authorization guards pass.
 */
@Injectable()
class AuthTestMutationProbe {
  readonly execute = vi.fn(
    (principal: AuthPrincipal) => ({
      accepted: true,
      userId: principal.userId,
      role: principal.role,
      transport:
        principal.authTransport ?? null,
    }),
  );
}

/**
 * Test-only HTTP controllers.
 *
 * These endpoints are not registered in
 * the production AppModule.
 */
@Controller('test-auth')
class AuthTestController {
  constructor(
    private readonly mutation:
      AuthTestMutationProbe,
  ) {}

  @Post('mutation')
  @Roles('learner')
  @HttpCode(HttpStatus.OK)
  mutate(
    @Req() request: AuthenticatedRequest,
  ) {
    if (!request.auth) {
      throw new UnauthorizedException(
        'Authentication required',
      );
    }

    return this.mutation.execute(
      request.auth,
    );
  }

  @Post('admin-mutation')
  @Roles('admin')
  @HttpCode(HttpStatus.OK)
  adminMutation(
    @Req() request: AuthenticatedRequest,
  ) {
    if (!request.auth) {
      throw new UnauthorizedException(
        'Authentication required',
      );
    }

    return this.mutation.execute(
      request.auth,
    );
  }
}

export async function createAuthTestApp(registryEnforced = false) {
  const values: Record<string, string> = {
    NODE_ENV: 'development',
    AUTH_SESSION_REGISTRY_MODE: registryEnforced ? 'enforced' : 'staged',
    AUTH_SESSION_ADMISSION_READY: registryEnforced ? 'true' : 'false',
    FRONTEND_URL: FRONTEND_ORIGIN,
    CSRF_HMAC_KEY:
      Buffer.alloc(32, 7).toString(
        'base64url',
      ),
  };

  const config = {
    get: (key: string) => values[key],

    getOrThrow: (key: string) => {
      const value = values[key];

      if (value === undefined) {
        throw new Error(
          `Missing test config: ${key}`,
        );
      }

      return value;
    },
  };

  /**
   * Supabase Auth operations are mocked.
   * No external authentication requests occur.
   */
  const sessions = {
    signInWithPassword:
      vi.fn().mockResolvedValue(
        NEW_TOKENS,
      ),

    refreshSession:
      vi.fn().mockResolvedValue(
        NEW_TOKENS,
      ),

    revokeSession:
      vi.fn().mockResolvedValue(
        undefined,
      ),
    revokeSessionWithOutcome: vi.fn().mockResolvedValue({ status: 'confirmed' }),
  };

  /**
   * Cryptographic verification is mocked here.
   *
   * Real signature verification is tested
   * separately in:
   *
   * test/supabase-jwt.verifier.spec.ts
   */
  const verifier = {
    verifyAccessToken: vi.fn(
      async (token: string) => {
        if (
          token === 'valid-access' ||
          token ===
            NEW_TOKENS.accessToken
        ) {
          return { ...verified };
        }

        throw new UnauthorizedException(
          'Invalid or expired session',
        );
      },
    ),
  };

  /**
   * The application user lookup is mocked.
   *
   * Role and status come from this service,
   * not from the JWT payload.
   */
  const users = {
    findByAuthUserId:
      vi.fn().mockResolvedValue({
        id: 'user-id',
        role: 'learner',
        status: 'active',
      }),
  };

  /**
   * Authoritative Supabase session record.
   *
   * The default session is active and belongs
   * to the authenticated JWT subject.
   *
   * not_after = null means no explicit
   * session-level expiration is configured.
   */
  const validSession = {
    user_id: AUTH_USER_ID,
    not_after: null as Date | null,
  };

  /**
   * Mock only the Prisma database adapter.
   *
   * SessionValidityService remains REAL.
   *
   * Tests can simulate:
   *
   * Active session:
   *   mockResolvedValue(validSession)
   *
   * Revoked session:
   *   mockResolvedValue(null)
   *
   * Wrong session owner:
   *   mockResolvedValue({
   *     user_id: 'other-user-id',
   *     not_after: null,
   *   })
   *
   * Database failure:
   *   mockRejectedValue(new Error('DB unavailable'))
   */
  const sessionRecords = {
    findUnique: vi.fn()
      .mockResolvedValue(validSession),
  };

  const prisma = {
    $queryRaw: vi.fn().mockResolvedValue([{
      auth_user_id: AUTH_USER_ID, admission_generation: 0n,
      min_generation: 0n, generation: 0n, revoked_at: null,
    }]),
    $transaction: vi.fn(),
    $connect: vi.fn()
      .mockResolvedValue(undefined),

    $disconnect: vi.fn()
      .mockResolvedValue(undefined),

    sessions: sessionRecords,
  };

  /**
   * Import the real AuthModule.
   *
   * The actual global guards are exercised:
   *
   * 1. ThrottlerGuard
   * 2. SupabaseAuthGuard
   * 3. CsrfGuard
   * 4. RolesGuard
   *
   * Within SupabaseAuthGuard:
   *
   * JWT verification
   * -> SessionValidityService
   * -> UsersService
   */
  const moduleRef =
    await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
        }),

        PrismaModule,
        AuthModule,
      ],

      controllers: [
        AuthTestController,
      ],

      providers: [
        AuthTestMutationProbe,
      ],
    })
      .overrideProvider(ConfigService)
      .useValue(config)

      .overrideProvider(PrismaService)
      .useValue(Object.assign(Object.create(prisma), {
        // Session lookup and registry reads have distinct fixtures/failure controls.
        $queryRaw: async (parts: TemplateStringsArray, ...values: unknown[]) => {
          if (parts.join('?').includes('public.auth02_session_lookup')) {
            const session = await sessionRecords.findUnique({
              where: { id: values[0] }, select: { user_id: true, not_after: true },
            });
            return session ? [{ auth_user_id: session.user_id, not_after: session.not_after }] : [];
          }
          return prisma.$queryRaw(parts, ...values);
        },
      }))

      .overrideProvider(UsersService)
      .useValue(users)

      .overrideProvider(AuthSessionService)
      .useValue(sessions)

      .overrideProvider(SupabaseJwtVerifier)
      .useValue(verifier)

      .compile();

  const mutationProbe =
    moduleRef.get(
      AuthTestMutationProbe,
    );

  const app: INestApplication =
    moduleRef.createNestApplication();

  app.use(cookieParser());

  app.setGlobalPrefix('api');

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  await app.init();

  return {
    app,
    sessions,
    verifier,
    users,

    /**
     * Controllable database session mock.
     *
     * Test files may change its behavior
     * after the NestJS test app is created.
     */
    sessionRecords,
    prisma,

    /**
     * The default session fixture.
     */
    validSession,

    /**
     * Spy used to prove that rejected
     * requests never reach business logic.
     */
    mutations:
      mutationProbe.execute,
  };
}
