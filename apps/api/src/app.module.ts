
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { HealthModule } from './health/health.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { CatalogModule } from './catalog/catalog.module.js';
import { ProvisioningModule } from './auth/provisioning/provisioning.module.js';
import { AuthModule } from './auth/auth.module.js';
import { TutorsModule } from './tutors/tutors.module.js';
import { RequestsModule } from './requests/requests.module.js';
import { LessonsModule } from './lessons/lessons.module.js';
import { WalletModule } from './wallet/wallet.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { ClassesModule } from './classes/classes.module.js';
import { LearnersModule } from './learners/learners.module.js';
import { IdentityModule } from './identity/identity.module.js';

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
    ProvisioningModule,
    TutorsModule,
    RequestsModule,
    LessonsModule,
    WalletModule,
    NotificationsModule,
    ClassesModule,
    LearnersModule,
    IdentityModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
