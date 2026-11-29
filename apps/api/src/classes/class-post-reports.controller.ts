import { Body, Controller, Header, HttpCode, Param, ParseUUIDPipe, Post, UseGuards, ValidationPipe } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { IdentityVerificationGuard } from '../authorization/identity-verification.guard.js';
import { CurrentUser } from '../common/read-api.js';
import { ClassPostReportDto } from './class-post-report.dto.js';
import { ClassPostReportsService } from './class-post-reports.service.js';

@Controller('classes/:classId/reports')
@Roles('learner', 'tutor')
@UseGuards(IdentityVerificationGuard)
export class ClassPostReportsController {
  constructor(private readonly reports: ClassPostReportsService) {}

  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  report(
    @CurrentUser() user: AuthPrincipal,
    @Param('classId', new ParseUUIDPipe({ version: 'all' })) classId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })) input: ClassPostReportDto,
  ) {
    return this.reports.report(user, classId, input);
  }
}
