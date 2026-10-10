import 'reflect-metadata';

import { UnauthorizedException, ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { vi } from 'vitest';

import { AuthModule } from '../src/auth/auth.module.js';
import { AuthSessionService } from '../src/auth/auth-session.service.js';
import { SupabaseJwtVerifier } from '../src/auth/supabase-jwt.verifier.js';
import { PrismaModule } from '../src/prisma/prisma.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { UsersService } from '../src/users/users.service.js';

export const FRONTEND_ORIGIN = 'http://localhost:5173';
export const NEW_TOKENS = {
  accessToken: 'new-access-test-token',
  refreshToken: 'new-refresh-test-token',
  expiresIn: 300,
};

const verified = {
  authUserId: '11111111-1111-4111-8111-111111111111',
  sessionId: '22222222-2222-4222-8222-222222222222',
  expiresAt: Math.floor(Date.now() / 1000) + 300,
};

export async function createAuthTestApp() {
  const values: Record<string, string> = {
    NODE_ENV: 'development',
    FRONTEND_URL: FRONTEND_ORIGIN,
    CSRF_HMAC_KEY: Buffer.alloc(32, 7).toString('base64url'),
  };

  const config = {
    get: (key: string) => values[key],
    getOrThrow: (key: string) => {
      const value = values[key];
      if (value === undefined) throw new Error(`Missing test config: ${key}`);
      return value;
    },
  };

  const sessions = {
    signInWithPassword: vi.fn().mockResolvedValue(NEW_TOKENS),
    refreshSession: vi.fn().mockResolvedValue(NEW_TOKENS),
    revokeSession: vi.fn().mockResolvedValue(undefined),
  };

  const verifier = {
    verifyAccessToken: vi.fn(async (token: string) => {
      if (token === 'valid-access' || token === NEW_TOKENS.accessToken) {
        return verified;
      }
      throw new UnauthorizedException('Invalid or expired session');
    }),
  };

  const users = {
    findByAuthUserId: vi.fn().mockResolvedValue({
      id: 'user-id',
      role: 'learner',
      status: 'active',
    }),
  };

  // Import the real AuthModule so the test exercises actual APP_GUARD wiring.
  // Replace every external dependency; no Supabase or database calls are made.
  const moduleRef = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
      PrismaModule,
      AuthModule,
    ],
  })
    .overrideProvider(ConfigService).useValue(config)
    .overrideProvider(PrismaService).useValue({
      $connect: vi.fn(),
      $disconnect: vi.fn(),
    })
    .overrideProvider(UsersService).useValue(users)
    .overrideProvider(AuthSessionService).useValue(sessions)
    .overrideProvider(SupabaseJwtVerifier).useValue(verifier)
    .compile();

  const app: INestApplication = moduleRef.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }));
  await app.init();

  return { app, sessions, verifier, users };
}
