import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Res,
  ValidationPipe
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Equals, IsBoolean, IsOptional, IsUUID } from 'class-validator';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser, NoQueryDto } from '../common/read-api.js';
import { IdentityService } from './identity.service.js';
import { RegulaVerificationService } from './regula-verification.service.js';
import { EkycDocumentTransportService } from './ekyc-document-transport.service.js';
import { EkycUploadGrantService } from './ekyc-upload-grant.service.js';
import { NfcVerificationService } from './nfc-verification.service.js';
import { CompleteNfcDto } from './nfc-evidence.dto.js';

export class StartIdentityDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  operationId!: string;
  @ApiPropertyOptional({ default: false })
  @IsOptional() @IsBoolean()
  restart?: boolean;
}

export class SubmitIdentityDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  verificationId!: string;
}

export class SubmitRegulaEvidenceDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  verificationId!: string;
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  docTransactionId!: string;
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  faceTransactionId!: string;
}

export class CompleteDocumentDto extends SubmitIdentityDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID()
  docTransactionId!: string;
}
export class CompleteFaceDto extends SubmitIdentityDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID()
  faceTransactionId!: string;
}
export class StartFaceDto extends SubmitIdentityDto {
  @ApiProperty({ enum: [true], description: 'Explicit consent to process session face/liveness evidence' })
  @Equals(true) consentAcknowledged!: true;
}

const strictInput = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true });

@Controller('identity/verification')
@Roles('learner', 'tutor')
export class IdentityController {
  constructor(private readonly identityService: IdentityService, private readonly regulaVerification: RegulaVerificationService,
    private readonly documentTransport: EkycDocumentTransportService, private readonly nfc: NfcVerificationService,
    private readonly uploadGrants: EkycUploadGrantService) { }

  @Post('start')
  @HttpCode(HttpStatus.CREATED)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  startVerification(
    @CurrentUser() user: AuthPrincipal,
    @Body(strictInput) body: StartIdentityDto,
    @Query(strictInput) _query: NoQueryDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.identityService.startVerification(user.userId, body.operationId, body.restart ?? false, String(response.getHeader('X-Request-Id') ?? ''));
  }

  @Get('status')
  @Header('Cache-Control', 'no-store')
  getVerificationStatus(@CurrentUser() user: AuthPrincipal, @Query(strictInput) _query: NoQueryDto) {
    return this.identityService.getVerificationStatus(user.userId);
  }

  @Get('challenge')
  @Header('Cache-Control', 'no-store')
  getChallenge(@CurrentUser() user: AuthPrincipal, @Query(strictInput) _query: NoQueryDto) {
    return this.identityService.getVerificationChallenge(user.userId);
  }

  @Post('submit')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  submitVerification(
    @CurrentUser() user: AuthPrincipal,
    @Body(strictInput) body: SubmitIdentityDto,
  ) {
    return this.identityService.submitVerification(user.userId, body.verificationId);
  }

  @Post('submit-provider')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  submitProviderEvidence(
    @CurrentUser() user: AuthPrincipal,
    @Body(strictInput) body: SubmitRegulaEvidenceDto,
    @Query(strictInput) _query: NoQueryDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.regulaVerification.submit(user.userId, body.verificationId, body.docTransactionId, body.faceTransactionId, String(response.getHeader('X-Request-Id') ?? ''));
  }

  @Post('document/start') @HttpCode(200) @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  documentStart(@CurrentUser() user: AuthPrincipal, @Body(strictInput) input: SubmitIdentityDto, @Query(strictInput) _query: NoQueryDto) {
    return this.documentTransport.start(user, input.verificationId);
  }
  @Post('document/complete') @HttpCode(200) @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  documentComplete(@CurrentUser() user: AuthPrincipal, @Body(strictInput) input: CompleteDocumentDto, @Query(strictInput) _query: NoQueryDto) {
    return this.regulaVerification.completeCapture(user.userId, input.verificationId, 'document', input.docTransactionId);
  }
  @Post('document/transport-grant') @HttpCode(200) @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  documentTransportGrant(@CurrentUser() user: AuthPrincipal, @Body(strictInput) input: SubmitIdentityDto, @Query(strictInput) _query: NoQueryDto) {
    return this.documentTransport.renew(user, input.verificationId);
  }
  @Post('face/start') @HttpCode(200) @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async faceStart(@CurrentUser() user: AuthPrincipal, @Body(strictInput) input: StartFaceDto, @Query(strictInput) _query: NoQueryDto) {
    const capture=await this.regulaVerification.startFaceCapture(user.userId,input.verificationId,input.consentAcknowledged);
    return {...capture,...await this.uploadGrants.issueFace(user,input.verificationId,capture.challengeNonce,capture.expiresAt)};
  }
  @Post('face/complete') @HttpCode(200) @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  faceComplete(@CurrentUser() user: AuthPrincipal, @Body(strictInput) input: CompleteFaceDto, @Query(strictInput) _query: NoQueryDto) {
    return this.regulaVerification.completeCapture(user.userId, input.verificationId, 'face', input.faceTransactionId);
  }

  @Post('nfc/start') @HttpCode(200) @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  nfcStart(@CurrentUser() user: AuthPrincipal, @Body(strictInput) input: SubmitIdentityDto, @Query(strictInput) _query: NoQueryDto) {
    return this.nfc.start(user.userId, input.verificationId.toLowerCase());
  }

  @Post('nfc/complete') @HttpCode(200) @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  nfcComplete(@CurrentUser() user: AuthPrincipal, @Body(strictInput) input: CompleteNfcDto, @Query(strictInput) _query: NoQueryDto) {
    return this.nfc.complete(user.userId, input);
  }
}
