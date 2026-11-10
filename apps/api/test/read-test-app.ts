import 'reflect-metadata';
import { UnauthorizedException, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { AuthSessionService } from '../src/auth/auth-session.service.js';
import { SupabaseJwtVerifier } from '../src/auth/supabase-jwt.verifier.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { SchedulingService } from '../src/scheduling/scheduling.service.js';

export const USER_ID = '11111111-1111-4111-8111-111111111111';
export const OTHER_ID = '22222222-2222-4222-8222-222222222222';
export const TUTOR_ID = '33333333-3333-4333-8333-333333333333';

// Test-only adapter emulates Prisma select rather than returning unrestricted rows.
export function project(row: Record<string, any>, select: Record<string, any>): Record<string, any> {
  return Object.fromEntries(Object.entries(select).map(([key, rule]) => {
    const value = row[key];
    return [key, rule === true || value == null ? value : Array.isArray(value)
      ? value.map((item) => project(item, rule.select)) : project(value, rule.select)];
  }));
}

export async function createReadTestApp() {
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
    VIDEO_PROCESSING_WORKER_ENABLED: 'false', ATTENDANCE_CLEANUP_ENABLED: 'false',
    CSRF_HMAC_KEY: Buffer.alloc(32, 7).toString('base64url'),
  };
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ConfigService).useValue({ get: (key: string) => values[key], getOrThrow: (key: string) => values[key] })
    .overrideProvider(PrismaService).useValue(Object.assign(Object.create(db), {
      $transaction: async (work: (tx: typeof db) => Promise<unknown>) => work(db),
      // Keep the authoritative accessor separate from each test's business-query mock.
      $queryRaw: async (parts: TemplateStringsArray, ...values: unknown[]) => {
        if (parts.join('?').includes('public.auth02_session_lookup')) {
          const session = await db.sessions.findUnique({
            where: { id: values[0] }, select: { user_id: true, not_after: true },
          });
          return session ? [{ auth_user_id: session.user_id, not_after: session.not_after }] : [];
        }
        return db.$queryRaw(parts, ...values);
      },
    }))
    .overrideProvider(AuthSessionService).useValue({})
    .overrideProvider(SupabaseJwtVerifier).useValue({ verifyAccessToken: vi.fn((token: string) => {
      if (token !== 'valid') throw new UnauthorizedException();
      return { authUserId: OTHER_ID, sessionId: TUTOR_ID, expiresAt: 2000000000 };
    }) }).compile();
  const app = module.createNestApplication();
  // HTTP boundary tests do not claim worker execution; scheduling has its own processor tests.
  vi.spyOn(module.get(SchedulingService), 'startWorker').mockImplementation(() => {});
  app.use(cookieParser());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.init();
  return { app, db, identity, profile };
}
