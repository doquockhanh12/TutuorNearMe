
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

import { IS_PROVISIONING_KEY } from './provisioning/provisioning.decorator.js';
import type { ProvisioningPrincipal } from './provisioning/provisioning.types.js';
import { UsersService } from '../users/users.service.js';
import { IS_PUBLIC_KEY } from './public.decorator.js';
import type { AppRole } from './roles.decorator.js';
import { SessionValidityService } from './session-validity.service.js';
import { getAuthCookieName } from './session-cookie.config.js';
import { SupabaseJwtVerifier } from './supabase-jwt.verifier.js';

export type AuthTransport = 'cookie' | 'bearer';

export interface AuthPrincipal {
  userId: string;
  authUserId: string;
  sessionId: string;
  role: AppRole;
  expiresAt: number;

  /**
   * Assigned only after authentication succeeds.
   *
   * Optional temporarily for compatibility with
   * existing controller test fixtures.
   *
   * An absent value must never bypass CSRF.
   */
  authTransport?: AuthTransport;
}

export type AuthenticatedRequest = Request & {
  cookies?: Record<string, unknown>;
  auth?: AuthPrincipal;
  provisioningAuth?: ProvisioningPrincipal;
};

interface AccessCredential {
  token: string;
  transport: AuthTransport;
}

const BEARER_PATTERN = /^Bearer ([^\s,]+)$/i;
const MAX_TOKEN_LENGTH = 8192;

@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly config: ConfigService,
    private readonly jwtVerifier: SupabaseJwtVerifier,
    private readonly sessionValidity: SessionValidityService,
    private readonly usersService: UsersService,
  ) {}

  async canActivate(
    context: ExecutionContext,
  ): Promise<boolean> {
    const isPublic =
      this.reflector.getAllAndOverride<boolean>(
        IS_PUBLIC_KEY,
        [
          context.getHandler(),
          context.getClass(),
        ],
      );

    const isProvisioning = this.reflector.getAllAndOverride<boolean>(
      IS_PROVISIONING_KEY, [context.getHandler(), context.getClass()],
    );
    if (isPublic && !isProvisioning) {
      return true;
    }

    if (context.getType() !== 'http') {
      throw new UnauthorizedException(
        'Unsupported authentication context',
      );
    }

    const request = context
      .switchToHttp()
      .getRequest<AuthenticatedRequest>();

    // Never retain an authentication principal
    // that was not established by this request.
    delete request.auth;
    delete request.provisioningAuth;

    /**
     * Step 1: Extract exactly one credential.
     *
     * Website:
     *   HttpOnly access cookie
     *
     * Android / iOS:
     *   Authorization: Bearer <JWT>
     */
    const credential =
      this.extractCredential(request);

    /**
     * Step 2: Cryptographic JWT verification.
     *
     * Checks signature, issuer, audience,
     * expiration, issued-at, and required claims.
     *
     * Never trust claims from an unverified JWT.
     */
    const verified =
      await this.jwtVerifier.verifyAccessToken(
        credential.token,
      );

    /**
     * Step 3: Authoritative session validation.
     *
     * The JWT can be cryptographically valid
     * even after the user logs out.
     *
     * Reject the JWT when its Supabase session:
     * - no longer exists;
     * - belongs to another user;
     * - has passed its session expiration.
     *
     * SessionValidityService checks the database
     * for every authenticated request.
     *
     * If the database check fails, access must
     * not be granted.
     */
    const session = {
      authUserId: verified.authUserId,
      sessionId: verified.sessionId,
    };
    if (isProvisioning) {
      await this.sessionValidity.assertRegisteredSession(session);
    } else {
      await this.sessionValidity.assertSession(session);
    }

    if (isProvisioning) {
      request.provisioningAuth = { ...verified, authTransport: credential.transport, accessToken: credential.token };
      return true;
    }

    /**
     * Step 4: Authoritative application account.
     *
     * Application roles and account status
     * are read from the database.
     *
     * They are never accepted directly from
     * client input or JWT custom claims.
     */
    let user;
    try {
      user = await this.usersService.findByAuthUserId(
        verified.authUserId,
      );
    } catch {
      throw new ServiceUnavailableException('Account verification unavailable');
    }

    if (!user) {
      throw new UnauthorizedException(
        'Account not found',
      );
    }

    /**
     * Account suspension is effective for
     * subsequent requests once the database
     * status change is committed.
     */
    if (user.status !== 'active') {
      throw new ForbiddenException(
        'Account is not active',
      );
    }

    if (
      user.role !== 'learner' &&
      user.role !== 'tutor' &&
      user.role !== 'admin' &&
      user.role !== 'super_admin'
    ) {
      throw new ForbiddenException(
        'Invalid account role',
      );
    }

    /**
     * Step 5: Establish the authenticated
     * request principal.
     *
     * CsrfGuard and RolesGuard run after this
     * guard and rely on request.auth.
     */
    // An isolated Super Admin may manage Admin accounts, not platform operations.
    if (user.role === 'super_admin') {
      const allowed = /^\/api\/(?:auth(?:\/|$)|super-admin(?:\/|$)|users\/me\/profile(?:\/|$))/.test(request.originalUrl?.split('?')[0] || request.path || '');
      if (!allowed) throw new ForbiddenException('Super Admin access is restricted');
    }

    request.auth = {
      userId: user.id,
      authUserId: verified.authUserId,
      sessionId: verified.sessionId,
      role: user.role,
      expiresAt: verified.expiresAt,
      authTransport: credential.transport,
    };

    return true;
  }

  private extractCredential(
    request: AuthenticatedRequest,
  ): AccessCredential {
    const authorization =
      request.get('authorization');

    /**
     * Explicit Authorization takes precedence.
     *
     * Reject mixed credentials instead of
     * silently choosing Cookie or Bearer.
     */
    if (authorization !== undefined) {
      if (
        request.get('cookie') !== undefined
      ) {
        throw new UnauthorizedException(
          'Mixed authentication credentials',
        );
      }

      const match =
        BEARER_PATTERN.exec(authorization);

      if (
        !match ||
        !match[1] ||
        match[1].length > MAX_TOKEN_LENGTH
      ) {
        throw new UnauthorizedException(
          'Invalid authorization header',
        );
      }

      return {
        token: match[1],
        transport: 'bearer',
      };
    }

    /**
     * Website authentication through the
     * existing secure HttpOnly access cookie.
     */
    const cookieName = getAuthCookieName(
      'access',
      this.config.get<string>('NODE_ENV'),
    );

    const token =
      request.cookies?.[cookieName];

    if (
      typeof token !== 'string' ||
      token.length === 0 ||
      token.length > MAX_TOKEN_LENGTH
    ) {
      throw new UnauthorizedException(
        'Authentication required',
      );
    }

    return {
      token,
      transport: 'cookie',
    };
  }
}