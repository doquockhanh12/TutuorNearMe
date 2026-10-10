import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type { Response } from 'express';
import { Throttle } from '@nestjs/throttler';

import { UsersService } from '../users/users.service.js';
import { AuthCookieService } from './auth-cookie.service.js';
import {
  AuthSessionService,
  type AuthSessionTokens,
} from './auth-session.service.js';
import { SignInDto } from './dto/sign-in.dto.js';
import { Public } from './public.decorator.js';
import type { AuthenticatedRequest } from './supabase-auth.guard.js';
import { SupabaseJwtVerifier } from './supabase-jwt.verifier.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly sessions: AuthSessionService,
    private readonly verifier: SupabaseJwtVerifier,
    private readonly users: UsersService,
    private readonly cookies: AuthCookieService,
  ) {}

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('csrf')
  getAnonymousCsrf(
    @Res({ passthrough: true }) response: Response,
  ) {
    return {
      csrfToken: this.cookies.issueCsrf(response, { kind: 'anonymous' }),
    };
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('csrf/session')
  getSessionCsrf(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (!request.auth) throw new UnauthorizedException();
    return {
      csrfToken: this.cookies.issueCsrf(response, {
        kind: 'authenticated',
        sessionId: request.auth.sessionId,
      }),
    };
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() input: SignInDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const tokens = await this.sessions.signInWithPassword(
      input.email,
      input.password,
    );
    return this.establishSession(tokens, response);
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const refreshToken = this.cookies.readAuthCookie(
      request.cookies,
      'refresh',
    );
    if (!refreshToken) {
      throw new UnauthorizedException('Refresh session required');
    }
    const tokens = await this.sessions.refreshSession(refreshToken);
    return this.establishSession(tokens, response);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    try {
      await this.sessions.revokeSession(
        this.cookies.readAuthCookie(request.cookies, 'access'),
        this.cookies.readAuthCookie(request.cookies, 'refresh'),
      );
    } finally {
      this.cookies.clearSession(response);
    }
  }

  @Get('me')
  getMe(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (!request.auth) throw new UnauthorizedException();
    response.setHeader('Cache-Control', 'no-store');
    return {
      user: { id: request.auth.userId, role: request.auth.role },
    };
  }

  private async establishSession(
    tokens: AuthSessionTokens,
    response: Response,
  ) {
    const verified = await this.verifier.verifyAccessToken(tokens.accessToken);
    const user = await this.users.findByAuthUserId(verified.authUserId);

    if (!user) throw new UnauthorizedException('Account not found');
    if (user.status !== 'active') {
      throw new ForbiddenException('Account is not active');
    }
    if (!['learner', 'tutor', 'admin'].includes(user.role)) {
      throw new ForbiddenException('Invalid account role');
    }

    const csrfToken = this.cookies.establishSession(response, tokens, verified);
    return { user: { id: user.id, role: user.role }, csrfToken };
  }
}
