import { Module } from '@nestjs/common';
import { LessonsController } from './lessons.controller.js';
import { LessonsService } from './lessons.service.js';
import { IdentityVerificationGuard } from '../authorization/identity-verification.guard.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { AppealsModule } from '../appeals/appeals.module.js';
import { CompletionController,FinanceDisputesController } from './completion.controller.js';
import { AttendanceCaptureService } from './attendance-capture.service.js';
import { AbsenceNoticesController } from './absence-notices.controller.js';
import { AbsenceNoticesService } from './absence-notices.service.js';
import { ClassTerminationAuditController, ClassTerminationController, ClassTerminationService } from './class-termination.js';
import { ClassAbsenceAdjudicationController, ClassAbsenceAdjudicationService } from './class-absence-adjudication.js';
import { LessonMaterialsController } from './lesson-materials.controller.js';
import { LessonMaterialsService } from './lesson-materials.service.js';
import { CompletionService } from './completion.service.js';
import { TutorEvaluationService } from './tutor-evaluation.service.js';
import { AdminClassEvaluationController, AttendanceAppealsController, AttendanceDecisionsController, TutorClassEvaluationController } from './tutor-evaluation.controller.js';
import { SecurityScanModule } from '../security/security-scan.module.js';
@Module({ imports:[PaymentsModule,AppealsModule,SecurityScanModule],controllers: [LessonsController,AbsenceNoticesController,ClassTerminationController,ClassTerminationAuditController,ClassAbsenceAdjudicationController,LessonMaterialsController,CompletionController,FinanceDisputesController,AdminClassEvaluationController,AttendanceAppealsController,AttendanceDecisionsController,TutorClassEvaluationController], providers: [LessonsService,AbsenceNoticesService,ClassTerminationService,ClassAbsenceAdjudicationService,LessonMaterialsService,CompletionService,AttendanceCaptureService,TutorEvaluationService,IdentityVerificationGuard] })
export class LessonsModule {}
