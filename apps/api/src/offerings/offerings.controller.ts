import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { IdentityVerificationGuard } from '../authorization/identity-verification.guard.js';
import { CurrentUser, NoQueryDto } from '../common/read-api.js';
import { ClassesService } from '../classes/classes.service.js';
import { PatchOfferingDto } from './offering.dto.js';

@Controller('tutors/me/offerings')
@Roles('tutor')
export class OfferingsController {
  constructor(private readonly classes: ClassesService) {}

  @Get(':offeringId') @Header('Cache-Control', 'private, no-store')
  detail(@CurrentUser() user: AuthPrincipal, @Param('offeringId', new ParseUUIDPipe()) id: string, @Query() _query: NoQueryDto) {
    return this.classes.offeringDetail(user.userId, id);
  }

  @Patch(':offeringId') @Header('Cache-Control', 'private, no-store')
  patch(@CurrentUser() user: AuthPrincipal, @Param('offeringId', new ParseUUIDPipe()) id: string, @Body() input: PatchOfferingDto, @Query() _query: NoQueryDto) {
    return this.classes.patchOffering(user.userId, id, input);
  }

  @Post(':offeringId/publish') @HttpCode(200) @UseGuards(IdentityVerificationGuard) @Header('Cache-Control', 'private, no-store')
  publish(@CurrentUser() user: AuthPrincipal, @Param('offeringId', new ParseUUIDPipe()) id: string, @Body() _body: NoQueryDto, @Query() _query: NoQueryDto) {
    return this.classes.publishOffering(user.userId, id);
  }
}
