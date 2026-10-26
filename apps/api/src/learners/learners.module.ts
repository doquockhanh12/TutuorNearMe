
import { Module } from '@nestjs/common';
import { LearnersController } from './learners.controller.js';
import { LearnersService } from './learners.service.js';
import { SavedTutorsController } from './saved-tutors.controller.js';
import { SavedTutorsService } from './saved-tutors.service.js';
import { SavedOfferingsController } from './saved-offerings.controller.js';
import { SavedOfferingsService } from './saved-offerings.service.js';
import { LocationModule } from '../common/location.module.js';

@Module({
  imports: [LocationModule],
  controllers: [LearnersController, SavedTutorsController, SavedOfferingsController],
  providers: [LearnersService, SavedTutorsService, SavedOfferingsService],
})
export class LearnersModule {}
