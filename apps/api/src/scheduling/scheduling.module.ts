import { Module } from '@nestjs/common';
import { SchedulingService } from './scheduling.service.js';
import { SchedulingRoutingService } from './scheduling-routing.service.js';
import { LocationModule } from '../common/location.module.js';

@Module({ imports: [LocationModule], providers: [SchedulingService, SchedulingRoutingService], exports: [SchedulingService, SchedulingRoutingService] })
export class SchedulingModule {}
