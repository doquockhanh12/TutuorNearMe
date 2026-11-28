import { Body, Controller, Delete, Get, Header, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser, NoQueryDto } from '../common/read-api.js';
import { AdminSchoolCatalogQueryDto, ArchiveSchoolCatalogDto, CreateSchoolCatalogDto, EditSchoolCatalogDto } from './admin-school-catalog.dto.js';
import { AdminSchoolCatalogService } from './admin-school-catalog.service.js';

@Controller('admin/catalog/schools')
@Roles('admin')
export class AdminSchoolCatalogController {
  constructor(private readonly schools: AdminSchoolCatalogService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@CurrentUser() actor: AuthPrincipal, @Query() query: AdminSchoolCatalogQueryDto) {
    return this.schools.list(actor, query);
  }

  @Post()
  @Header('Cache-Control', 'private, no-store')
  create(@CurrentUser() actor: AuthPrincipal, @Body() input: CreateSchoolCatalogDto, @Query() _query: NoQueryDto) {
    return this.schools.create(actor, input);
  }

  @Patch(':schoolId')
  @Header('Cache-Control', 'private, no-store')
  update(@CurrentUser() actor: AuthPrincipal, @Param('schoolId', new ParseUUIDPipe()) schoolId: string,
    @Body() input: EditSchoolCatalogDto, @Query() _query: NoQueryDto) {
    return this.schools.update(actor, schoolId, input);
  }

  @Delete(':schoolId')
  @Header('Cache-Control', 'private, no-store')
  archive(@CurrentUser() actor: AuthPrincipal, @Param('schoolId', new ParseUUIDPipe()) schoolId: string,
    @Body() input: ArchiveSchoolCatalogDto, @Query() _query: NoQueryDto) {
    return this.schools.archive(actor, schoolId, input);
  }
}
