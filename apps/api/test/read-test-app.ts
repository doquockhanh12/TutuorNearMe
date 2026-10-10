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
  const identity = { role: 'learner', status: 'active' };
  const profile = { id: USER_ID, role: 'learner', full_name: 'Self', display_name: 'Self',
    email: 'self@test.invalid', phone_e164: null, user_addresses: [], learner_profiles: null,
    auth_user_id: OTHER_ID, legal_name: 'private', metadata: { secret: 'private' } };
  const db = {
    public_users: { findUnique: vi.fn(({ where, select }) => where.auth_user_id
      ? { id: USER_ID, ...identity } : where.id === USER_ID ? project(profile, select) : null) },
    tutor_profiles: { findUnique: vi.fn().mockResolvedValue(null) },
    tutoring_requests: { findMany: vi.fn().mockResolvedValue([]), findFirst: vi.fn().mockResolvedValue(null) },
    lessons: { findMany: vi.fn().mockResolvedValue([]), findFirst: vi.fn().mockResolvedValue(null) },
    ledger_entries: { findMany: vi.fn().mockResolvedValue([]) },
    notifications: { findMany: vi.fn().mockResolvedValue([]) },
    $queryRaw: vi.fn().mockResolvedValue([]),
  };
  const values: Record<string, string> = {
    NODE_ENV: 'development', FRONTEND_URL: 'http://localhost:5173',
    CSRF_HMAC_KEY: Buffer.alloc(32, 7).toString('base64url'),
  };
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ConfigService).useValue({ get: (key: string) => values[key], getOrThrow: (key: string) => values[key] })
    .overrideProvider(PrismaService).useValue(db)
    .overrideProvider(AuthSessionService).useValue({})
    .overrideProvider(SupabaseJwtVerifier).useValue({ verifyAccessToken: vi.fn((token: string) => {
      if (token !== 'valid') throw new UnauthorizedException();
      return { authUserId: OTHER_ID, sessionId: TUTOR_ID, expiresAt: 2000000000 };
    }) }).compile();
  const app = module.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.init();
  return { app, db, identity, profile };
}
