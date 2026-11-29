import {
  Body, Controller, Get, Header, Param, ParseUUIDPipe, Post, Query, StreamableFile, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { IsIn, IsISO8601, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser, NoQueryDto, PageQueryDto } from '../common/read-api.js';
import { type LegalInstructionInput, type LegalReviewInput, PostSettlementSupportService } from './post-settlement-support.service.js';

class SupportOperationDto {
  @IsUUID('4') operationId!: string;
}

class CreateSupportCaseDto extends SupportOperationDto {
  @IsUUID() requestId!: string;
  @IsString() @MinLength(1) @MaxLength(2000) content!: string;
}

class ProposeLegalInstructionDto extends SupportOperationDto implements LegalInstructionInput {
  @IsString() @MinLength(1) @MaxLength(200) authority!: string;
  @IsString() @MinLength(1) @MaxLength(200) decisionReference!: string;
  @IsISO8601({ strict: true }) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/u) effectiveAt!: string;
  @IsUUID('4') evidenceId!: string;
  @IsString() @MinLength(10) @MaxLength(2000) verificationNote!: string;
  @IsIn(['record_only', 'wallet_transfer']) kind!: LegalInstructionInput['kind'];
  @IsOptional() @IsIn(['learner', 'tutor']) fromRole?: LegalInstructionInput['fromRole'];
  @IsOptional() @IsString() @Matches(/^[1-9]\d{0,18}$/u) amountMinor?: string;
}

class ReviewLegalInstructionDto extends SupportOperationDto implements LegalReviewInput {
  @IsIn(['approve', 'reject']) decision!: LegalReviewInput['decision'];
  @IsString() @MinLength(10) @MaxLength(2000) reason!: string;
}

const evidenceFile = (buffer: Buffer) => new StreamableFile(buffer, {
  type: 'image/png', disposition: 'attachment; filename="evidence.png"',
});

@Controller('post-settlement-support')
@Roles('learner', 'tutor')
export class PostSettlementSupportController {
  constructor(private readonly support: PostSettlementSupportService) {}

  @Post() @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  create(@CurrentUser() actor: AuthPrincipal, @Body() body: CreateSupportCaseDto, @Query() _query: NoQueryDto) {
    return this.support.create(actor, body);
  }

  @Get() @Header('Cache-Control', 'private, no-store')
  list(@CurrentUser() actor: AuthPrincipal, @Query() query: PageQueryDto) {
    return this.support.list(actor, query);
  }

  @Get(':id') @Header('Cache-Control', 'private, no-store')
  detail(@CurrentUser() actor: AuthPrincipal, @Param('id', ParseUUIDPipe) id: string, @Query() _query: NoQueryDto) {
    return this.support.detail(actor, id);
  }

  @Post(':id/evidence') @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5242880, files: 1, fields: 0, parts: 1 } }))
  append(@CurrentUser() actor: AuthPrincipal, @Param('id', ParseUUIDPipe) id: string,
    @Query() query: SupportOperationDto, @UploadedFile() file?: { mimetype: string; buffer: Buffer }) {
    return this.support.append(actor, id, query.operationId, file);
  }

  @Get(':id/evidence/:evidenceId') @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async download(@CurrentUser() actor: AuthPrincipal, @Param('id', ParseUUIDPipe) id: string,
    @Param('evidenceId', ParseUUIDPipe) evidenceId: string, @Query() _query: NoQueryDto) {
    return evidenceFile(await this.support.download(actor, id, evidenceId));
  }
}

@Controller('admin/post-settlement-support')
@Roles('admin')
export class AdminPostSettlementSupportController {
  constructor(private readonly support: PostSettlementSupportService) {}

  @Get() @Header('Cache-Control', 'private, no-store')
  list(@CurrentUser() actor: AuthPrincipal, @Query() query: PageQueryDto) {
    return this.support.list(actor, query);
  }

  @Get(':id') @Header('Cache-Control', 'private, no-store')
  detail(@CurrentUser() actor: AuthPrincipal, @Param('id', ParseUUIDPipe) id: string, @Query() _query: NoQueryDto) {
    return this.support.detail(actor, id);
  }

  @Post(':id/legal-instructions') @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  proposeLegal(@CurrentUser() actor: AuthPrincipal, @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ProposeLegalInstructionDto, @Query() _query: NoQueryDto) {
    return this.support.proposeLegal(actor, id, body);
  }

  @Post(':id/legal-instructions/:instructionId/review') @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  reviewLegal(@CurrentUser() actor: AuthPrincipal, @Param('id', ParseUUIDPipe) id: string,
    @Param('instructionId', ParseUUIDPipe) instructionId: string, @Body() body: ReviewLegalInstructionDto, @Query() _query: NoQueryDto) {
    return this.support.reviewLegal(actor, id, instructionId, body);
  }

  @Get(':id/evidence/:evidenceId') @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async download(@CurrentUser() actor: AuthPrincipal, @Param('id', ParseUUIDPipe) id: string,
    @Param('evidenceId', ParseUUIDPipe) evidenceId: string, @Query() _query: NoQueryDto) {
    return evidenceFile(await this.support.download(actor, id, evidenceId));
  }
}
