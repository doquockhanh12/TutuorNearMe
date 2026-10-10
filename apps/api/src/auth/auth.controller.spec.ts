import { ForbiddenException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import type { Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthController } from './auth.controller.js';
import type { AuthCookieService } from './auth-cookie.service.js';
import type { AuthSessionService } from './auth-session.service.js';
import type { AuthenticatedRequest } from './supabase-auth.guard.js';
import type { SupabaseJwtVerifier } from './supabase-jwt.verifier.js';
import type { UsersService } from '../users/users.service.js';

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
  };
  const verifier = { verifyAccessToken: vi.fn().mockResolvedValue(verified) };
  const users = { findByAuthUserId: vi.fn().mockResolvedValue({ id: 'user-id', role: 'learner', status: 'active' }) };
  const cookies = {
    issueCsrf: vi.fn().mockReturnValue('csrf-token'),
    readAuthCookie: vi.fn().mockImplementation((_cookies, type: string) => type === 'refresh' ? 'refresh-cookie' : 'access-cookie'),
    establishSession: vi.fn().mockReturnValue('csrf-token'),
    clearSession: vi.fn(),
  };
  const setHeaderMock = vi.fn();
  const response = { setHeader: setHeaderMock } as unknown as Response;
  const controller = new AuthController(
    sessions as unknown as AuthSessionService,
    verifier as unknown as SupabaseJwtVerifier,
    users as unknown as UsersService,
    cookies as unknown as AuthCookieService,
  );
  const request = (auth?: AuthenticatedRequest['auth']): AuthenticatedRequest =>
    ({ cookies: {}, auth }) as AuthenticatedRequest;
  return { controller, sessions, verifier, users, cookies, response, request, setHeaderMock };
}

describe('AuthController', () => {
  beforeEach(() => vi.clearAllMocks());

  it('logs in active users without returning raw credentials', async () => {
    const { controller, sessions, cookies, response } = setup();
    const result = await controller.login({ email: 'hello@example.com', password: 'password' }, response);
    expect(sessions.signInWithPassword).toHaveBeenCalledWith('hello@example.com', 'password');
    expect(cookies.establishSession).toHaveBeenCalledOnce();
    expect(result).toEqual({ user: { id: 'user-id', role: 'learner' }, csrfToken: 'csrf-token' });
    expect(JSON.stringify(result)).not.toContain('refresh');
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
    const { controller, sessions, response, cookies, request } = setup();
    await controller.logout(request(), response);
    expect(sessions.revokeSession).toHaveBeenCalledWith('access-cookie', 'refresh-cookie');
    expect(cookies.clearSession).toHaveBeenCalledWith(response);
  });

  it('clears cookies even when revocation fails', async () => {
    const { controller, sessions, response, cookies, request } = setup();
    sessions.revokeSession.mockRejectedValue(new ServiceUnavailableException());
    await expect(controller.logout(request(), response)).rejects.toBeInstanceOf(ServiceUnavailableException);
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
    expect(cookies.issueCsrf).toHaveBeenCalledWith(response, { kind: 'anonymous' });
    const user = { userId: 'u', authUserId: verified.authUserId,
      sessionId: verified.sessionId, role: 'learner' as const, expiresAt: verified.expiresAt };
    controller.getSessionCsrf(request(user), response);
    expect(cookies.issueCsrf).toHaveBeenCalledWith(response, {
      kind: 'authenticated', sessionId: verified.sessionId,
    });
  });
});
