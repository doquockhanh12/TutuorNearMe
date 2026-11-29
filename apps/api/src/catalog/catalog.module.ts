// apps/api/src/catalog/catalog.module.ts

import { Module } from '@nestjs/common';

import { AdminDataService } from '../admin/admin-data.service.js';
import { AdminEducationContentController } from './admin-education-content.controller.js';
import { AdminSchoolCatalogController } from './admin-school-catalog.controller.js';
import { AdminSchoolCatalogService } from './admin-school-catalog.service.js';
import { CatalogController } from './catalog.controller.js';
import { CatalogService } from './catalog.service.js';
import { SchoolCatalogService } from './school-catalog.service.js';

@Module({
  controllers: [CatalogController, AdminSchoolCatalogController, AdminEducationContentController],
  providers: [CatalogService, SchoolCatalogService, AdminDataService, AdminSchoolCatalogService],
})
export class CatalogModule {}
