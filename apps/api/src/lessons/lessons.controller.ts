import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser, NoQueryDto } from '../common/read-api.js';
import { LessonsQueryDto } from './lessons-query.dto.js';
import { LessonsService } from './lessons.service.js';
import { CompleteLessonDto, UpdateLessonMeetingUrlDto, UpdateLessonNotesDto } from './lesson-mutations.dto.js';
import { IdentityVerificationGuard } from '../authorization/identity-verification.guard.js';
import { Throttle } from '@nestjs/throttler';
import { CompletionService } from './completion.service.js';

@Controller('lessons')
@Roles('learner', 'tutor')
export class LessonsController {
  constructor(private readonly lessons: LessonsService,private readonly completion:CompletionService) {}

  @Post(':lessonId/complete') @HttpCode(200) @Roles('tutor') @UseGuards(IdentityVerificationGuard)
  @Header('Cache-Control','private, no-store') @Throttle({default:{limit:30,ttl:60000}})
  complete(@CurrentUser() actor:AuthPrincipal,@Param('lessonId',new ParseUUIDPipe()) id:string,
    @Body() input:CompleteLessonDto,@Query() _query:NoQueryDto) {
    return this.completion.command(actor,id,'submit',input);
  }

  @Get(':lessonId/notes') @Roles('tutor') @Header('Cache-Control','private, no-store')
  notes(@CurrentUser() actor:AuthPrincipal,@Param('lessonId',new ParseUUIDPipe()) id:string,@Query() _query:NoQueryDto) {
    return this.lessons.notes(actor,id);
  }

  @Patch(':lessonId/notes') @Roles('tutor') @UseGuards(IdentityVerificationGuard)
  @Header('Cache-Control','private, no-store') @Throttle({default:{limit:30,ttl:60000}})
  updateNotes(@CurrentUser() actor:AuthPrincipal,@Param('lessonId',new ParseUUIDPipe()) id:string,
    @Body() input:UpdateLessonNotesDto,@Query() _query:NoQueryDto) {
    return this.lessons.updateNotes(actor,id,input);
  }

  @Patch(':lessonId/meeting-url') @Roles('tutor') @UseGuards(IdentityVerificationGuard)
  @Header('Cache-Control','private, no-store') @Throttle({default:{limit:30,ttl:60000}})
  updateMeetingUrl(@CurrentUser() actor:AuthPrincipal,@Param('lessonId',new ParseUUIDPipe()) id:string,
    @Body() input:UpdateLessonMeetingUrlDto,@Query() _query:NoQueryDto) {
    return this.lessons.updateMeetingUrl(actor,id,input);
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@CurrentUser() user: AuthPrincipal, @Query() query: LessonsQueryDto) {
    return this.lessons.list(user, query);
  }

  @Get(':lessonId')
  @Header('Cache-Control', 'private, no-store')
  detail(@CurrentUser() user: AuthPrincipal, @Param('lessonId', new ParseUUIDPipe()) id: string,
    @Query() _query: NoQueryDto) {
    return this.lessons.detail(user, id);
  }
}
