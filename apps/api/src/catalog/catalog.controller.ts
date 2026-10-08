// apps/api/src/catalog/catalog.controller.ts

import { Controller, Get } from '@nestjs/common';

import { CatalogService } from './catalog.service.js';

@Controller('catalog')
export class CatalogController {
  constructor(private readonly catalogService: CatalogService) {}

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