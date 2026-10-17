import { Module } from '@nestjs/common';
import { MessagingController } from './messaging.controller.js';
import { MessagingService } from './messaging.service.js';
import { ClassesModule } from '../classes/classes.module.js';
import { IdentityVerificationGuard } from '../authorization/identity-verification.guard.js';
import { InvitationLifecycleController } from './invitation-lifecycle.controller.js';
@Module({imports:[ClassesModule],controllers:[MessagingController,InvitationLifecycleController],providers:[MessagingService,IdentityVerificationGuard]})
export class MessagingModule {}
