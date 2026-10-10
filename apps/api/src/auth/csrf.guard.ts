
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { AuthenticatedRequest } from './supabase-auth.guard.js';
import { CsrfService } from './csrf.service.js';
import type { CsrfBinding } from './csrf.service.js';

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

    const configuredOrigin = config.getOrThrow<string>(
      isProduction ? 'APP_ORIGIN' : 'FRONTEND_URL',
    );

    const url = new URL(configuredOrigin);

    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.href !== `${url.origin}/` ||
      (isProduction && url.protocol !== 'https:')
    ) {
      throw new Error('Invalid application origin');
    }

    this.allowedOrigin = url.origin;
  }

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') {
      throw new ForbiddenException(
        'Unsupported request context',
      );
    }

    const request = context
      .switchToHttp()
      .getRequest<AuthenticatedRequest>();

    if (SAFE_METHODS.has(request.method.toUpperCase())) {
      return true;
    }

    const origin = request.get('origin');

    if (!origin || origin !== this.allowedOrigin) {
      throw new ForbiddenException(
        'Invalid request origin',
      );
    }

    if (request.get('sec-fetch-site') === 'cross-site') {
      throw new ForbiddenException(
        'Cross-site request denied',
      );
    }

    const nonce =
      request.cookies?.[this.csrfService.cookieName];

    const token = request.get('x-csrf-token');

    const binding: CsrfBinding = request.auth
      ? {
          kind: 'authenticated',
          sessionId: request.auth.sessionId,
        }
      : {
          kind: 'anonymous',
        };

    if (!this.csrfService.verify(nonce, token, binding)) {
      throw new ForbiddenException(
        'Invalid CSRF token',
      );
    }

    return true;
  }
}
