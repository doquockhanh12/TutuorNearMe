
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import {
  ROLES_KEY,
  type AppRole,
} from './roles.decorator.js';

import type {
  AuthenticatedRequest,
} from './supabase-auth.guard.js';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles =
      this.reflector.getAllAndOverride<readonly AppRole[]>(
        ROLES_KEY,
        [context.getHandler(), context.getClass()],
      );

    // No role restriction: AuthGuard still handles authentication.
    if (requiredRoles === undefined) {
      return true;
    }

    // Invalid configuration must never grant access.
    if (requiredRoles.length === 0) {
      throw new ForbiddenException(
        'Role policy is empty',
      );
    }

    if (context.getType() !== 'http') {
      throw new UnauthorizedException(
        'Unsupported authorization context',
      );
    }

    const request = context
      .switchToHttp()
      .getRequest<AuthenticatedRequest>();

    const principal = request.auth;

    if (!principal) {
      throw new UnauthorizedException(
        'Authentication required',
      );
    }

    if (!requiredRoles.includes(principal.role)) {
      throw new ForbiddenException(
        'Insufficient permissions',
      );
    }

    return true;
  }
}
