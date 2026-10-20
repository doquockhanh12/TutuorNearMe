import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser, PageQueryDto } from '../common/read-api.js';
import { AppealsService } from './appeals.service.js';
import { CreateAppealDto } from './dto/create-appeal.dto.js';
import { AppealResponseDto } from './dto/appeal-response.dto.js';

@Controller('appeals')
@Roles('learner', 'tutor')
export class AppealsController {
  constructor(private readonly appeals: AppealsService) {}

  @Get('issues') eligibleIssues(@CurrentUser() actor: AuthPrincipal, @Query() query: PageQueryDto) { return this.appeals.eligibleIssues(actor, query); }
  @Get() list(@CurrentUser() actor: AuthPrincipal, @Query() query: PageQueryDto) { return this.appeals.list(actor, query); }
  @Get(':id') detail(@CurrentUser() actor: AuthPrincipal, @Param('id', ParseUUIDPipe) id: string) { return this.appeals.detail(actor, id); }
  @Post() create(@CurrentUser() actor: AuthPrincipal, @Body() input: CreateAppealDto) { return this.appeals.create(actor, input); }
  @Post(':id/responses')
  respond(@CurrentUser() actor: AuthPrincipal, @Param('id', ParseUUIDPipe) id: string, @Body() input: AppealResponseDto) {
    return this.appeals.respond(actor, id, input);
  }
}
