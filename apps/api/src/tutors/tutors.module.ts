import { IdentityVerificationGuard } from '../authorization/identity-verification.guard.js';
import { TutorDiscoveryController } from './discovery/tutor-discovery.controller.js';
import { TutorDiscoveryService } from './discovery/tutor-discovery.service.js';
import { Module } from '@nestjs/common';
import { TutorsController } from './tutors.controller.js';
import { TutorsService } from './tutors.service.js';
import { LocationModule } from '../common/location.module.js';

@Module({ imports: [LocationModule], controllers: [TutorsController, TutorDiscoveryController], providers: [TutorsService, TutorDiscoveryService, IdentityVerificationGuard] })
export class TutorsModule {}
