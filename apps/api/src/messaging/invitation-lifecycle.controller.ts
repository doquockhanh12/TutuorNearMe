import { Body, Controller, Header, HttpCode, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { IdentityVerificationGuard } from '../authorization/identity-verification.guard.js';
import { AcceptClassDto } from '../classes/class-tuition.dto.js';
import { CurrentUser, NoQueryDto } from '../common/read-api.js';
import { MessagingService } from './messaging.service.js';

@Controller('commercial-offers') @UseGuards(IdentityVerificationGuard)
export class InvitationLifecycleController {
  constructor(private readonly messaging:MessagingService) {}

  @Post(':id/reject') @HttpCode(200) @Roles('learner') @Header('Cache-Control','private, no-store')
  @Throttle({default:{limit:30,ttl:60000}})
  reject(@CurrentUser() actor:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,
    @Body() _body:AcceptClassDto,@Query() _query:NoQueryDto) {
    return this.messaging.terminateInvitation(actor,id);
  }

  @Post(':id/cancel') @HttpCode(200) @Roles('tutor') @Header('Cache-Control','private, no-store')
  @Throttle({default:{limit:30,ttl:60000}})
  cancel(@CurrentUser() actor:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,
    @Body() _body:AcceptClassDto,@Query() _query:NoQueryDto) {
    return this.messaging.terminateInvitation(actor,id);
  }
}
