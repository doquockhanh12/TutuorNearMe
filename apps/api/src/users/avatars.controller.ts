import { Body, Controller, Delete, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { privateFileResponse } from '../common/private-file-response.js';
import { ApiOperation } from '@nestjs/swagger';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser, NoQueryDto } from '../common/read-api.js';
import { AvatarsService } from './avatars.service.js';
import { AvatarOperationDto, AvatarUploadIntentDto } from './dto/avatar.dto.js';

@Controller('users')
@Roles('learner', 'tutor', 'admin')
export class AvatarsController {
  constructor(private readonly avatars: AvatarsService) {}

  @Get('me/avatar/content')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async ownContent(@CurrentUser() actor: AuthPrincipal, @Query() _query: NoQueryDto,
    @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    return privateFileResponse(request, response, signal => this.avatars.content(actor.userId, actor.userId, signal));
  }

  @Get(':userId/avatar/content')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async content(@CurrentUser() actor: AuthPrincipal, @Param('userId', new ParseUUIDPipe()) id: string, @Query() _query: NoQueryDto,
    @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    return privateFileResponse(request, response, signal => this.avatars.content(actor.userId, id, signal));
  }

  @Get('me/avatar')
  @Header('Cache-Control', 'private, no-store')
  own(@CurrentUser() actor: AuthPrincipal, @Query() _query: NoQueryDto) {
    return this.avatars.read(actor.userId, actor.userId);
  }

  @Get(':userId/avatar')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Authenticated Learner, Tutor and Admin may view another user avatar' })
  read(@CurrentUser() actor: AuthPrincipal, @Param('userId', new ParseUUIDPipe()) id: string, @Query() _query: NoQueryDto) {
    return this.avatars.read(actor.userId, id);
  }

  @Post('me/avatar/upload-intents')
  @Roles('learner', 'tutor')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Upload or replace own avatar; only PNG/JPEG, at most 10 MiB' })
  intent(@CurrentUser() actor: AuthPrincipal, @Body() body: AvatarUploadIntentDto) {
    return this.avatars.intent(actor.userId, body);
  }

  @Post('me/avatar/:id/confirm')
  @Roles('learner', 'tutor')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  confirm(@CurrentUser() actor: AuthPrincipal, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: AvatarOperationDto) {
    return this.avatars.confirm(actor.userId, id, body.operationId);
  }

  @Delete('me/avatar')
  @Roles('learner', 'tutor')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  remove(@CurrentUser() actor: AuthPrincipal, @Body() body: AvatarOperationDto) {
    return this.avatars.remove(actor.userId, body.operationId);
  }
}
