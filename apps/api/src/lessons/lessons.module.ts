import { Module } from '@nestjs/common';
import { LessonsController } from './lessons.controller.js';
import { LessonsService } from './lessons.service.js';
import { IdentityVerificationGuard } from '../authorization/identity-verification.guard.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { CompletionController,FinanceDisputesController } from './completion.controller.js';
import { CompletionService } from './completion.service.js';
@Module({ imports:[PaymentsModule],controllers: [LessonsController,CompletionController,FinanceDisputesController], providers: [LessonsService,CompletionService,IdentityVerificationGuard] })
export class LessonsModule {}
