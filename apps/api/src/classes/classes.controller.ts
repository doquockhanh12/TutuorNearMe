import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, UseGuards, ValidationPipe } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsUUID } from 'class-validator';
import { IdentityVerificationGuard } from '../authorization/identity-verification.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser } from '../common/read-api.js';
import { AcceptClassDto, ApplyToClassDto, CreateClassDto, CreateClassOfferDto, CreateClassRequestDto, CreateOfferingDto } from './class-tuition.dto.js';
import { ClassesService } from './classes.service.js';
import { ClassCreationGuard } from './class-creation.guard.js';
import { LearnerFundingConsentDto } from './class-management.dto.js';
import { AcceptRenewalProposalDto, CreateRenewalProposalDto, RejectRenewalProposalDto } from './renewal-proposal.dto.js';
import { ChatV2Guard } from '../messaging/chat-v2.guard.js';

export class FundPendingRequestDto {
  @IsUUID('4') operationId!: string;
}

@Controller()
export class ClassesController {
  constructor(private readonly classes: ClassesService) {}

  private readonly createValidation = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });

  @Header('Cache-Control', 'private, no-store') @Post('tutors/me/offerings') @Roles('tutor')
  @UseGuards(ClassCreationGuard)
  createOffering(@CurrentUser() user: AuthPrincipal, @Body() body: CreateOfferingDto) {
    return this.classes.createOffering(user.userId, body);
  }

  @Header('Cache-Control', 'private, no-store') @Post('classes') @Roles('learner')
  @UseGuards(ClassCreationGuard)
  async createClass(@CurrentUser() user: AuthPrincipal, @Body() body: unknown) {
    const input: CreateClassDto = await this.createValidation.transform(body, { type: 'body', metatype: CreateClassDto });
    return this.classes.createClass(user.userId, input);
  }

  @Header('Cache-Control', 'private, no-store') @Post('classes/:classId/applications') @Roles('tutor')
  @UseGuards(IdentityVerificationGuard)
  apply(@CurrentUser() user: AuthPrincipal, @Param('classId', new ParseUUIDPipe({ version: 'all' })) id: string, @Body() body: ApplyToClassDto) {
    return this.classes.apply(user.userId, id, body);
  }

  @Header('Cache-Control', 'private, no-store') @Post('classes/:classId/applications/:applicationId/accept') @Roles('learner') @HttpCode(200)
  @UseGuards(IdentityVerificationGuard)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  acceptApplication(@CurrentUser() user: AuthPrincipal, @Param('classId', new ParseUUIDPipe({ version: 'all' })) id: string,
    @Param('applicationId', new ParseUUIDPipe({ version: 'all' })) applicationId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })) body: LearnerFundingConsentDto) {
    return this.classes.acceptApplication(user.userId, id, applicationId, body);
  }

  @Header('Cache-Control', 'private, no-store') @Post('requests') @Roles('learner')
  @UseGuards(IdentityVerificationGuard)
  createRequest(@CurrentUser() user: AuthPrincipal, @Body() body: CreateClassRequestDto) {
    return this.classes.createRequest(user.userId, body);
  }

  @Header('Cache-Control', 'private, no-store') @Post('requests/:requestId/renewal-proposals') @Roles('learner','tutor')
  @UseGuards(IdentityVerificationGuard)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  createRenewal(@CurrentUser() user: AuthPrincipal, @Param('requestId', new ParseUUIDPipe({ version:'all' })) id: string,
    @Body(new ValidationPipe({ whitelist:true, forbidNonWhitelisted:true, transform:true })) body: CreateRenewalProposalDto) {
    return this.classes.createRenewalProposal(user,id,body);
  }

  @Header('Cache-Control', 'private, no-store') @Get('renewal-proposals') @Roles('learner','tutor')
  listRenewals(@CurrentUser() user: AuthPrincipal) { return this.classes.listRenewalProposals(user); }

  @Header('Cache-Control', 'private, no-store') @Get('renewal-proposals/:proposalId') @Roles('learner','tutor')
  readRenewal(@CurrentUser() user: AuthPrincipal, @Param('proposalId', new ParseUUIDPipe({ version:'all' })) id: string) {
    return this.classes.readRenewalProposal(user,id);
  }

  @Header('Cache-Control', 'private, no-store') @Post('renewal-proposals/:proposalId/accept') @Roles('learner','tutor') @HttpCode(200)
  @UseGuards(IdentityVerificationGuard)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  acceptRenewal(@CurrentUser() user: AuthPrincipal, @Param('proposalId', new ParseUUIDPipe({ version:'all' })) id: string,
    @Body(new ValidationPipe({ whitelist:true, forbidNonWhitelisted:true, transform:true })) body: AcceptRenewalProposalDto) {
    return this.classes.acceptRenewalProposal(user,id,body.operationId,body.addressConfirmed);
  }

  @Header('Cache-Control', 'private, no-store') @Post('renewal-proposals/:proposalId/reject') @Roles('learner','tutor') @HttpCode(200)
  @UseGuards(IdentityVerificationGuard)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  rejectRenewal(@CurrentUser() user: AuthPrincipal, @Param('proposalId', new ParseUUIDPipe({ version:'all' })) id: string,
    @Body(new ValidationPipe({ whitelist:true, forbidNonWhitelisted:true, transform:true })) body: RejectRenewalProposalDto) {
    return this.classes.rejectRenewalProposal(user,id,body.operationId);
  }

  @Header('Cache-Control', 'private, no-store') @Post('requests/:requestId/fund') @Roles('learner') @HttpCode(200)
  @UseGuards(IdentityVerificationGuard)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  fundPendingRequest(@CurrentUser() user: AuthPrincipal, @Param('requestId', new ParseUUIDPipe({ version: 'all' })) id: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })) body: FundPendingRequestDto) {
    return this.classes.fundPendingRequest(user.userId, id, body.operationId);
  }

  @Header('Cache-Control', 'private, no-store') @Post('requests/:requestId/accept') @Roles('tutor') @HttpCode(200)
  @UseGuards(IdentityVerificationGuard)
  acceptRequest(@CurrentUser() user: AuthPrincipal, @Param('requestId', new ParseUUIDPipe({ version: 'all' })) id: string, @Body() body: AcceptClassDto) {
    return this.classes.acceptRequest(user.userId, id, body.operationId);
  }

  @Header('Cache-Control', 'private, no-store') @Get('requests/:requestId/scheduling') @Roles('learner', 'tutor')
  schedulingStatus(@CurrentUser() user: AuthPrincipal, @Param('requestId', new ParseUUIDPipe({ version: 'all' })) id: string) {
    return this.classes.schedulingStatus(user.userId, id);
  }

  @Header('Cache-Control', 'private, no-store') @Post('commercial-offers') @Roles('tutor')
  @UseGuards(ChatV2Guard, IdentityVerificationGuard)
  createOffer(@CurrentUser() user: AuthPrincipal, @Body() body: CreateClassOfferDto) {
    return this.classes.createOffer(user.userId, body);
  }

  @Header('Cache-Control', 'private, no-store') @Post('commercial-offers/:offerId/accept') @Roles('learner') @HttpCode(200)
  @UseGuards(ChatV2Guard, IdentityVerificationGuard)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  acceptOffer(@CurrentUser() user: AuthPrincipal, @Param('offerId', new ParseUUIDPipe({ version: 'all' })) id: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })) body: LearnerFundingConsentDto) {
    return this.classes.acceptOffer(user.userId, id, body);
  }
}
