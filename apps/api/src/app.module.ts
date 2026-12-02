
import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { ApiErrorFilter } from './common/api-error.filter.js';
import { RuntimeMetricsService } from './common/runtime-metrics.service.js';
import { MessagingModule } from './messaging/messaging.module.js';
import { ReviewsModule } from './reviews/reviews.module.js';

import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { HealthModule } from './health/health.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { CatalogModule } from './catalog/catalog.module.js';
import { AuthScopeMiddleware } from './auth/auth-scope.js';
import { AuthModule } from './auth/auth.module.js';
import { TutorsModule } from './tutors/tutors.module.js';
import { RequestsModule } from './requests/requests.module.js';
import { LessonsModule } from './lessons/lessons.module.js';
import { WalletModule } from './wallet/wallet.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { ClassesModule } from './classes/classes.module.js';
import { LearnersModule } from './learners/learners.module.js';
import { IdentityModule } from './identity/identity.module.js';
import { AdminModule } from './admin/admin.module.js';
import { SuperAdminModule } from './super-admin/super-admin.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { AppealsModule } from './appeals/appeals.module.js';
import { PostSettlementSupportModule } from './post-settlement-support/post-settlement-support.module.js';
import { TutorRewardsModule } from './tutor-rewards/tutor-rewards.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
    }),
    HealthModule,
    PrismaModule,
    CatalogModule,
    AuthModule,
    // Static /tutors/me/offerings/:id must precede public /tutors/:tutorId/offerings/:id.
    ClassesModule,
    TutorsModule,
    RequestsModule,
    LessonsModule,
    WalletModule,
    PaymentsModule,
    AppealsModule,
    PostSettlementSupportModule,
    TutorRewardsModule,
    NotificationsModule,
    LearnersModule,
    IdentityModule,
    MessagingModule,
    ReviewsModule,
    AdminModule,
    SuperAdminModule,
  ],
  controllers: [AppController],
  providers: [AppService, RuntimeMetricsService, { provide: APP_FILTER, useClass: ApiErrorFilter }],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(AuthScopeMiddleware).forRoutes('{*path}');
  }
}
