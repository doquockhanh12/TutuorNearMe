import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';

import { UsersModule } from '../users/users.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PostgresThrottlerStorage } from '../common/postgres-throttler-storage.js';
import { AuthAdmissionGuard } from './auth-admission.guard.js';

import { AuthController } from './auth.controller.js';
import { AuthLifecycleController } from './auth-lifecycle.controller.js';
import { AuthOnboardingController } from './auth-onboarding.controller.js';
import { AuthRealtimeController } from './auth-realtime.controller.js';
import { AccountSessionService } from './account-session.service.js';
import { AuthFlowService } from './auth-flow.service.js';
import { AuthTransportService } from './auth-transport.service.js';
import { IdentityProviderGateway } from './identity-provider.gateway.js';
import { IdentitySessionGateway } from './identity-session.gateway.js';
import { OtpDeliveryModule } from './otp/otp-delivery.module.js';
import { AuthCookieService } from './auth-cookie.service.js';
import { AuthSessionService } from './auth-session.service.js';
import { CsrfGuard } from './csrf.guard.js';
import { CsrfService } from './csrf.service.js';
import { RolesGuard } from './roles.guard.js';
import { RolePoliciesController } from './role-policies.controller.js';
import { SessionValidityService } from './session-validity.service.js';
import { SessionRevocationService } from './session-revocation.service.js';
import { SupabaseAuthGuard } from './supabase-auth.guard.js';
import { SupabaseJwtVerifier } from './supabase-jwt.verifier.js';

@Module({
  imports: [
    UsersModule,
    PrismaModule,
    OtpDeliveryModule,

    ThrottlerModule.forRootAsync({
      imports: [PrismaModule],
      inject: [ConfigService, PrismaService],
      useFactory: (config: ConfigService, prisma: PrismaService) => ({
        throttlers: [{ ttl: 60_000, limit: 120 }],
        ...(config.get<string>('NODE_ENV') === 'production'
          ? { storage: new PostgresThrottlerStorage(prisma) }
          : {}),
      }),
    }),
  ],

  controllers: [AuthController, AuthLifecycleController, AuthOnboardingController, AuthRealtimeController, RolePoliciesController],

  providers: [
    AuthSessionService,
    AccountSessionService,
    AuthFlowService,
    AuthTransportService,
    IdentityProviderGateway,
    IdentitySessionGateway,
    SupabaseJwtVerifier,
    SessionValidityService,
    SessionRevocationService,
    CsrfService,
    AuthCookieService,

    // Authentication and authorization pipeline.
    // The order is security-sensitive.
    {
      provide: APP_GUARD,
      useClass: AuthAdmissionGuard,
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
    AccountSessionService,
  ],
})
export class AuthModule {}
