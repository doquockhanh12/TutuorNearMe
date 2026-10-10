import { Controller, Get, Header, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser, NoQueryDto } from '../common/read-api.js';
import { LessonsQueryDto } from './lessons-query.dto.js';
import { LessonsService } from './lessons.service.js';

@Controller('lessons')
@Roles('learner', 'tutor')
export class LessonsController {
  constructor(private readonly lessons: LessonsService) {}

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
