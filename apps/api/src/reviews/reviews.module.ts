import { Module } from '@nestjs/common';
import { IdentityVerificationGuard } from '../authorization/identity-verification.guard.js';
import { ReviewsController } from './reviews.controller.js';
import { ReviewsService } from './reviews.service.js';
@Module({controllers:[ReviewsController],providers:[ReviewsService,IdentityVerificationGuard]})
export class ReviewsModule {}
