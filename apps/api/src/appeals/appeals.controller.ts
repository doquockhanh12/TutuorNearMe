import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser, NoQueryDto, PageQueryDto } from '../common/read-api.js';
import { AppealsService } from './appeals.service.js';
import { CreateAppealDto } from './dto/create-appeal.dto.js';
import { AppealResponseDto } from './dto/appeal-response.dto.js';
import { IsOptional, IsUUID } from 'class-validator';

class AppealIssuesQueryDto extends PageQueryDto {
  @IsOptional() @IsUUID() lessonId?: string;
  @IsOptional() @IsUUID() requestId?: string;
}

export class AcceptAppealDecisionDto {
  @IsUUID('4') operationId!: string;
  @IsUUID('4') decisionId!: string;
}

@Controller('appeals')
@Roles('learner', 'tutor')
export class AppealsController {
  constructor(private readonly appeals: AppealsService) {}

  @Get('issues') @Header('Cache-Control', 'private, no-store')
  eligibleIssues(@CurrentUser() actor: AuthPrincipal, @Query() query: AppealIssuesQueryDto) {
    return this.appeals.eligibleIssues(actor, query);
  }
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
  @Post(':id/decision/accept') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  acceptDecision(@CurrentUser() actor: AuthPrincipal, @Param('id', ParseUUIDPipe) id: string,
    @Body() input: AcceptAppealDecisionDto, @Query() _query: NoQueryDto) {
    return this.appeals.acceptDecision(actor, id, input);
  }
}
