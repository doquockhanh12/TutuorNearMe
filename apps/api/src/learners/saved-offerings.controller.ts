import { Body, Controller, Delete, Get, Header, HttpCode, Param, ParseUUIDPipe, Put, Query } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser, NoQueryDto } from '../common/read-api.js';
import { SavedOfferingsQueryDto } from './dto/saved-offerings-query.dto.js';
import { SavedOfferingsService } from './saved-offerings.service.js';

@Controller('users/me/saved-offerings')
@Roles('learner')
export class SavedOfferingsController {
  constructor(private readonly saved: SavedOfferingsService) {}

  @Get() @Header('Cache-Control', 'private, no-store')
  list(@CurrentUser() user: AuthPrincipal, @Query() query: SavedOfferingsQueryDto) {
    return this.saved.list(user.userId, query);
  }

  @Put(':offeringId') @HttpCode(204) @Header('Cache-Control', 'private, no-store')
  save(@CurrentUser() user: AuthPrincipal, @Param('offeringId', new ParseUUIDPipe()) offeringId: string,
    @Body() _body: NoQueryDto, @Query() _query: NoQueryDto) {
    return this.saved.save(user.userId, offeringId);
  }

  @Delete(':offeringId') @HttpCode(204) @Header('Cache-Control', 'private, no-store')
  remove(@CurrentUser() user: AuthPrincipal, @Param('offeringId', new ParseUUIDPipe()) offeringId: string,
    @Body() _body: NoQueryDto, @Query() _query: NoQueryDto) {
    return this.saved.remove(user.userId, offeringId);
  }
}
