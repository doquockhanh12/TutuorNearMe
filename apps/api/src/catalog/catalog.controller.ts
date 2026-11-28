// apps/api/src/catalog/catalog.controller.ts

import { Controller, Get, Query } from '@nestjs/common';

import { CatalogService } from './catalog.service.js';
import { SchoolCatalogQueryDto } from './school-catalog-query.dto.js';
import { SchoolCatalogService } from './school-catalog.service.js';

@Controller('catalog')
export class CatalogController {
  constructor(
    private readonly catalogService: CatalogService,
    private readonly schoolCatalogService: SchoolCatalogService,
  ) {}

  @Get('schools')
  getSchools(@Query() query: SchoolCatalogQueryDto) {
    return this.schoolCatalogService.listSelectable(query);
  }

    @Get('disciplines')
    getDisciplines() {
        return this.catalogService.getDisciplines();
    }
    @Get('education-levels')
    getEducationLevels() {
        return this.catalogService.getEducationLevels();
    }

    @Get('skill-levels')
    getSkillLevels() {
        return this.catalogService.getSkillLevels();
    }
}
