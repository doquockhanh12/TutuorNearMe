import { Body, Controller, Get, Header, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser, NoQueryDto, PageQueryDto } from '../common/read-api.js';
import { FinanceOperationDto } from '../payments/dto/payment.dto.js';
import { AttendanceDecisionDto, AttendanceEventAppealDto, NoShowAppealDto, NoShowDecisionDto } from './tutor-evaluation.dto.js';
import { AppealsService } from '../appeals/appeals.service.js';
import { TutorEvaluationService } from './tutor-evaluation.service.js';
import { AttendanceEvidenceQueryDto } from './completion.dto.js';
import { CompletionService } from './completion.service.js';
import { IdentityVerificationGuard } from '../authorization/identity-verification.guard.js';

@Controller('lessons') @Roles('tutor', 'learner')
export class AttendanceAppealsController {
  constructor(private readonly service: TutorEvaluationService, private readonly completion: CompletionService,
    private readonly appeals: AppealsService) {}
  @Get(':id/no-show') @Header('Cache-Control', 'private, no-store')
  noShowRead(@CurrentUser() actor: AuthPrincipal, @Param('id', new ParseUUIDPipe()) id: string, @Query() _query: NoQueryDto) {
    return this.service.noShowSummary(actor, id);
  }
  @Post(':id/no-show/evidence/upload-intent') @Roles('learner') @UseGuards(IdentityVerificationGuard) @Header('Cache-Control', 'private, no-store')
  intent(@CurrentUser() actor: AuthPrincipal, @Param('id', new ParseUUIDPipe()) id: string,
    @Body() input: FinanceOperationDto, @Query() _query: NoQueryDto) {
    return this.completion.command(actor, id, 'no-show-upload-intent', input);
  }
  @Post(':id/no-show/appeals') @Header('Cache-Control', 'private, no-store')
  noShowAppeal(@CurrentUser() actor: AuthPrincipal, @Param('id', new ParseUUIDPipe()) id: string,
    @Body() input: NoShowAppealDto, @Query() _query: NoQueryDto) {
    const { reason, ...appeal } = input;
    return this.appeals.submitAbsence(actor, id, 'tutor', { ...appeal, content: reason });
  }
  @Post(':id/attendance/:eventId/appeals') @Header('Cache-Control', 'private, no-store')
  appeal(@CurrentUser() actor: AuthPrincipal, @Param('id', new ParseUUIDPipe()) id: string,
    @Param('eventId', new ParseUUIDPipe()) eventId: string, @Body() input: AttendanceEventAppealDto, @Query() _query: NoQueryDto) {
    const { reason, ...appeal } = input;
    return this.appeals.submitAttendance(actor, eventId, { ...appeal, content: reason }, id);
  }
}

@Controller('admin/lessons') @Roles('admin')
export class AttendanceDecisionsController {
  constructor(private readonly service: TutorEvaluationService, private readonly completion: CompletionService) {}
  @Get('attendance/review-queue') @Header('Cache-Control', 'private, no-store')
  reviewQueue(@CurrentUser() actor: AuthPrincipal, @Query() query: PageQueryDto) {
    return this.service.attendanceReviewQueue(actor, query);
  }
  @Get(':id/no-show/evidence/:evidenceId') @Header('Cache-Control', 'private, no-store')
  async noShowEvidence(@CurrentUser() actor: AuthPrincipal, @Param('id', new ParseUUIDPipe()) id: string,
    @Param('evidenceId', new ParseUUIDPipe()) evidenceId: string, @Query() _query: NoQueryDto) {
    const record = await this.service.attendanceCase(actor, id);
    if (!record.noShowEvidence?.some(row => row.id === evidenceId && row.status === 'ready')) throw new NotFoundException('Evidence not found');
    return this.completion.signedEvidence(actor, id, evidenceId);
  }
  @Post(':id/no-show/decisions') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  noShow(@CurrentUser() actor: AuthPrincipal, @Param('id', new ParseUUIDPipe()) id: string,
    @Body() input: NoShowDecisionDto, @Query() _query: NoQueryDto) {
    return this.service.command(actor, id, 'no-show-decision', id, input);
  }
  @Get(':id/attendance') @Header('Cache-Control', 'private, no-store')
  read(@CurrentUser() actor: AuthPrincipal, @Param('id', new ParseUUIDPipe()) id: string, @Query() _query: NoQueryDto) {
    return this.service.attendanceCase(actor, id);
  }
  @Get(':id/attendance/:eventId/evidence') @Header('Cache-Control', 'private, no-store')
  async evidence(@CurrentUser() actor: AuthPrincipal, @Param('id', new ParseUUIDPipe()) id: string,
    @Param('eventId', new ParseUUIDPipe()) eventId: string, @Query() query: AttendanceEvidenceQueryDto) {
    const record = await this.service.attendanceCase(actor, id);
    const event = record.events.find(row => row.id === eventId);
    if (!event) throw new NotFoundException('Attendance event not found');
    return this.completion.signedEvidence(actor, id, event.evidenceId, query.variant);
  }
  @Post(':id/attendance/:eventId/decisions') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  decide(@CurrentUser() actor: AuthPrincipal, @Param('id', new ParseUUIDPipe()) id: string,
    @Param('eventId', new ParseUUIDPipe()) eventId: string, @Body() input: AttendanceDecisionDto, @Query() _query: NoQueryDto) {
    return this.service.command(actor, id, 'attendance-decision', eventId, input);
  }
}

@Controller('tutor/classes') @Roles('tutor')
export class TutorClassEvaluationController {
  constructor(private readonly service: TutorEvaluationService) {}
  @Get(':requestId/evaluation') @Header('Cache-Control', 'private, no-store')
  read(@CurrentUser() actor: AuthPrincipal, @Param('requestId', new ParseUUIDPipe()) id: string, @Query() _query: NoQueryDto) {
    return this.service.evaluation(actor, id);
  }
}

@Controller('admin/tutor-evaluations/classes') @Roles('admin')
export class AdminClassEvaluationController {
  constructor(private readonly service: TutorEvaluationService) {}
  @Post(':requestId/evaluate') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  evaluate(@CurrentUser() actor: AuthPrincipal, @Param('requestId', new ParseUUIDPipe()) id: string, @Body() input: FinanceOperationDto, @Query() _query: NoQueryDto) {
    return this.service.evaluation(actor, id, input);
  }
}
