import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser, NoQueryDto, PageQueryDto } from '../common/read-api.js';
import { CreateInvitationDto, CreateMessageDto, StartConversationDto } from './message.dto.js';
import { MessagingService } from './messaging.service.js';
import { IdentityVerificationGuard } from '../authorization/identity-verification.guard.js';
import { ConversationQueryDto } from './conversation-query.dto.js';
import { ChatV2Guard } from './chat-v2.guard.js';

@Controller('conversations') @Roles('learner','tutor') @UseGuards(ChatV2Guard)
export class MessagingController {
  constructor(private readonly messaging: MessagingService) {}
  @Post() @UseGuards(IdentityVerificationGuard) @Header('Cache-Control','private, no-store')
  @Throttle({default:{limit:10,ttl:60000}})
  start(@CurrentUser() actor:AuthPrincipal,@Body() input:StartConversationDto,@Query() _query:NoQueryDto) {
    return this.messaging.start(actor,input);
  }
  @Post(':id/invitations') @Roles('tutor') @UseGuards(IdentityVerificationGuard)
  @Header('Cache-Control','private, no-store') @Throttle({default:{limit:10,ttl:60000}})
  invite(@CurrentUser() actor:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,
    @Body() input:CreateInvitationDto,@Query() _query:NoQueryDto) {
    return this.messaging.invite(actor,id,input);
  }
  @Get() @Header('Cache-Control','private, no-store')
  list(@CurrentUser() actor:AuthPrincipal,@Query() query:ConversationQueryDto) { return this.messaging.list(actor,query); }
  @Get(':id/messages') @Header('Cache-Control','private, no-store')
  messages(@CurrentUser() actor:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Query() query:PageQueryDto) {
    return this.messaging.messages(actor,id,query);
  }
  @Post(':id/messages') @Header('Cache-Control','private, no-store') @Throttle({default:{limit:30,ttl:60000}})
  send(@CurrentUser() actor:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Body() input:CreateMessageDto,@Query() _query:NoQueryDto) {
    return this.messaging.send(actor,id,input);
  }
}
