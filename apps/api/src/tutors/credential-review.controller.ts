import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Query, StreamableFile, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { IdentityVerificationGuard } from '../authorization/identity-verification.guard.js';
import { CurrentUser, NoQueryDto, PageQueryDto } from '../common/read-api.js';
import { CredentialReviewService } from './credential-review.service.js';
import { CredentialPublicationDto, CredentialReviewAccessDto, CredentialReviewDecisionDto } from './dto/credential-review.dto.js';
import { TutorDocumentOperationDto } from './dto/tutor-document.dto.js';
import { TutorDocumentsService } from './tutor-documents.service.js';

@Controller('admin/tutor-credentials/reviews')
@Roles('admin')
@Throttle({ default: { limit: 30, ttl: 60000 } })
export class CredentialReviewController {
  constructor(private readonly reviews: CredentialReviewService) {}
  @Post('claim-next') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  claim(@CurrentUser() actor: AuthPrincipal, @Body() body: TutorDocumentOperationDto, @Query() _query: NoQueryDto) {
    return this.reviews.claim(actor.userId, body.operationId);
  }
  @Get('current') @Header('Cache-Control', 'private, no-store')
  current(@CurrentUser() actor: AuthPrincipal, @Query() _query: NoQueryDto) { return this.reviews.current(actor.userId); }
  @Get(':taskId/evidence') @Header('Cache-Control', 'private, no-store') @Header('X-Content-Type-Options', 'nosniff')
  async evidence(@CurrentUser() actor: AuthPrincipal, @Param('taskId', new ParseUUIDPipe()) id: string, @Query() query: CredentialReviewAccessDto) {
    const evidence = await this.reviews.evidence(actor.userId, id, query.leaseToken);
    return new StreamableFile(evidence.buffer, { type: evidence.mimeType, disposition: 'inline' });
  }
  @Post(':taskId/decide') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  decide(@CurrentUser() actor: AuthPrincipal, @Param('taskId', new ParseUUIDPipe()) id: string, @Body() body: CredentialReviewDecisionDto,
    @Query() _query: NoQueryDto) { return this.reviews.decide(actor.userId, id, body); }
}

@Controller('tutors/me/documents')
@Roles('tutor')
export class CredentialPublicationController {
  constructor(private readonly documents: TutorDocumentsService) {}
  @Post(':id/publication') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  publish(@CurrentUser() actor: AuthPrincipal, @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: CredentialPublicationDto, @Query() _query: NoQueryDto) {
    return this.documents.publication(actor.userId, id, body.operationId, body.published);
  }
}

@Controller('tutors/:tutorId/documents')
@Roles('learner')
@UseGuards(IdentityVerificationGuard)
export class PublishedCredentialsController {
  constructor(private readonly reviews: CredentialReviewService) {}
  @Get() @Header('Cache-Control', 'private, no-store')
  list(@CurrentUser() actor: AuthPrincipal, @Param('tutorId', new ParseUUIDPipe()) tutorId: string, @Query() query: PageQueryDto) {
    return this.reviews.listPublished(actor.userId, tutorId, query);
  }
  @Get(':id/content') @Header('Cache-Control', 'private, no-store') @Header('X-Content-Type-Options', 'nosniff')
  async content(@CurrentUser() actor: AuthPrincipal, @Param('tutorId', new ParseUUIDPipe()) tutorId: string,
    @Param('id', new ParseUUIDPipe()) id: string, @Query() _query: NoQueryDto) {
    const evidence = await this.reviews.readPublished(actor.userId, tutorId, id);
    return new StreamableFile(evidence.buffer, { type: evidence.mimeType, disposition: 'inline' });
  }
}
