import { Body, Controller, Header, HttpCode, Param, ParseUUIDPipe, Post, UseGuards, ValidationPipe } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Roles } from '../../auth/roles.decorator.js';
import type { AuthPrincipal } from '../../auth/supabase-auth.guard.js';
import { IdentityVerificationGuard } from '../../authorization/identity-verification.guard.js';
import { CurrentUser } from '../../common/read-api.js';
import { OfferingReportDto } from './offering-report.dto.js';
import { OfferingReportsService } from './offering-reports.service.js';

@Controller('tutors/:tutorId/offerings/:offeringId/reports')
@Roles('learner')
@UseGuards(IdentityVerificationGuard)
export class OfferingReportsController {
  constructor(private readonly reports: OfferingReportsService) {}

  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  report(
    @CurrentUser() user: AuthPrincipal,
    @Param('tutorId', new ParseUUIDPipe({ version: 'all' })) tutorId: string,
    @Param('offeringId', new ParseUUIDPipe({ version: 'all' })) offeringId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })) input: OfferingReportDto,
  ) {
    return this.reports.report(user, tutorId, offeringId, input);
  }
}
