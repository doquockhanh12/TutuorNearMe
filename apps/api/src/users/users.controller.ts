import { Controller, Get, Header, Query } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser, NoQueryDto } from '../common/read-api.js';
import { UsersService } from './users.service.js';

@Controller('users')
@Roles('learner', 'tutor', 'admin', 'super_admin')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get('me/profile')
  @Header('Cache-Control', 'private, no-store')
  getProfile(@CurrentUser() user: AuthPrincipal, @Query() _query: NoQueryDto) {
    return this.users.getOwnProfile(user.userId);
  }
}