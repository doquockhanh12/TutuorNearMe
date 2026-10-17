import { Body, Controller, Header, HttpCode, HttpStatus, Post, Query, Req, Res, ValidationPipe, UnauthorizedException } from '@nestjs/common';
import type { Response } from 'express';
import { Throttle } from '@nestjs/throttler';
import { NoQueryDto } from '../common/read-api.js';
import { AuthCookieService } from './auth-cookie.service.js';
import { AuthLifecycleService } from './auth-lifecycle.service.js';
import { ChangePasswordDto, EmailTokenDto, ForgotPasswordDto, ResetPasswordDto } from './dto/lifecycle.dto.js';
import { Public } from './public.decorator.js';
import type { AuthenticatedRequest } from './supabase-auth.guard.js';

const strict = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true });

@Controller('auth')
export class AuthLifecycleController {
  constructor(private readonly lifecycle: AuthLifecycleService, private readonly cookies: AuthCookieService) {}

  @Public()
  @Post('password/forgot')
  @Header('Cache-Control', 'no-store')
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async forgot(@Body(strict) input: ForgotPasswordDto, @Query(strict) _query: NoQueryDto) {
    await this.lifecycle.forgotPassword(input.email);
    return { message: 'If the account is eligible, password recovery instructions will be sent' };
  }

  @Public()
  @Post('password/reset')
  @Header('Cache-Control', 'no-store')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  reset(@Body(strict) input: ResetPasswordDto, @Query(strict) _query: NoQueryDto) {
    return this.lifecycle.resetPassword(input.tokenHash, input.newPassword, input.recoveryAccessToken);
  }

  @Public()
  @Post('email/verify')
  @Header('Cache-Control', 'no-store')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  verify(@Body(strict) input: EmailTokenDto, @Query(strict) _query: NoQueryDto) {
    return this.lifecycle.verifyEmail(input.tokenHash);
  }

  @Post('password/change')
  @Header('Cache-Control', 'no-store')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async change(@Body(strict) input: ChangePasswordDto, @Query(strict) _query: NoQueryDto, @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response) {
    if (!request.auth) throw new UnauthorizedException();
    const token = request.auth.authTransport === 'bearer'
      ? request.get('authorization')?.replace(/^Bearer /i, '') : this.cookies.readAuthCookie(request.cookies, 'access');
    if (!token) throw new UnauthorizedException();
    await this.lifecycle.changePassword(request.auth, token, input.currentPassword, input.newPassword);
    this.cookies.clearSession(response);
  }
}
