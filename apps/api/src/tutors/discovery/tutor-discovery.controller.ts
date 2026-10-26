import { Controller, Get, Header, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { ApiOperation } from '@nestjs/swagger';
import { Roles } from '../../auth/roles.decorator.js';
import { IdentityVerificationGuard } from '../../authorization/identity-verification.guard.js';
import { CurrentUser, NoQueryDto } from '../../common/read-api.js';
import type { AuthPrincipal } from '../../auth/supabase-auth.guard.js';
import { GetTutorAvailabilityQueryDto } from '../dto/get-tutor-availability-query.dto.js';
import { TutorDiscoveryQueryDto } from './tutor-discovery-query.dto.js';
import { TutorDiscoveryService } from './tutor-discovery.service.js';

@Controller('tutors')
@Roles('learner')
export class TutorDiscoveryController {
  constructor(private readonly discovery: TutorDiscoveryService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@Query() query: TutorDiscoveryQueryDto, @CurrentUser() actor: AuthPrincipal) {
    return this.discovery.list(query, actor.userId);
  }

  @Get(':tutorId')
  @UseGuards(IdentityVerificationGuard)
  @Header('Cache-Control', 'private, no-store')
  detail(
    @Param('tutorId', new ParseUUIDPipe({ version: 'all' })) tutorId: string,
    @Query() _query: NoQueryDto,
  ) {
    return this.discovery.detail(tutorId);
  }

  @Get(':tutorId/availability')
  @ApiOperation({ deprecated: true, summary: 'Retired shared availability; use offering detail schedules' })
  @UseGuards(IdentityVerificationGuard)
  @Header('Cache-Control', 'private, no-store')
  availability(
    @Param('tutorId', new ParseUUIDPipe({ version: 'all' })) tutorId: string,
    @Query() query: GetTutorAvailabilityQueryDto,
  ) {
    return this.discovery.availability(tutorId, new Date(query.from), new Date(query.to));
  }

  @Get(':tutorId/offerings/:offeringId')
  @UseGuards(IdentityVerificationGuard)
  @Header('Cache-Control', 'private, no-store')
  offeringDetail(
    @Param('tutorId', new ParseUUIDPipe({ version: 'all' })) tutorId: string,
    @Param('offeringId', new ParseUUIDPipe({ version: 'all' })) offeringId: string,
    @Query() _query: NoQueryDto,
  ) {
    return this.discovery.offeringDetail(tutorId, offeringId);
  }
}
