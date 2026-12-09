import { BadRequestException, Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthenticatedRequest, AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { IdentityVerificationGuard } from '../authorization/identity-verification.guard.js';
import { CurrentUser, NoQueryDto, PageQueryDto } from '../common/read-api.js';
import { OfferingListQueryDto, ApplicationListQueryDto } from './dto/owned-list-query.dto.js';
import { ClassesReadService } from './classes-read.service.js';
import { ClassesService } from './classes.service.js';
import { EditClassTextDto } from './class-management.dto.js';

const classRevisionPattern = /^[0-9]{1,20}$/;

@Controller()
export class ClassManagementController {
  constructor(private readonly reads: ClassesReadService, private readonly classes: ClassesService) {}

  @Get('classes/:classId/applications') @Roles('learner', 'tutor') @Header('Cache-Control', 'private, no-store')
  applications(@CurrentUser() user: AuthPrincipal, @Param('classId', new ParseUUIDPipe()) id: string, @Query() query: ApplicationListQueryDto) {
    return this.reads.applications(user, query, id);
  }

  @Get('tutors/me/applications') @Roles('tutor') @Header('Cache-Control', 'private, no-store')
  ownApplications(@CurrentUser() user: AuthPrincipal, @Query() query: ApplicationListQueryDto) {
    return this.reads.applications(user, query);
  }

  @Get('tutors/me/offerings') @Roles('tutor') @Header('Cache-Control', 'private, no-store')
  ownOfferings(@CurrentUser() user: AuthPrincipal, @Query() query: OfferingListQueryDto) {
    return this.reads.ownOfferings(user.userId, query);
  }

  @Patch('classes/:classId') @Roles('learner') @UseGuards(IdentityVerificationGuard) @Header('Cache-Control', 'private, no-store')
  @ApiHeader({ name: 'X-Class-Revision', required: false, schema: { type: 'string', pattern: classRevisionPattern.source },
    description: 'Latest owner editRevision from Class detail. A stale value returns 409.' })
  edit(@CurrentUser() user: AuthPrincipal, @Param('classId', new ParseUUIDPipe()) id: string,
    @Body() body: EditClassTextDto, @Query() _query: NoQueryDto, @Req() request: AuthenticatedRequest) {
    const revision = request.headers['x-class-revision'];
    if (revision !== undefined && (typeof revision !== 'string' || !classRevisionPattern.test(revision))) {
      throw new BadRequestException({ code: 'INVALID_CLASS_EDIT_REVISION', message: 'Invalid class edit revision' });
    }
    return this.classes.editClassText(user.userId, id, body, revision);
  }

  @Post('classes/:classId/applications/:applicationId/reject') @Roles('learner') @UseGuards(IdentityVerificationGuard)
  @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  rejectApplication(@CurrentUser() user: AuthPrincipal, @Param('classId', new ParseUUIDPipe()) id: string,
    @Param('applicationId', new ParseUUIDPipe()) applicationId: string, @Body() _body: NoQueryDto, @Query() _query: NoQueryDto) {
    return this.classes.terminateApplication(user.userId, 'learner', id, applicationId);
  }

  @Post('classes/:classId/applications/:applicationId/withdraw') @Roles('tutor') @UseGuards(IdentityVerificationGuard)
  @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  withdrawApplication(@CurrentUser() user: AuthPrincipal, @Param('classId', new ParseUUIDPipe()) id: string,
    @Param('applicationId', new ParseUUIDPipe()) applicationId: string, @Body() _body: NoQueryDto, @Query() _query: NoQueryDto) {
    return this.classes.terminateApplication(user.userId, 'tutor', id, applicationId);
  }

  @Post('requests/:requestId/cancel') @Roles('learner') @UseGuards(IdentityVerificationGuard)
  @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  cancelRequest(@CurrentUser() user: AuthPrincipal, @Param('requestId', new ParseUUIDPipe()) id: string,
    @Body() _body: NoQueryDto, @Query() _query: NoQueryDto) {
    return this.classes.terminateRequest(user.userId, 'learner', id);
  }

  @Post('requests/:requestId/reject') @Roles('tutor') @UseGuards(IdentityVerificationGuard)
  @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  rejectRequest(@CurrentUser() user: AuthPrincipal, @Param('requestId', new ParseUUIDPipe()) id: string,
    @Body() _body: NoQueryDto, @Query() _query: NoQueryDto) {
    return this.classes.terminateRequest(user.userId, 'tutor', id);
  }

  @Post('tutors/me/offerings/:offeringId/archive') @Roles('tutor')
  @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  archive(@CurrentUser() user: AuthPrincipal, @Param('offeringId', new ParseUUIDPipe()) id: string,
    @Body() _body: NoQueryDto, @Query() _query: NoQueryDto) {
    return this.classes.archiveOffering(user.userId, id);
  }
}
