import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsInt, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser, NoQueryDto } from '../common/read-api.js';
import { AbsenceNoticesService } from './absence-notices.service.js';

export class ReportAbsenceDto {
  @IsUUID('4') operationId!: string;

  @IsString() @Matches(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/)
  reasonCode!: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString() @MaxLength(2000)
  note?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsArray() @ArrayMaxSize(10) @ArrayUnique() @IsUUID('4', { each: true })
  evidenceRefs?: string[];
}

export class ReviseAbsenceNoticeDto {
  @IsUUID('4') operationId!: string;

  @IsInt() @Min(1) @Max(2147483647)
  expectedRevision!: number;
}

export class RespondToAbsenceDto extends ReviseAbsenceNoticeDto {
  @IsBoolean() agreed!: boolean;
}

@Controller('lessons/:lessonId/absence-notices')
@Roles('learner', 'tutor')
export class AbsenceNoticesController {
  constructor(private readonly notices: AbsenceNoticesService) {}

  @Get() @Header('Cache-Control', 'private, no-store')
  list(@CurrentUser() actor: AuthPrincipal, @Param('lessonId', new ParseUUIDPipe()) lessonId: string,
    @Query() _query: NoQueryDto) {
    return this.notices.list(actor, lessonId);
  }

  @Post() @Header('Cache-Control', 'private, no-store') @Throttle({ default: { limit: 20, ttl: 60000 } })
  report(@CurrentUser() actor: AuthPrincipal, @Param('lessonId', new ParseUUIDPipe()) lessonId: string,
    @Body() input: ReportAbsenceDto, @Query() _query: NoQueryDto) {
    return this.notices.mutate(actor, lessonId, 'report', null, input);
  }

  @Post(':noticeId/respond') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  respond(@CurrentUser() actor: AuthPrincipal, @Param('lessonId', new ParseUUIDPipe()) lessonId: string,
    @Param('noticeId', new ParseUUIDPipe()) noticeId: string, @Body() input: RespondToAbsenceDto,
    @Query() _query: NoQueryDto) {
    return this.notices.mutate(actor, lessonId, 'respond', noticeId, input);
  }

  @Post(':noticeId/withdraw') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  withdraw(@CurrentUser() actor: AuthPrincipal, @Param('lessonId', new ParseUUIDPipe()) lessonId: string,
    @Param('noticeId', new ParseUUIDPipe()) noticeId: string, @Body() input: ReviseAbsenceNoticeDto,
    @Query() _query: NoQueryDto) {
    return this.notices.mutate(actor, lessonId, 'withdraw', noticeId, input);
  }
}
