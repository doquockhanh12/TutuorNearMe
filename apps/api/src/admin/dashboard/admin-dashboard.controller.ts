import { Controller, Get, Header, Query } from '@nestjs/common';
import { CurrentUser, NoQueryDto } from '../../common/read-api.js';
import type { AuthPrincipal } from '../../auth/supabase-auth.guard.js';
import { Roles } from '../../auth/roles.decorator.js';
import { AdminDashboardService } from './admin-dashboard.service.js';

@Controller('admin/dashboard')
@Roles('admin')
export class AdminDashboardController {
  constructor(private readonly service: AdminDashboardService) {}
  @Get() @Header('Cache-Control','private, no-store')
  getDashboard(@CurrentUser() actor: AuthPrincipal, @Query() _query: NoQueryDto) { return this.service.overview(actor); }
}
