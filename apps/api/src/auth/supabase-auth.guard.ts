
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

import { UsersService } from '../users/users.service.js';
import { IS_PUBLIC_KEY } from './public.decorator.js';
import { getAuthCookieName } from './session-cookie.config.js';
import { SupabaseJwtVerifier } from './supabase-jwt.verifier.js';
import type { AppRole } from './roles.decorator.js';

export interface AuthPrincipal {
  userId: string;
  authUserId: string;
  sessionId: string;
  role: AppRole;
  expiresAt: number;
}

export type AuthenticatedRequest = Request & {
  cookies?: Record<string, unknown>;
  auth?: AuthPrincipal;
};

@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly config: ConfigService,
    private readonly jwtVerifier: SupabaseJwtVerifier,
    private readonly usersService: UsersService,
  ) {}

  async canActivate(
    context: ExecutionContext,
  ): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(
      IS_PUBLIC_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (isPublic) {
      return true;
    }

    if (context.getType() !== 'http') {
      throw new UnauthorizedException(
        'Unsupported authentication context',
      );
    }

    const request =
      context.switchToHttp().getRequest<AuthenticatedRequest>();

    const cookieName = getAuthCookieName(
      'access',
      this.config.get<string>('NODE_ENV'),
    );

    const token = request.cookies?.[cookieName];

    if (typeof token !== 'string' || !token) {
      throw new UnauthorizedException(
        'Authentication required',
      );
    }

    const verified =
      await this.jwtVerifier.verifyAccessToken(token);

    const user = await this.usersService.findByAuthUserId(
      verified.authUserId,
    );

    if (!user) {
      throw new UnauthorizedException(
        'Account not found',
      );
    }

    if (user.status !== 'active') {
      throw new ForbiddenException(
        'Account is not active',
      );
    }

    if (
      user.role !== 'learner' &&
      user.role !== 'tutor' &&
      user.role !== 'admin'
    ) {
      throw new ForbiddenException(
        'Invalid account role',
      );
    }

    request.auth = {
      userId: user.id,
      authUserId: verified.authUserId,
      sessionId: verified.sessionId,
      role: user.role,
      expiresAt: verified.expiresAt,
    };

    return true;
  }
}
