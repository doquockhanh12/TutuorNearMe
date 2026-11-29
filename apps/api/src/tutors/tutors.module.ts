import { IdentityVerificationGuard } from '../authorization/identity-verification.guard.js';
import { TutorDiscoveryController } from './discovery/tutor-discovery.controller.js';
import { TutorDiscoveryService } from './discovery/tutor-discovery.service.js';
import { OfferingReportsController } from './discovery/offering-reports.controller.js';
import { OfferingReportsService } from './discovery/offering-reports.service.js';
import { Module } from '@nestjs/common';
import { TutorsController } from './tutors.controller.js';
import { TutorsService } from './tutors.service.js';
import { LocationModule } from '../common/location.module.js';
import { TutorDocumentsController } from './tutor-documents.controller.js';
import { TutorDocumentsService } from './tutor-documents.service.js';
import { CredentialReviewController, CredentialPublicationController, PublishedCredentialsController } from './credential-review.controller.js';
import { CredentialReviewService } from './credential-review.service.js';
import { TutorVideosController, TutorPublishedVideosController, TutorVideoReviewsController } from './tutor-videos.controller.js';
import { TutorVideosService } from './tutor-videos.service.js';
import { VideoProcessingService } from './video-processing.service.js';

@Module({ imports: [LocationModule], controllers: [TutorsController, TutorDiscoveryController, TutorDocumentsController,
  CredentialReviewController, CredentialPublicationController, PublishedCredentialsController,
  TutorVideosController, TutorPublishedVideosController, TutorVideoReviewsController, OfferingReportsController],
  providers: [TutorsService, TutorDiscoveryService, TutorDocumentsService, CredentialReviewService, TutorVideosService,
    VideoProcessingService, IdentityVerificationGuard, OfferingReportsService] })
export class TutorsModule {}
