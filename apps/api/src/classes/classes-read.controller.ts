import { Controller, Get, Header, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser, NoQueryDto, PageQueryDto } from '../common/read-api.js';
import { ClassesReadService } from './classes-read.service.js';
import { ClassSearchQueryDto } from './dto/class-search-query.dto.js';

@Controller('classes')
@Roles('learner', 'tutor')
export class ClassesReadController {
  constructor(private readonly classes: ClassesReadService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@CurrentUser() user: AuthPrincipal, @Query() query: ClassSearchQueryDto) {
    return this.classes.list(user, query);
  }

  @Get(':classId')
  @Header('Cache-Control', 'private, no-store')
  detail(@CurrentUser() user: AuthPrincipal, @Param('classId', new ParseUUIDPipe({ version: 'all' })) id: string, @Query() _query: NoQueryDto) {
    return this.classes.detail(user, id);
  }
}
