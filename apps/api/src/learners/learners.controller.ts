
import { Body, Controller, Get, Header, Patch, Query } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser, NoQueryDto } from '../common/read-api.js';
import { UpdateLearnerProfileDto } from './dto/update-learner-profile.dto.js';
import { LearnersService } from './learners.service.js';

@Controller('learners')
@Roles('learner')
export class LearnersController {
  constructor(private readonly learners: LearnersService) {}

  @Get('me/profile')
  @Header('Cache-Control', 'private, no-store')
  getOwnProfile(
    @CurrentUser() user: AuthPrincipal,
    @Query() _query: NoQueryDto,
  ) {
    return this.learners.getOwnProfile(user.userId);
  }

  @Patch('me/profile')
  @Header('Cache-Control', 'private, no-store')
  updateOwnProfile(
    @CurrentUser() user: AuthPrincipal,
    @Body() body: UpdateLearnerProfileDto,
  ) {
    return this.learners.updateOwnProfile(user.userId, body);
  }
}
