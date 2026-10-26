import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser, NoQueryDto, PageQueryDto } from '../common/read-api.js';
import { AppealsService } from './appeals.service.js';
import { CreateAppealDto } from './dto/create-appeal.dto.js';
import { AppealResponseDto } from './dto/appeal-response.dto.js';

@Controller('appeals')
@Roles('learner', 'tutor')
export class AppealsController {
  constructor(private readonly appeals: AppealsService) {}

  @Get('issues') @Header('Cache-Control', 'private, no-store')
  eligibleIssues(@CurrentUser() actor: AuthPrincipal, @Query() query: PageQueryDto) { return this.appeals.eligibleIssues(actor, query); }
  @Get() @Header('Cache-Control', 'private, no-store')
  list(@CurrentUser() actor: AuthPrincipal, @Query() query: PageQueryDto) { return this.appeals.list(actor, query); }
  @Get(':id') @Header('Cache-Control', 'private, no-store')
  detail(@CurrentUser() actor: AuthPrincipal, @Param('id', ParseUUIDPipe) id: string, @Query() _query: NoQueryDto) { return this.appeals.detail(actor, id); }
  @Post() @Header('Cache-Control', 'private, no-store')
  create(@CurrentUser() actor: AuthPrincipal, @Body() input: CreateAppealDto, @Query() _query: NoQueryDto) { return this.appeals.create(actor, input); }
  @Post(':id/responses') @Header('Cache-Control', 'private, no-store')
  respond(@CurrentUser() actor: AuthPrincipal, @Param('id', ParseUUIDPipe) id: string, @Body() input: AppealResponseDto, @Query() _query: NoQueryDto) {
    return this.appeals.respond(actor, id, input);
  }
}
