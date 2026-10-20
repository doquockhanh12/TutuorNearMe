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
  ServiceUnavailableException,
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
import { LogoutAllDto } from './dto/logout-all.dto.js';
import { Provisioning } from './provisioning/provisioning.decorator.js';
import { Public } from './public.decorator.js';
import { SessionRevocationService } from './session-revocation.service.js';
import { SessionValidityService } from './session-validity.service.js';
import type { AuthenticatedRequest } from './supabase-auth.guard.js';
import { SupabaseJwtVerifier } from './supabase-jwt.verifier.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly sessions: AuthSessionService,
    private readonly verifier: SupabaseJwtVerifier,
    private readonly users: UsersService,
    private readonly cookies: AuthCookieService,
    private readonly validity: SessionValidityService,
    private readonly revocations: SessionRevocationService,
  ) {}

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('csrf')
  getAnonymousCsrf(
    @Res({ passthrough: true }) response: Response,
    @Req() request?: AuthenticatedRequest,
  ) {
    return {
      csrfToken: this.cookies.bootstrapCsrf(response, { kind: 'anonymous' }, request?.cookies),
    };
  }

  @Provisioning()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('register/csrf')
  getRegistrationCsrf(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (!request.provisioningAuth) throw new UnauthorizedException();
    return { csrfToken: this.cookies.bootstrapCsrf(response, {
      kind: 'authenticated', sessionId: request.provisioningAuth.sessionId,
    }, request.cookies) };
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('csrf/session')
  getSessionCsrf(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (!request.auth) throw new UnauthorizedException();
    return {
      csrfToken: this.cookies.bootstrapCsrf(response, {
        kind: 'authenticated',
        sessionId: request.auth.sessionId,
      }, request.cookies),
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
    try {
      return await this.establishSession(tokens, response);
    } catch (error) {
      // A password grant created this new session, unlike a refresh of an existing device.
      this.cookies.clearSession(response); 
      try {
        if ((await this.sessions.revokeSessionWithOutcome(tokens.accessToken)).status !== 'confirmed') {
          throw new ServiceUnavailableException('Session cleanup not confirmed');
        }
      } catch (cleanupError) {
        // If the provider cannot confirm logout, deny the admitted session locally too.
        try {
          const identity = await this.verifier.verifyAccessToken(tokens.accessToken);
          if (this.validity.registryEnforced) await this.revocations.revokeSession(identity);
        } catch { /* Report incomplete cleanup without hiding the original admission error. */ }
        throw new ServiceUnavailableException({ code: 'AUTH_LOGIN_CLEANUP_UNCONFIRMED',
          stage: 'login_cleanup', message: 'Login could not be completed safely' },
          { cause: new AggregateError([error, cleanupError], 'Login cleanup incomplete') });
      }
      throw error;
    }
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (request.get('authorization') !== undefined) {
      throw new UnauthorizedException('Refresh requires cookie authentication');
    }
    const refreshToken = this.cookies.readAuthCookie(
      request.cookies,
      'refresh',
    );
    if (!refreshToken) {
      this.cookies.clearSession(response);
      throw new UnauthorizedException('Refresh session required');
    }
    try {
      const tokens = await this.sessions.refreshSession(refreshToken);
      return await this.establishSession(tokens, response);
    } catch (error) {
      if (error instanceof UnauthorizedException) this.cookies.clearSession(response);
      throw error;
    }
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    try {
      if (!request.auth) throw new UnauthorizedException();
      let localRevocation = 'not_enabled';
      if (this.validity.registryEnforced) {
        await this.revocations.revokeSession(request.auth);
        localRevocation = 'committed';
      }
      const accessToken = request.auth.authTransport === 'bearer'
        ? request.get('authorization')?.replace(/^Bearer /i, '')
        : this.cookies.readAuthCookie(request.cookies, 'access');
      let upstream;
      try {
        // Never rotate refresh credentials after the local security transaction.
        upstream = await this.sessions.revokeSessionWithOutcome(accessToken);
      } catch {
        upstream = { status: 'not_confirmed', reason: 'upstream_unavailable' };
      }
      if (upstream.status !== 'confirmed') {
        throw new ServiceUnavailableException({
          statusCode: 503, message: 'Upstream session revocation not confirmed',
          localRevocation, upstreamRevocation: upstream,
        });
      }
    } finally {
      this.cookies.clearSession(response);
    }
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('logout-all')
  @HttpCode(HttpStatus.OK)
  async logoutAll(
    @Body() input: LogoutAllDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    let clearCookies = true;
    response.setHeader('Cache-Control', 'no-store');
    try {
      if (!request.auth) throw new UnauthorizedException();
      if (!this.validity.registryEnforced) {
        throw new ServiceUnavailableException('Session registry enforcement is not enabled');
      }
      const result = await this.revocations.revokeAllSessions(request.auth, input.operationId);
      // A retried receipt must not log out a newer, still-authorized Web session.
      try {
        await this.validity.assertRegisteredSession(request.auth);
        clearCookies = false;
      } catch (error) {
        if (!(error instanceof UnauthorizedException)) throw error;
      }
      // Supabase v2.197 /logout global is unbounded: it can destroy post-barrier logins on retries.
      // The prepared hook denies old refreshes; do not claim their tokens were physically revoked.
      return {
        localRevocation: 'committed', operationId: result.operationId,
        generation: result.generation.toString(),
        upstreamRevocation: { status: 'not_confirmed', reason: 'bounded_revocation_unsupported' },
      };
    } finally {
      if (clearCookies) this.cookies.clearSession(response);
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
    await this.validity.assertSession(verified);
    let user;
    try {
      user = await this.users.findByAuthUserId(verified.authUserId);
    } catch (error) {
      throw new ServiceUnavailableException({ code: 'AUTH_ACCOUNT_LOOKUP_UNAVAILABLE',
        stage: 'account_lookup', message: 'Account verification unavailable' }, { cause: error });
    }

    if (!user) throw new UnauthorizedException({ code: 'AUTH_ACCOUNT_NOT_PROVISIONED', message: 'Account unavailable' });
    if (user.status !== 'active') {
      throw new ForbiddenException({ code: 'AUTH_ACCOUNT_UNAVAILABLE', message: 'Account is not active' });
    }
    if (!['learner', 'tutor', 'admin', 'super_admin'].includes(user.role)) {
      throw new ForbiddenException('Invalid account role');
    }

    await this.validity.assertSession(verified);
    try {
      const csrfToken = this.cookies.establishSession(response, tokens, verified);
      return { user: { id: user.id, role: user.role }, csrfToken };
    } catch (error) {
      this.cookies.clearSession(response);
      throw new ServiceUnavailableException({ code: 'AUTH_COOKIE_ESTABLISHMENT_FAILED',
        stage: 'cookie_establishment', message: 'Session cookies unavailable' }, { cause: error });
    }
  }
}
