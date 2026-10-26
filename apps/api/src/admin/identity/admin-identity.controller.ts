import {
  Body, Controller, Get, GoneException, Header, HttpCode, Param, Post, Query, Res,
  StreamableFile, UsePipes, ValidationPipe,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { randomUUID } from 'node:crypto';
import type { Response } from 'express';
import { CurrentUser, NoQueryDto } from '../../common/read-api.js';
import type { AuthPrincipal } from '../../auth/supabase-auth.guard.js';
import { Roles } from '../../auth/roles.decorator.js';
import { AdminIdentityService } from './admin-identity.service.js';
import { IdentityEvidenceParamsDto, IdentityEvidenceQueryDto, IdentityReviewApproveDto, IdentityReviewClaimDto, IdentityReviewDecisionDto } from './admin-identity.dto.js';

function requestId(response: Response): string {
  const id = response.getHeader('X-Request-Id');
  return typeof id === 'string' ? id : randomUUID();
}

@Controller('admin/identity')
@Roles('admin')
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
@Throttle({ default: { limit: 30, ttl: 60_000 } })
export class AdminIdentityController {
  constructor(private readonly service: AdminIdentityService) {}

  @Post('reviews/claim-next')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  claimNext(@CurrentUser() actor: AuthPrincipal, @Body() body: IdentityReviewClaimDto,
    @Query() _query: NoQueryDto, @Res({ passthrough: true }) response: Response) {
    return this.service.claimNext(actor, body, requestId(response));
  }

  @Get('reviews/current')
  @Header('Cache-Control', 'private, no-store')
  current(@CurrentUser() actor: AuthPrincipal, @Query() _query: NoQueryDto) {
    return this.service.current(actor);
  }

  @Get('reviews/current/evidence/:kind')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async evidence(@CurrentUser() actor: AuthPrincipal, @Param() params: IdentityEvidenceParamsDto,
    @Query() query: IdentityEvidenceQueryDto) {
    const evidence = await this.service.readEvidence(actor, params.kind, query.expectedAssignmentId);
    return new StreamableFile(evidence.buffer, { type: evidence.mimeType, disposition: 'inline' });
  }

  @Post('reviews/current/approve')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  approve(@CurrentUser() actor: AuthPrincipal, @Body() body: IdentityReviewApproveDto,
    @Query() _query: NoQueryDto, @Res({ passthrough: true }) response: Response) {
    return this.service.decide(actor, 'approve', body, requestId(response));
  }

  @Post('reviews/current/reject')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  reject(@CurrentUser() actor: AuthPrincipal, @Body() body: IdentityReviewDecisionDto,
    @Query() _query: NoQueryDto, @Res({ passthrough: true }) response: Response) {
    return this.service.decide(actor, 'reject', body, requestId(response));
  }

  @Get(['', 'queue/next', ':id', ':id/history'])
  @Header('Cache-Control', 'private, no-store')
  legacyRead() { return this.retired(); }

  @Post([':id/approve', ':id/reject'])
  @Header('Cache-Control', 'private, no-store')
  legacyDecision() { return this.retired(); }

  private retired(): never {
    throw new GoneException({ code: 'IDENTITY_BLIND_REVIEW_REQUIRED', message: 'Use the current assigned identity review' });
  }
}
