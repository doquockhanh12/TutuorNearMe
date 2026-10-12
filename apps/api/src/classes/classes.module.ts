
import { IdentityVerificationGuard } from '../authorization/identity-verification.guard.js';
import { Module } from '@nestjs/common';
import { ClassesReadController } from './classes-read.controller.js';
import { ClassesReadService } from './classes-read.service.js';
import { ClassesController } from './classes.controller.js';
import { ClassesService } from './classes.service.js';
import { LearnerClassCancellationController } from './learner-class-cancellation.controller.js';
import { LearnerClassCancellationService } from './learner-class-cancellation.service.js';

@Module({
  controllers: [ClassesController, ClassesReadController, LearnerClassCancellationController],
  providers: [ClassesReadService, IdentityVerificationGuard, ClassesService, LearnerClassCancellationService],
})
export class ClassesModule {}
