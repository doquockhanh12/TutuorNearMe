import { ForbiddenException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import type { Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthController } from './auth.controller.js';
import type { AuthCookieService } from './auth-cookie.service.js';
import type { AuthSessionService } from './auth-session.service.js';
import type { AuthenticatedRequest } from './supabase-auth.guard.js';
import type { SupabaseJwtVerifier } from './supabase-jwt.verifier.js';
import type { UsersService } from '../users/users.service.js';
import type { SessionValidityService } from './session-validity.service.js';
import type { SessionRevocationService } from './session-revocation.service.js';

const tokens = { accessToken: 'access', refreshToken: 'refresh', expiresIn: 300 };
const verified = {
  authUserId: '11111111-1111-4111-8111-111111111111',
  sessionId: '22222222-2222-4222-8222-222222222222',
  expiresAt: Math.floor(Date.now() / 1000) + 300,
};

function setup() {
  const sessions = {
    signInWithPassword: vi.fn().mockResolvedValue(tokens),
    refreshSession: vi.fn().mockResolvedValue(tokens),
    revokeSession: vi.fn().mockResolvedValue(undefined),
    revokeSessionWithOutcome: vi.fn().mockResolvedValue({ status: 'confirmed' }),
  };
  const verifier = { verifyAccessToken: vi.fn().mockResolvedValue(verified) };
  const users = { findByAuthUserId: vi.fn().mockResolvedValue({ id: 'user-id', role: 'learner', status: 'active' }) };
  const cookies = {
    issueCsrf: vi.fn().mockReturnValue('csrf-token'),
    bootstrapCsrf: vi.fn().mockReturnValue('csrf-token'),
    readAuthCookie: vi.fn().mockImplementation((_cookies, type: string) => type === 'refresh' ? 'refresh-cookie' : 'access-cookie'),
    establishSession: vi.fn().mockReturnValue('csrf-token'),
    clearSession: vi.fn(),
  };
  const setHeaderMock = vi.fn();
  const validity = {
    registryEnforced: true, assertSession: vi.fn().mockResolvedValue(undefined),
    assertRegisteredSession: vi.fn().mockRejectedValue(new UnauthorizedException('Session has been revoked')),
  };
  const revocations = {
    revokeSession: vi.fn().mockResolvedValue({ sessionId: verified.sessionId, revokedAt: new Date(0) }),
    revokeAllSessions: vi.fn().mockResolvedValue({ operationId: '33333333-3333-4333-8333-333333333333', generation: 1n }),
  };
  const response = { setHeader: setHeaderMock } as unknown as Response;
  const controller = new AuthController(
    sessions as unknown as AuthSessionService,
    verifier as unknown as SupabaseJwtVerifier,
    users as unknown as UsersService,
    cookies as unknown as AuthCookieService,
    validity as unknown as SessionValidityService,
    revocations as unknown as SessionRevocationService,
  );
  const request = (auth?: AuthenticatedRequest['auth']): AuthenticatedRequest =>
    ({ cookies: {}, auth, get: () => undefined }) as unknown as AuthenticatedRequest;
  const principal = { userId: 'user-id', ...verified, role: 'learner' as const, authTransport: 'cookie' as const };
  return { controller, sessions, verifier, users, cookies, response, request, setHeaderMock, validity, revocations, principal };
}

describe('AuthController', () => {
  beforeEach(() => vi.clearAllMocks());

  it('does not issue cookies for a session rejected by registry validation', async () => {
    const { controller, validity, cookies, response, sessions } = setup();
    validity.assertSession.mockRejectedValue(new UnauthorizedException());
    await expect(controller.login({ email: 'hello@example.com', password: 'password' }, response)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(cookies.establishSession).not.toHaveBeenCalled();
    expect(sessions.revokeSessionWithOutcome).toHaveBeenCalledWith('access');
  });

  it('clears refresh cookies when rotated credentials resolve to a revoked session', async () => {
    const { controller, validity, cookies, response, request } = setup();
    validity.assertSession.mockRejectedValue(new UnauthorizedException());
    await expect(controller.refresh(request(), response)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(cookies.establishSession).not.toHaveBeenCalled();
    expect(cookies.clearSession).toHaveBeenCalledOnce();
  });

  it('rejects revocation committed while refresh is loading the account', async () => {
    const { controller, validity, users, cookies, response, request } = setup();
    users.findByAuthUserId.mockImplementation(async () => {
      validity.assertSession.mockRejectedValue(new UnauthorizedException('Session revoked during account lookup'));
      return { id: 'user-id', role: 'learner', status: 'active' };
    });
    await expect(controller.refresh(request(), response)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(cookies.establishSession).not.toHaveBeenCalled();
    expect(cookies.clearSession).toHaveBeenCalledOnce();
  });

  it('preserves cookies on a verification outage but never authorizes or rotates response cookies', async () => {
    const { controller, validity, cookies, response, request } = setup();
    validity.assertSession.mockRejectedValue(new ServiceUnavailableException());
    await expect(controller.refresh(request(), response)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(cookies.establishSession).not.toHaveBeenCalled();
    expect(cookies.clearSession).not.toHaveBeenCalled();
  });

  it('reports committed local revocation separately when upstream denies credentials', async () => {
    const { controller, sessions, response, request, principal, revocations } = setup();
    sessions.revokeSessionWithOutcome.mockResolvedValue({ status: 'not_confirmed', reason: 'credentials_rejected' });
    await expect(controller.logout(request(principal), response)).rejects.toMatchObject({
      response: { statusCode: 503, localRevocation: 'committed', upstreamRevocation: { status: 'not_confirmed' } },
    });
    expect(revocations.revokeSession).toHaveBeenCalledOnce();
    expect(sessions.refreshSession).not.toHaveBeenCalled();
  });

  it('reports upstream outage without rolling back the local revocation', async () => {
    const { controller, sessions, response, request, principal, revocations } = setup();
    sessions.revokeSessionWithOutcome.mockRejectedValue(new ServiceUnavailableException('private details'));
    await expect(controller.logout(request(principal), response)).rejects.toMatchObject({
      response: { localRevocation: 'committed', upstreamRevocation: { status: 'not_confirmed', reason: 'upstream_unavailable' } },
    });
    expect(revocations.revokeSession).toHaveBeenCalledOnce();
  });

  it('logout-all returns the stable receipt without unbounded upstream logout or refresh', async () => {
    const { controller, revocations, sessions, cookies, response, request, principal } = setup();
    const operationId = '33333333-3333-4333-8333-333333333333';
    const first = await controller.logoutAll({ operationId }, request(principal), response);
    expect(await controller.logoutAll({ operationId }, request(principal), response)).toEqual(first);
    expect(revocations.revokeAllSessions).toHaveBeenCalledWith(principal, operationId);
    expect(first).toEqual({
      localRevocation: 'committed', operationId, generation: '1',
      upstreamRevocation: { status: 'not_confirmed', reason: 'bounded_revocation_unsupported' },
    });
    expect(sessions.revokeSessionWithOutcome).not.toHaveBeenCalled();
    expect(sessions.refreshSession).not.toHaveBeenCalled();
    expect(cookies.clearSession).toHaveBeenCalledTimes(2);
  });

  it('does not expose logout-all before trusted admission deployment', async () => {
    const { controller, validity, revocations, response, request, principal } = setup();
    validity.registryEnforced = false;
    await expect(controller.logoutAll({ operationId: '33333333-3333-4333-8333-333333333333' }, request(principal), response))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(revocations.revokeAllSessions).not.toHaveBeenCalled();
  });

  it('AUTH02-LOGOUT-RETRY preserves fresh Web cookies when retrying an older revoke-all receipt', async () => {
    const { controller, validity, sessions, cookies, response, request, principal, setHeaderMock } = setup();
    validity.assertRegisteredSession.mockResolvedValue(undefined);
    const result = await controller.logoutAll({ operationId: '33333333-3333-4333-8333-333333333333' }, request(principal), response);
    expect(result.generation).toBe('1');
    expect(result.upstreamRevocation.status).toBe('not_confirmed');
    expect(cookies.clearSession).not.toHaveBeenCalled();
    expect(setHeaderMock).toHaveBeenCalledWith('Cache-Control', 'no-store');
    expect(sessions.revokeSessionWithOutcome).not.toHaveBeenCalled();
  });

  it('fails closed if the post-revocation registry verification is unavailable', async () => {
    const { controller, validity, revocations, response, request, principal, cookies } = setup();
    validity.assertRegisteredSession.mockRejectedValue(new ServiceUnavailableException());
    await expect(controller.logoutAll({ operationId: '33333333-3333-4333-8333-333333333333' }, request(principal), response))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(revocations.revokeAllSessions).toHaveBeenCalledOnce();
    expect(cookies.clearSession).toHaveBeenCalledOnce();
  });

  it('logs in active users without returning raw credentials', async () => {
    const { controller, sessions, cookies, response } = setup();
    const result = await controller.login({ email: 'hello@example.com', password: 'password' }, response);
    expect(sessions.signInWithPassword).toHaveBeenCalledWith('hello@example.com', 'password');
    expect(cookies.establishSession).toHaveBeenCalledOnce();
    expect(result).toEqual({ user: { id: 'user-id', role: 'learner' }, csrfToken: 'csrf-token' });
    expect(JSON.stringify(result)).not.toContain('refresh');
  });
  it.each(['learner', 'tutor', 'admin', 'super_admin'])('establishes only an admitted active %s session', async role => {
    const f = setup(); f.users.findByAuthUserId.mockResolvedValue({ id: 'user-id', role, status: 'active' });
    await expect(f.controller.login({ email: 'owner@example.test', password: 'password' }, f.response))
      .resolves.toMatchObject({ user: { role } });
    expect(f.validity.assertSession).toHaveBeenCalledTimes(2);
  });
  it('clears cookies and attempts local denial when provider cleanup after admission failure cannot be confirmed', async () => {
    const f = setup(); const primary = new ServiceUnavailableException({ code: 'AUTH_SESSION_VALIDATION_UNAVAILABLE' });
    f.validity.assertSession.mockRejectedValue(primary);
    f.sessions.revokeSessionWithOutcome.mockResolvedValue({ status: 'not_confirmed' });
    const error = await f.controller.login({ email: 'owner@example.test', password: 'password' }, f.response).catch(error => error);
    expect(error.getResponse()).toMatchObject({ code: 'AUTH_LOGIN_CLEANUP_UNCONFIRMED' });
    expect(error.cause.errors).toContain(primary);
    expect(f.revocations.revokeSession).toHaveBeenCalledOnce();
    expect(f.cookies.establishSession).not.toHaveBeenCalled();
    expect(f.cookies.clearSession).toHaveBeenCalled();
  });

  it('refuses login for suspended users without issuing cookies', async () => {
    const { controller, users, cookies, response } = setup();
    users.findByAuthUserId.mockResolvedValue({ id: 'user-id', role: 'learner', status: 'suspended' });
    await expect(controller.login({ email: 'hello@example.com', password: 'password' }, response))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(cookies.establishSession).not.toHaveBeenCalled();
  });

  it('refreshes and rotates cookies', async () => {
    const { controller, sessions, response, request, cookies } = setup();
    const result = await controller.refresh(request(), response);
    expect(sessions.refreshSession).toHaveBeenCalledWith('refresh-cookie');
    expect(cookies.establishSession).toHaveBeenCalledOnce();
    expect(result.csrfToken).toBe('csrf-token');
  });

  it('rejects refresh when refresh cookie is missing', async () => {
    const { controller, response, cookies, request } = setup();
    cookies.readAuthCookie.mockReturnValue(undefined);
    await expect(controller.refresh(request(), response))
      .rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('logs out and clears cookies', async () => {
    const { controller, sessions, response, cookies, request, principal, revocations } = setup();
    await controller.logout(request(principal), response);
    expect(revocations.revokeSession).toHaveBeenCalledWith(principal);
    expect(sessions.revokeSessionWithOutcome).toHaveBeenCalledWith('access-cookie');
    expect(sessions.refreshSession).not.toHaveBeenCalled();
    expect(revocations.revokeSession.mock.invocationCallOrder[0]).toBeLessThan(sessions.revokeSessionWithOutcome.mock.invocationCallOrder[0]);
    expect(cookies.clearSession).toHaveBeenCalledWith(response);
  });

  it('clears cookies even when revocation fails', async () => {
    const { controller, sessions, response, cookies, request, revocations, principal } = setup();
    revocations.revokeSession.mockRejectedValue(new ServiceUnavailableException());
    await expect(controller.logout(request(principal), response)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(sessions.revokeSessionWithOutcome).not.toHaveBeenCalled();
    expect(cookies.clearSession).toHaveBeenCalledWith(response);
  });

  it('returns minimal current-user data when authenticated', () => {
    const { controller, response, request, setHeaderMock } = setup();
    const user = {
      userId: 'user-id', authUserId: verified.authUserId,
      sessionId: verified.sessionId, role: 'learner' as const,
      expiresAt: verified.expiresAt,
    };
    expect(controller.getMe(request(user), response))
      .toEqual({ user: { id: 'user-id', role: 'learner' } });
    expect(setHeaderMock).toHaveBeenCalledWith('Cache-Control', 'no-store');
  });

  it('issues anonymous and session-bound CSRF tokens separately', () => {
    const { controller, cookies, response, request } = setup();
    controller.getAnonymousCsrf(response);
    expect(cookies.bootstrapCsrf).toHaveBeenCalledWith(response, { kind: 'anonymous' }, undefined);
    const user = { userId: 'u', authUserId: verified.authUserId,
      sessionId: verified.sessionId, role: 'learner' as const, expiresAt: verified.expiresAt };
    controller.getSessionCsrf(request(user), response);
    expect(cookies.bootstrapCsrf).toHaveBeenCalledWith(response, {
      kind: 'authenticated', sessionId: verified.sessionId,
    }, {});
  });
});
