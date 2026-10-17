
import { Module } from '@nestjs/common';
import { LearnersController } from './learners.controller.js';
import { LearnersService } from './learners.service.js';
import { SavedTutorsController } from './saved-tutors.controller.js';
import { SavedTutorsService } from './saved-tutors.service.js';

@Module({
  controllers: [LearnersController, SavedTutorsController],
  providers: [LearnersService, SavedTutorsService],
})
export class LearnersModule {}
