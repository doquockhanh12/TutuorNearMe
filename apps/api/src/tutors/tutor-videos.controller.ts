import { Body, Controller, Delete, Get, Header, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query, Res, StreamableFile, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { IdentityVerificationGuard } from '../authorization/identity-verification.guard.js';
import { CurrentUser, NoQueryDto, PageQueryDto } from '../common/read-api.js';
import { TutorVideoOperationDto, TutorVideoPublicationDto, TutorVideoReviewDto, TutorVideoReviewLeaseDto, TutorVideoUploadIntentDto } from './dto/tutor-video.dto.js';
import { TutorVideosService } from './tutor-videos.service.js';

function streamVideo(result: { buffer: Buffer; mimeType: string; status: number; contentRange?: string }, response: Response) {
  response.status(result.status);
  response.setHeader('Accept-Ranges', 'bytes');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  if (result.contentRange) response.setHeader('Content-Range', result.contentRange);
  return new StreamableFile(result.buffer, { type: result.mimeType, disposition: 'inline', length: result.buffer.length });
}

@Controller('tutors/me/videos')
@Roles('tutor')
@Throttle({ default: { limit: 30, ttl: 60_000 } })
export class TutorVideosController {
  constructor(private readonly videos: TutorVideosService) {}
  @Get() @Header('Cache-Control', 'private, no-store')
  list(@CurrentUser() user: AuthPrincipal, @Query() query: PageQueryDto) { return this.videos.list(user.userId, query); }
  @Post('upload-intents') @Header('Cache-Control', 'private, no-store')
  createUploadIntent(@CurrentUser() user: AuthPrincipal, @Body() body: TutorVideoUploadIntentDto) { return this.videos.createUploadIntent(user.userId, body); }
  @Post(':id/confirm') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  confirm(@CurrentUser() user: AuthPrincipal, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: TutorVideoOperationDto) {
    return this.videos.confirm(user.userId, id, body.operationId);
  }
  @Get(':id/access') @Header('Cache-Control', 'private, no-store')
  async access(@CurrentUser() user: AuthPrincipal, @Param('id', new ParseUUIDPipe()) id: string, @Query() _query: NoQueryDto,
    @Headers('range') range: string | undefined, @Res({ passthrough: true }) response: Response) {
    return streamVideo(await this.videos.access(user.userId, id, undefined, range), response);
  }
  @Post(':id/publication') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  publish(@CurrentUser() user: AuthPrincipal, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: TutorVideoPublicationDto) {
    return this.videos.publish(user.userId, id, body.operationId, body.published);
  }
  @Delete(':id') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  remove(@CurrentUser() user: AuthPrincipal, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: TutorVideoOperationDto) {
    return this.videos.remove(user.userId, id, body.operationId);
  }
}

@Controller('tutors/:tutorId/videos')
@Roles('learner')
@UseGuards(IdentityVerificationGuard)
@Throttle({ default: { limit: 30, ttl: 60_000 } })
export class TutorPublishedVideosController {
  constructor(private readonly videos: TutorVideosService) {}
  @Get() @Header('Cache-Control', 'private, no-store')
  list(@CurrentUser() user: AuthPrincipal, @Param('tutorId', new ParseUUIDPipe()) tutorId: string, @Query() query: PageQueryDto) {
    return this.videos.published(user.userId, tutorId, query);
  }
  @Get(':id/access') @Header('Cache-Control', 'private, no-store')
  async access(@CurrentUser() user: AuthPrincipal, @Param('tutorId', new ParseUUIDPipe()) tutorId: string,
    @Param('id', new ParseUUIDPipe()) id: string, @Query() _query: NoQueryDto,
    @Headers('range') range: string | undefined, @Res({ passthrough: true }) response: Response) {
    return streamVideo(await this.videos.access(user.userId, id, tutorId, range), response);
  }
}

@Controller('admin/tutor-videos/reviews')
@Roles('admin')
@Throttle({ default: { limit: 30, ttl: 60_000 } })
export class TutorVideoReviewsController {
  constructor(private readonly videos: TutorVideosService) {}
  @Post('claim-next') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  claim(@CurrentUser() user: AuthPrincipal, @Body() body: TutorVideoOperationDto) {
    return this.videos.moderation(user.userId, 'claim', null, body.operationId, {});
  }
  @Get('current') @Header('Cache-Control', 'private, no-store')
  current(@CurrentUser() user: AuthPrincipal, @Query() _query: NoQueryDto) { return this.videos.moderation(user.userId, 'current', null, null, {}); }
  @Get(':taskId/access') @Header('Cache-Control', 'private, no-store')
  async access(@CurrentUser() user: AuthPrincipal, @Param('taskId', new ParseUUIDPipe()) id: string, @Query() query: TutorVideoReviewLeaseDto,
    @Headers('range') range: string | undefined, @Res({ passthrough: true }) response: Response) {
    return streamVideo(await this.videos.reviewAccess(user.userId, id, query.leaseToken, range), response);
  }
  @Post(':taskId/decide') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  decide(@CurrentUser() user: AuthPrincipal, @Param('taskId', new ParseUUIDPipe()) id: string, @Body() body: TutorVideoReviewDto) {
    return this.videos.decide(user.userId, id, body);
  }
}
