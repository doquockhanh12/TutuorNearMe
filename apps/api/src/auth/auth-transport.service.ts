import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import type { AppSessionClaims } from './app-session-token.js';
import type { AccountSessionResult } from './account-session.service.js';
import { AuthCookieService } from './auth-cookie.service.js';
import type { FlowClientContext, FlowOutcome } from './auth-flow.types.js';
import type {
  AuthenticatedRequest,
  AuthPrincipal,
} from './supabase-auth.guard.js';

const denied = () =>
  new UnauthorizedException({
    code: 'AUTH_SESSION_INVALID',
    message: 'Authentication required',
  });
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const nonce = /^[A-Za-z0-9_-]{43}$/;

/** Browser secrets stay HttpOnly; native callers receive only application tokens. */
@Injectable()
export class AuthTransportService {
  constructor(
    private readonly config: ConfigService,
    private readonly cookies: AuthCookieService,
  ) {}

  native(request: AuthenticatedRequest) {
    if (request.get('x-tnm-client') !== 'native') return false;
    if (
      [
        'cookie',
        'origin',
        'sec-fetch-site',
        'sec-fetch-mode',
        'sec-fetch-dest',
      ].some((header) => request.get(header) !== undefined)
    )
      throw denied();
    return true;
  }

  client(
    request: AuthenticatedRequest,
    input?: { flowId?: string; operationId?: string; flowNonce?: string },
  ): FlowClientContext {
    const native = this.native(request);
    const id = input?.flowId ?? input?.operationId;
    const supplied = native
      ? (input?.flowNonce ?? request.get('x-auth-flow-nonce'))
      : id && uuid.test(id)
        ? request.cookies?.[this.flowCookie(id)]
        : undefined;
    if (
      supplied !== undefined &&
      (typeof supplied !== 'string' || !nonce.test(supplied))
    )
      throw denied();
    if (
      !native &&
      (input?.flowNonce !== undefined ||
        request.get('x-auth-flow-nonce') !== undefined)
    )
      throw denied();
    return {
      native,
      ...(supplied ? { proof: supplied } : {}),
      ...(request.auth ? { principal: request.auth } : {}),
    };
  }

  async flow(
    result: FlowOutcome | Promise<FlowOutcome>,
    request: AuthenticatedRequest,
    response: Response,
  ) {
    const outcome = await result;
    const native = this.native(request);
    response.setHeader('Cache-Control', 'no-store');
    if (outcome.flow) {
      if (!uuid.test(outcome.flow.id) || !nonce.test(outcome.flow.nonce))
        throw denied();
      if (!native)
        response.cookie(this.flowCookie(outcome.flow.id), outcome.flow.nonce, {
          httpOnly: true,
          secure: this.config.get<string>('NODE_ENV') === 'production',
          sameSite: 'lax',
          path: '/api/auth',
          maxAge: 600_000,
        });
    }
    const body = outcome.session
      ? this.session(outcome.session, request, response)
      : outcome.body;
    if (!native && (body.state === 'reauthentication_required' ||
        body.state === 'account_selection_required' && request.method === 'POST'))
      this.cookies.clearSession(response);
    return {
      ...body,
      ...(native && outcome.flow ? { flowNonce: outcome.flow.nonce } : {}),
    };
  }

  session(
    result: AccountSessionResult,
    request: AuthenticatedRequest,
    response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    if (this.native(request)) return result;
    const sessionId = result.tokens.refreshToken.slice(0, 36);
    if (!uuid.test(sessionId)) throw denied();
    const csrfToken = this.cookies.establishSession(response, result.tokens, {
      sessionId,
      expiresAt: Math.floor(Date.now() / 1000) + result.tokens.expiresIn,
    });
    return {
      state: result.state,
      ...(result.accessScope ? { accessScope: result.accessScope } : {}),
      user: result.user,
      context: result.context,
      csrfToken,
    };
  }

  principal(request: AuthenticatedRequest): AuthPrincipal {
    if (!request.auth) throw denied();
    return request.auth;
  }

  claims(request: AuthenticatedRequest): AppSessionClaims {
    const principal = this.principal(request);
    if (
      !principal.context ||
      !principal.grantId ||
      !principal.loginMethod ||
      !principal.credentialRevision ||
      !principal.grantRevision ||
      principal.expiresAt <= Math.floor(Date.now() / 1000)
    )
      throw denied();
    return {
      accountId: principal.userId,
      authUserId: principal.authUserId,
      sessionId: principal.sessionId,
      context: principal.context,
      grantId: principal.grantId,
      loginMethod: principal.loginMethod,
      credentialRevision: principal.credentialRevision,
      grantRevision: principal.grantRevision,
    };
  }

  expected(request: AuthenticatedRequest, allowBootstrap = false) {
    const accountId = request.get('x-account-id'),
      context = request.get('x-account-context');
    if (allowBootstrap && accountId === undefined && context === undefined)
      return undefined;
    if (!accountId || !context || !uuid.test(accountId) || !uuid.test(context))
      throw denied();
    return { accountId, context };
  }

  refreshToken(
    request: AuthenticatedRequest,
    input: { refreshToken?: string },
  ) {
    if (request.get('authorization') !== undefined) throw denied();
    const native = this.native(request);
    if (!native && input.refreshToken !== undefined) throw denied();
    const value = native
      ? input.refreshToken
      : this.cookies.readAuthCookie(request.cookies, 'refresh');
    if (!value) throw denied();
    return value;
  }

  private flowCookie(id: string) {
    return `${this.config.get<string>('NODE_ENV') === 'production' ? '__Secure-' : ''}tnm_auth_flow_${id.replaceAll('-', '')}`;
  }
}
