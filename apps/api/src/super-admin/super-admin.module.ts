import { Module } from '@nestjs/common';
import { SuperAdminController } from './super-admin.controller.js';
import { SuperAdminService } from './super-admin.service.js';
import { SuperAdminSystemService } from './super-admin-system.service.js';

@Module({
  controllers: [SuperAdminController],
  providers: [SuperAdminService, SuperAdminSystemService],
})
export class SuperAdminModule {}
