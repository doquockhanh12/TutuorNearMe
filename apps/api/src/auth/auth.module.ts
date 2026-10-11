
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import {
  ThrottlerGuard,
  ThrottlerModule,
} from '@nestjs/throttler';

import { UsersModule } from '../users/users.module.js';

import { AuthController } from './auth.controller.js';
import { AuthCookieService } from './auth-cookie.service.js';
import { AuthSessionService } from './auth-session.service.js';
import { CsrfGuard } from './csrf.guard.js';
import { CsrfService } from './csrf.service.js';
import { RolesGuard } from './roles.guard.js';
import { SessionValidityService } from './session-validity.service.js';
import { SessionRevocationService } from './session-revocation.service.js';
import { SupabaseAuthGuard } from './supabase-auth.guard.js';
import { SupabaseJwtVerifier } from './supabase-jwt.verifier.js';

@Module({
  imports: [
    UsersModule,

    ThrottlerModule.forRoot([
      {
        ttl: 60_000,
        limit: 120,
      },
    ]),
  ],

  controllers: [
    AuthController,
  ],

  providers: [
    AuthSessionService,
    SupabaseJwtVerifier,
    SessionValidityService,
    SessionRevocationService,
    CsrfService,
    AuthCookieService,

    // Authentication and authorization pipeline.
    // The order is security-sensitive.
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: SupabaseAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: CsrfGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
  ],

  exports: [
    SupabaseJwtVerifier,
    SessionValidityService,
    SessionRevocationService,
  ],
})
export class AuthModule {}
