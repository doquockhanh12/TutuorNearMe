import { Controller, Get, Header, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { Roles } from '../../auth/roles.decorator.js';
import { IdentityVerificationGuard } from '../../authorization/identity-verification.guard.js';
import { NoQueryDto } from '../../common/read-api.js';
import { GetTutorAvailabilityQueryDto } from '../dto/get-tutor-availability-query.dto.js';
import { TutorDiscoveryQueryDto } from './tutor-discovery-query.dto.js';
import { TutorDiscoveryService } from './tutor-discovery.service.js';

@Controller('tutors')
@Roles('learner')
export class TutorDiscoveryController {
  constructor(private readonly discovery: TutorDiscoveryService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@Query() query: TutorDiscoveryQueryDto) {
    return this.discovery.list(query);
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
