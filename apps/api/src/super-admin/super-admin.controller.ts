import {
  Body, Controller, Get, Header, HttpCode, HttpStatus, Param, ParseUUIDPipe,
  Patch, Post, Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser, NoQueryDto } from '../common/read-api.js';
import { AdminDirectoryQueryDto } from './dto/admin-directory-query.dto.js';
import { ChangeAdminStatusDto } from './dto/change-admin-status.dto.js';
import { CreateAdminDto } from './dto/create-admin.dto.js';
import { SuperAdminService } from './super-admin.service.js';
import { SuperAdminAuditQueryDto, UpdateSystemSettingsDto } from './dto/super-admin-system.dto.js';
import { SuperAdminSystemService } from './super-admin-system.service.js';

@Controller('super-admin')
@Roles('super_admin')
export class SuperAdminController {
  constructor(private readonly service: SuperAdminService, private readonly system: SuperAdminSystemService) {}

  @Get('settings')
  @Header('Cache-Control', 'private, no-store')
  settings(@CurrentUser() actor: AuthPrincipal, @Query() _query: NoQueryDto) {
    return this.system.settings(actor);
  }

  @Patch('settings')
  @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  updateSettings(@CurrentUser() actor: AuthPrincipal, @Body() body: UpdateSystemSettingsDto, @Query() _query: NoQueryDto) {
    return this.system.updateSettings(actor, body);
  }

  @Get('audit')
  @Header('Cache-Control', 'private, no-store')
  audit(@CurrentUser() actor: AuthPrincipal, @Query() query: SuperAdminAuditQueryDto) {
    return this.system.audit(actor, query);
  }

  @Get('admins')
  @Header('Cache-Control', 'private, no-store')
  list(@CurrentUser() actor: AuthPrincipal, @Query() query: AdminDirectoryQueryDto) {
    return this.service.listAdmins(actor, query);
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
