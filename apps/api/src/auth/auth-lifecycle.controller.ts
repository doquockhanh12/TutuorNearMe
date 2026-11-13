import {
  Body,
  Controller,
  Header,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { AccountSessionService } from './account-session.service.js';
import { AuthCookieService } from './auth-cookie.service.js';
import { AuthFlowService } from './auth-flow.service.js';
import { AuthTransportService } from './auth-transport.service.js';
import {
  AuthForgotDto,
  AuthPasswordChangeDto,
  AuthProofDto,
  AuthResetDto,
} from './dto/auth-v5.dto.js';
import { NativeAuth } from './native-auth.decorator.js';
import { Public } from './public.decorator.js';
import type { AuthenticatedRequest } from './supabase-auth.guard.js';
import { NoQueryDto } from '../common/read-api.js';

@Controller('auth')
export class AuthLifecycleController {
  constructor(
    private readonly flows: AuthFlowService,
    private readonly sessions: AccountSessionService,
    private readonly cookies: AuthCookieService,
    private readonly transport: AuthTransportService,
  ) {}

  @Public()
  @NativeAuth()
  @Post('password/forgot')
  @Header('Cache-Control', 'no-store')
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  forgot(
    @Body() input: AuthForgotDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
    @Query() _query: NoQueryDto = {},
  ) {
    return this.transport.flow(
      this.flows.forgotPassword(input, this.transport.client(request)),
      request,
      response,
    );
  }

  @Public()
  @NativeAuth()
  @Post('password/reset')
  @Header('Cache-Control', 'no-store')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  reset(
    @Body() input: AuthResetDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
    @Query() _query: NoQueryDto = {},
  ) {
    // Recovery revokes only its fixed target account; never clear an unrelated sibling's cookies.
    return this.transport.flow(
      this.flows.resetPassword(input, this.transport.client(request, input)),
      request,
      response,
    );
  }

  @Public()
  @NativeAuth()
  @Post('email/verify')
  @Header('Cache-Control', 'no-store')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  verify(
    @Body() input: AuthProofDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
    @Query() _query: NoQueryDto = {},
  ) {
    return this.transport.flow(
      this.flows.verify(input, this.transport.client(request, input)),
      request,
      response,
    );
  }

  @Post('password/change')
  @Header('Cache-Control', 'no-store')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async change(
    @Body() input: AuthPasswordChangeDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
    @Query() _query: NoQueryDto = {},
  ) {
    await this.sessions.changePassword(
      this.transport.claims(request),
      input.currentPassword,
      input.newPassword,
      input.operationId,
    );
    this.cookies.clearSession(response);
  }
}
