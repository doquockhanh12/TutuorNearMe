import { Module } from '@nestjs/common';
import { LessonsController } from './lessons.controller.js';
import { LessonsService } from './lessons.service.js';
import { IdentityVerificationGuard } from '../authorization/identity-verification.guard.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { CompletionController,FinanceDisputesController } from './completion.controller.js';
import { AttendanceCaptureService } from './attendance-capture.service.js';
import { CompletionService } from './completion.service.js';
import { TutorEvaluationService } from './tutor-evaluation.service.js';
import { AdminClassEvaluationController, AttendanceAppealsController, AttendanceDecisionsController, TutorClassEvaluationController } from './tutor-evaluation.controller.js';
@Module({ imports:[PaymentsModule],controllers: [LessonsController,CompletionController,FinanceDisputesController,AdminClassEvaluationController,AttendanceAppealsController,AttendanceDecisionsController,TutorClassEvaluationController], providers: [LessonsService,CompletionService,AttendanceCaptureService,TutorEvaluationService,IdentityVerificationGuard] })
export class LessonsModule {}
