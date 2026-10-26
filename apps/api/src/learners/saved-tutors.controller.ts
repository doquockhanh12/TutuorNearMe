import { Body, Controller, Delete, Get, Header, HttpCode, Param, ParseUUIDPipe, Put, Query } from '@nestjs/common';
import { ApiOperation } from '@nestjs/swagger';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser, NoQueryDto, PageQueryDto } from '../common/read-api.js';
import { SavedTutorsService } from './saved-tutors.service.js';
import { SavedTutorsQueryDto } from './dto/saved-tutors-query.dto.js';

@Controller('users/me/saved-tutors')
@Roles('learner')
export class SavedTutorsController {
  constructor(private readonly saved: SavedTutorsService) {}

  @Get() @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ deprecated: true, summary: 'Legacy Tutor bookmarks; use saved-offerings for Offering bookmarks' })
  list(@CurrentUser() user: AuthPrincipal, @Query() query: SavedTutorsQueryDto) {
    return this.saved.list(user.userId, query);
  }

  @Put(':tutorId') @HttpCode(204) @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ deprecated: true, summary: 'Legacy Tutor bookmark; use saved-offerings with offeringId' })
  save(@CurrentUser() user: AuthPrincipal, @Param('tutorId', new ParseUUIDPipe()) tutorId: string,
    @Body() _body: NoQueryDto, @Query() _query: NoQueryDto) {
    return this.saved.save(user.userId, tutorId);
  }

  @Delete(':tutorId') @HttpCode(204) @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ deprecated: true, summary: 'Remove legacy Tutor bookmark; use saved-offerings for Offering bookmarks' })
  remove(@CurrentUser() user: AuthPrincipal, @Param('tutorId', new ParseUUIDPipe()) tutorId: string,
    @Body() _body: NoQueryDto, @Query() _query: NoQueryDto) {
    return this.saved.remove(user.userId, tutorId);
  }
}
