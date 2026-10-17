
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type {
  AuthenticatedRequest,
} from './supabase-auth.guard.js';
import { CsrfService } from './csrf.service.js';
import { PROVIDER_WEBHOOK_KEY } from '../payments/sandbox-provider.js';
import type {
  CsrfBinding,
} from './csrf.service.js';

const SAFE_METHODS = new Set([
  'GET',
  'HEAD',
  'OPTIONS',
]);

@Injectable()
export class CsrfGuard implements CanActivate {
  private readonly allowedOrigin: string;

  constructor(
    config: ConfigService,
    private readonly csrfService: CsrfService,
  ) {
    const isProduction =
      config.get<string>('NODE_ENV') === 'production';

    const configuredOrigin =
      config.getOrThrow<string>(
        isProduction
          ? 'APP_ORIGIN'
          : 'FRONTEND_URL',
      );

    const url = new URL(configuredOrigin);

    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.href !== `${url.origin}/` ||
      (isProduction && url.protocol !== 'https:')
    ) {
      throw new Error(
        'Invalid application origin',
      );
    }

    this.allowedOrigin = url.origin;
  }

  canActivate(
    context: ExecutionContext,
  ): boolean {
    if (context.getType() !== 'http') {
      throw new ForbiddenException(
        'Unsupported request context',
      );
    }

    const request = context
      .switchToHttp()
      .getRequest<AuthenticatedRequest>();

    const method = request.method.toUpperCase();
    // Only this decorated provider route uses a raw-body signature guard instead of cookie CSRF.
    if(method==='POST'&&Reflect.getMetadata(PROVIDER_WEBHOOK_KEY,context.getHandler())===true)return true;

    // Safe HTTP methods do not require CSRF tokens.
    // Controllers must not mutate state through GET.
    if (SAFE_METHODS.has(method)) {
      return true;
    }

    const principal = request.auth ?? request.provisioningAuth;
    const origin = request.get('origin');
    const fetchSite = request.get('sec-fetch-site');

    // Reject explicitly cross-site requests.
    // Native applications normally do not send
    // browser Fetch Metadata headers.
    if (fetchSite === 'cross-site') {
      throw new ForbiddenException(
        'Cross-site request denied',
      );
    }

    /**
     * Native mobile authentication:
     *
     * SupabaseAuthGuard must have already verified
     * the Bearer JWT and assigned authTransport.
     *
     * An Authorization header alone is NEVER
     * sufficient to bypass CSRF validation.
     */
    if (principal?.authTransport === 'bearer') {
      // A Bearer-authenticated request must not
      // contain browser cookies.
      if (request.get('cookie') !== undefined) {
        throw new ForbiddenException(
          'Mixed authentication credentials',
        );
      }

      // Native clients may omit Origin.
      // If Origin is supplied, restrict it to
      // the trusted application origin.
      if (
        origin !== undefined &&
        origin !== this.allowedOrigin
      ) {
        throw new ForbiddenException(
          'Invalid request origin',
        );
      }

      return true;
    }

    /**
     * Browser cookie authentication:
     *
     * Preserve strict Origin and CSRF validation.
     *
     * This branch also covers public endpoints
     * such as login, refresh and logout.
     */
    if (
      !origin ||
      origin !== this.allowedOrigin
    ) {
      throw new ForbiddenException(
        'Invalid request origin',
      );
    }

    const nonce =
      request.cookies?.[
        this.csrfService.cookieName
      ];

    const token =
      request.get('x-csrf-token');

    const binding: CsrfBinding =
      principal
        ? {
            kind: 'authenticated',
            sessionId: principal.sessionId,
          }
        : {
            kind: 'anonymous',
          };

    if (
      !this.csrfService.verify(
        nonce,
        token,
        binding,
      )
    ) {
      throw new ForbiddenException(
        'Invalid CSRF token',
      );
    }

    return true;
  }
}
