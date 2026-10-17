import {
  Body, Controller, Get, Header, HttpCode, HttpStatus, Param, ParseUUIDPipe,
  Patch, Post, Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser } from '../common/read-api.js';
import { AdminDirectoryQueryDto } from './dto/admin-directory-query.dto.js';
import { ChangeAdminStatusDto } from './dto/change-admin-status.dto.js';
import { CreateAdminDto } from './dto/create-admin.dto.js';
import { SuperAdminService } from './super-admin.service.js';

@Controller('super-admin')
@Roles('super_admin')
export class SuperAdminController {
  constructor(private readonly service: SuperAdminService) {}

  @Get('admins')
  @Header('Cache-Control', 'private, no-store')
  list(@Query() query: AdminDirectoryQueryDto) {
    return this.service.listAdmins(query);
  }

  @Post('admins')
  @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  create(@CurrentUser() actor: AuthPrincipal, @Body() dto: CreateAdminDto) {
    return this.service.createAdmin(actor, dto);
  }

  @Patch('admins/:id/lock')
  @Header('Cache-Control', 'private, no-store')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  lock(
    @CurrentUser() actor: AuthPrincipal,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: ChangeAdminStatusDto,
  ) {
    return this.service.changeStatus(actor, id, 'suspended', body);
  }

  @Patch('admins/:id/unlock')
  @Header('Cache-Control', 'private, no-store')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  unlock(
    @CurrentUser() actor: AuthPrincipal,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: ChangeAdminStatusDto,
  ) {
    return this.service.changeStatus(actor, id, 'active', body);
  }
}