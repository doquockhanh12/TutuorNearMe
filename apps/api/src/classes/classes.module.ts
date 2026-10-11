
import { Module } from '@nestjs/common';
import { ClassesController } from './classes.controller.js';
import { ClassesService } from './classes.service.js';
import { LearnerClassCancellationController } from './learner-class-cancellation.controller.js';
import { LearnerClassCancellationService } from './learner-class-cancellation.service.js';

@Module({
  controllers: [ClassesController, LearnerClassCancellationController],
  providers: [ClassesService, LearnerClassCancellationService],
})
export class ClassesModule {}
