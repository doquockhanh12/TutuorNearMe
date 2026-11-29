
import { IdentityVerificationGuard } from '../authorization/identity-verification.guard.js';
import { Module } from '@nestjs/common';
import { ClassesReadController } from './classes-read.controller.js';
import { ClassesReadService } from './classes-read.service.js';
import { ClassesController } from './classes.controller.js';
import { ClassesService } from './classes.service.js';
import { LearnerClassCancellationController } from './learner-class-cancellation.controller.js';
import { LearnerClassCancellationService } from './learner-class-cancellation.service.js';
import { ClassManagementController } from './class-management.controller.js';
import { OfferingsController } from '../offerings/offerings.controller.js';
import { ClassCreationGuard } from './class-creation.guard.js';
import { SchedulingModule } from '../scheduling/scheduling.module.js';
import { LocationModule } from '../common/location.module.js';
import { RenewalRemindersService } from './renewal-reminders.service.js';
import { RestrictedClassCleanupService } from './restricted-class-cleanup.service.js';
import { ClassPostReportsController } from './class-post-reports.controller.js';
import { ClassPostReportsService } from './class-post-reports.service.js';

@Module({
  imports: [SchedulingModule, LocationModule],
  controllers: [ClassesController, ClassesReadController, LearnerClassCancellationController, ClassManagementController, OfferingsController, ClassPostReportsController],
  providers: [ClassesReadService, IdentityVerificationGuard, ClassCreationGuard, ClassesService, LearnerClassCancellationService, RenewalRemindersService, RestrictedClassCleanupService, ClassPostReportsService],
  exports: [ClassesService],
})
export class ClassesModule {}
