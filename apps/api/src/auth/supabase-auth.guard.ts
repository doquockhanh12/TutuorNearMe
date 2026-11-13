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
import { AccountSessionService } from './account-session.service.js';
import { bindRequestPrincipal } from './auth-scope.js';
import type { AccountLoginMethod } from './app-session-token.js';
import { IS_PUBLIC_KEY } from './public.decorator.js';
import type { AppRole } from './roles.decorator.js';
import { getAuthCookieName } from './session-cookie.config.js';
import { OPTIONAL_LINK_AUTH_KEY } from './native-auth.decorator.js';
import type { ProvisioningPrincipal } from './provisioning/provisioning.types.js';

export type AuthTransport = 'cookie' | 'bearer';
/** userId always means the business Account ID; authUserId is the common identity UID. */
export interface AuthPrincipal {
  userId: string;
  authUserId: string;
  sessionId: string;
  role: AppRole;
  expiresAt: number;
  authTransport?: AuthTransport;
  context?: string;
  grantId?: string;
  loginMethod?: AccountLoginMethod;
  credentialRevision?: string;
  grantRevision?: string;
}
export type AuthenticatedRequest = Request & {
  cookies?: Record<string, unknown>;
  auth?: AuthPrincipal;
  provisioningAuth?: ProvisioningPrincipal;
};
const roles = new Set(['learner', 'tutor', 'admin', 'super_admin']);
const contextUuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const denied = () =>
  new UnauthorizedException({
    code: 'AUTH_SESSION_INVALID',
    message: 'Authentication required',
  });
@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly config: ConfigService,
    private readonly accounts: AccountSessionService,
  ) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') throw denied();
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    delete request.auth;
    delete request.provisioningAuth;
    const metadata = [context.getHandler(), context.getClass()];
    const publicRoute = this.reflector.getAllAndOverride<boolean>(
      IS_PUBLIC_KEY,
      metadata,
    );
    const linkAuth =
      this.reflector.getAllAndOverride<boolean>(
        OPTIONAL_LINK_AUTH_KEY,
        metadata,
      ) && request.body?.intent === 'link';
    if (publicRoute && !linkAuth) return true;
    const { token, transport } = this.credential(request);
    const account = request.get('x-account-id'),
      expectedContext = request.get('x-account-context');
    const path = request.originalUrl?.split('?')[0] || request.path || '';
    const bootstrap = path === '/api/auth/me';
    if (
      Boolean(account) !== Boolean(expectedContext) ||
      (!bootstrap && (!account || !expectedContext))
    )
      throw denied();
    if (
      (account && !contextUuid.test(account)) ||
      (expectedContext && !contextUuid.test(expectedContext))
    )
      throw denied();
    let verified;
    try {
      verified = await this.accounts.authenticate(
        token,
        account && expectedContext
          ? { accountId: account, context: expectedContext }
          : undefined,
      );
    } catch (error) {
      if (
        !(error instanceof UnauthorizedException) ||
        request.method !== 'POST' ||
        path !== '/api/auth/account/switch' ||
        !account ||
        !expectedContext
      )
        throw error;
      verified = await this.accounts.authenticateSwitchRetry(
        token,
        request.body?.operationId,
        request.body?.accountId,
        request.body?.password,
        { accountId: account, context: expectedContext },
      );
    }
    if (!roles.has(verified.role))
      throw new ForbiddenException({
        code: 'AUTH_ROLE_INVALID',
        message: 'Role unavailable',
      });
    if (
      verified.role === 'super_admin' &&
      !/^\/api\/(?:auth(?:\/|$)|super-admin(?:\/|$)|users\/me\/profile(?:\/|$))/.test(
        path,
      )
    ) {
      throw new ForbiddenException('Super Admin access is restricted');
    }
    request.auth = {
      userId: verified.accountId,
      authUserId: verified.authUserId,
      sessionId: verified.sessionId,
      role: verified.role as AppRole,
      expiresAt: verified.expiresAt,
      authTransport: transport,
      context: verified.context,
      grantId: verified.grantId,
      loginMethod: verified.loginMethod,
      credentialRevision: verified.credentialRevision,
      grantRevision: verified.grantRevision,
    };
    bindRequestPrincipal(request.auth);
    return true;
  }
  private credential(request: AuthenticatedRequest): {
    token: string;
    transport: AuthTransport;
  } {
    const authorization = request.get('authorization');
    if (authorization !== undefined) {
      if (request.get('cookie') !== undefined) throw denied();
      const match = /^Bearer ([^\s,]+)$/i.exec(authorization);
      if (!match?.[1] || match[1].length > 8192) throw denied();
      return { token: match[1], transport: 'bearer' };
    }
    const token =
      request.cookies?.[
        getAuthCookieName('access', this.config.get<string>('NODE_ENV'))
      ];
    if (typeof token !== 'string' || !token || token.length > 8192)
      throw denied();
    return { token, transport: 'cookie' };
  }
}
