import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';

import type { AuthSessionTokens } from './auth-session.service.js';
import { CsrfService, type CsrfBinding } from './csrf.service.js';
import {
  getAuthCookieName,
  getAuthCookieOptions,
  getClearAuthCookieOptions,
  type AuthCookieType,
} from './session-cookie.config.js';
import type { VerifiedSupabaseToken } from './supabase-jwt.verifier.js';

@Injectable()
export class AuthCookieService {
  constructor(
    private readonly config: ConfigService,
    private readonly csrf: CsrfService,
  ) {}

  readAuthCookie(
    cookies: Record<string, unknown> | undefined,
    type: AuthCookieType,
  ): string | undefined {
    const value = cookies?.[
      getAuthCookieName(type, this.config.get<string>('NODE_ENV'))
    ];
    return typeof value === 'string' && value ? value : undefined;
  }

  issueCsrf(response: Response, binding: CsrfBinding, existingNonce?: unknown): string {
    if (existingNonce !== undefined) {
      const reused = this.csrf.reuse(existingNonce, binding);
      if (reused) {
        response.setHeader('Cache-Control', 'no-store');
        return reused;
      }
    }
    const { nonce, token } = this.csrf.issue(binding);
    response.cookie(
      this.csrf.cookieName,
      nonce,
      this.csrf.getCookieOptions(),
    );
    response.setHeader('Cache-Control', 'no-store');
    return token;
  }

  bootstrapCsrf(response: Response, binding: CsrfBinding, cookies?: Record<string, unknown>): string {
    const nonce = cookies?.[this.csrf.cookieName];
    return nonce === undefined ? this.issueCsrf(response, binding) : this.issueCsrf(response, binding, nonce);
  }

  establishSession(
    response: Response,
    tokens: AuthSessionTokens,
    verified: VerifiedSupabaseToken,
  ): string {
    const remainingMs = Math.min(
      verified.expiresAt * 1000 - Date.now(),
      tokens.expiresIn * 1000,
    );
    if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
      throw new UnauthorizedException('Invalid session');
    }

    const nodeEnv = this.config.get<string>('NODE_ENV');
    const accessOptions = getAuthCookieOptions('access', nodeEnv);

    response.cookie(
      getAuthCookieName('access', nodeEnv),
      tokens.accessToken,
      {
        ...accessOptions,
        maxAge: Math.min(accessOptions.maxAge ?? remainingMs, remainingMs),
      },
    );
    response.cookie(
      getAuthCookieName('refresh', nodeEnv),
      tokens.refreshToken,
      getAuthCookieOptions('refresh', nodeEnv),
    );

    return this.issueCsrf(response, {
      kind: 'authenticated',
      sessionId: verified.sessionId,
    });
  }

  clearSession(response: Response): void {
    const nodeEnv = this.config.get<string>('NODE_ENV');
    for (const type of ['access', 'refresh'] as const) {
      response.clearCookie(
        getAuthCookieName(type, nodeEnv),
        getClearAuthCookieOptions(type, nodeEnv),
      );
    }
    response.clearCookie(
      this.csrf.cookieName,
      this.csrf.getClearCookieOptions(),
    );
    response.setHeader('Cache-Control', 'no-store');
  }
}
