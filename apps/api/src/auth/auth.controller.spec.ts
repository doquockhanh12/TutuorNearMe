import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import {
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { AuthController } from './auth.controller.js';
import { AuthLifecycleController } from './auth-lifecycle.controller.js';
import { AuthTransportService } from './auth-transport.service.js';
import type { AccountSessionService } from './account-session.service.js';
import type { AuthFlowService } from './auth-flow.service.js';
import type { AuthCookieService } from './auth-cookie.service.js';
import type {
  AuthenticatedRequest,
  AuthPrincipal,
} from './supabase-auth.guard.js';

const id = '00000000-0000-4000-8000-000000000001',
  other = '00000000-0000-4000-8000-000000000002';
const principal: AuthPrincipal = {
  userId: id,
  authUserId: other,
  sessionId: id,
  role: 'learner',
  expiresAt: 4102444800,
  context: id,
  grantId: id,
  loginMethod: 'email_password',
  credentialRevision: '1',
  grantRevision: '1',
};
const result = {
  state: 'authenticated' as const,
  user: { id, role: 'learner' },
  context: { accountId: id, context: id },
  tokens: {
    accessToken: 'application-access',
    refreshToken: `${id}.${'a'.repeat(43)}`,
    expiresIn: 300,
  },
};
const staffResult = { ...result, user: { id, role: 'admin' } };
function setup() {
  const sessions = {
    login: vi.fn().mockImplementation(async (_input, staffOnly) => staffOnly ? staffResult : result),
    authenticate: vi.fn().mockResolvedValue({ accountId: id }),
    refresh: vi.fn().mockResolvedValue(result),
    revoke: vi.fn().mockResolvedValue(undefined),
    revokeIssued: vi.fn().mockResolvedValue(undefined),
    changePassword: vi.fn().mockResolvedValue(undefined),
    switchAccount: vi.fn().mockResolvedValue(result),
  };
  const cookies = {
    bootstrapCsrf: vi.fn().mockReturnValue('csrf'),
    readAuthCookie: vi.fn().mockReturnValue('refresh-cookie'),
    establishSession: vi.fn().mockReturnValue('csrf'),
    clearSession: vi.fn(),
  };
  const flows = {
    webPasswordLogin: vi.fn().mockResolvedValue(undefined),
    resetPassword: vi
      .fn()
      .mockResolvedValue({ body: { state: 'password_changed' } }),
    forgotPassword: vi
      .fn()
      .mockResolvedValue({ body: { state: 'verification_required' } }),
    primaryVerify: vi.fn().mockResolvedValue({ body: {} }),
    providerStart: vi.fn().mockResolvedValue({ body: { flowId: id } }),
    getFlow: vi.fn().mockResolvedValue({ body: {} }),
  };
  const response = {
    setHeader: vi.fn(),
    cookie: vi.fn(),
  } as unknown as Response;
  const transport = new AuthTransportService(
    new ConfigService({ NODE_ENV: 'test' }),
    cookies as unknown as AuthCookieService,
  );
  const controller = new AuthController(
    sessions as unknown as AccountSessionService,
    flows as unknown as AuthFlowService,
    cookies as unknown as AuthCookieService,
    transport,
  );
  const lifecycle = new AuthLifecycleController(
    flows as unknown as AuthFlowService,
    sessions as unknown as AccountSessionService,
    cookies as unknown as AuthCookieService,
    transport,
  );
  const request = (
    headers: Record<string, string> = {},
    authenticated = false,
  ) =>
    ({
      method: 'POST',
      cookies: {},
      get: (name: string) => headers[name.toLowerCase()],
      ...(authenticated ? { auth: principal } : {}),
    }) as unknown as AuthenticatedRequest;
  return { controller, lifecycle, sessions, cookies, flows, response, request };
}
describe('AuthController canonical Account V5 transport', () => {
  it('does not issue cookies for a session rejected by live account/grant validation', async () => {
    const h = setup();
    h.sessions.authenticate.mockRejectedValue(new UnauthorizedException());
    await expect(
      h.controller.login(
        { email: 'a@example.test', password: 'legacy', role: 'admin' },
        h.request(),
        h.response,
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(h.cookies.establishSession).not.toHaveBeenCalled();
    expect(h.sessions.revokeIssued).toHaveBeenCalledWith(staffResult);
  });
  it('revokes a newly created application session if cookie establishment fails', async () => {
    const h = setup();
    h.cookies.establishSession.mockImplementation(() => {
      throw new ServiceUnavailableException();
    });
    await expect(
      h.controller.login(
        { email: 'a@example.test', password: 'legacy', role: 'admin' },
        h.request(),
        h.response,
      ),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(h.sessions.revokeIssued).toHaveBeenCalledWith(staffResult);
    expect(h.cookies.clearSession).toHaveBeenCalledOnce();
  });
  it('does not hide incomplete security cleanup behind the original login error', async () => {
    const h = setup();
    h.sessions.authenticate.mockRejectedValue(new UnauthorizedException());
    h.sessions.revokeIssued.mockRejectedValue(new Error('private diagnostic'));
    await expect(
      h.controller.login(
        { email: 'a@example.test', password: 'legacy', role: 'admin' },
        h.request(),
        h.response,
      ),
    ).rejects.toMatchObject({
      response: { code: 'AUTH_LOGIN_CLEANUP_UNCONFIRMED' },
    });
  });
  it('logs in staff from the browser without returning any raw credentials', async () => {
    const h = setup();
    const response = await h.controller.login(
      { email: 'a@example.test', password: 'legacy', role: 'admin' },
      h.request(),
      h.response,
    );
    expect(response).toEqual({
      state: 'authenticated',
      user: staffResult.user,
      context: result.context,
      csrfToken: 'csrf',
    });
    expect(h.sessions.login).toHaveBeenCalledWith({
      email: 'a@example.test',
      password: 'legacy',
      role: 'admin',
    }, true);
    expect(JSON.stringify(response)).not.toContain('application-access');
  });
  it('returns application tokens to an explicit native transport without cookie establishment', async () => {
    const h = setup();
    expect(
      await h.controller.login(
        { phone: '+12025550177', password: 'legacy' },
        h.request({ 'x-tnm-client': 'native' }),
        h.response,
      ),
    ).toEqual(result);
    expect(h.cookies.establishSession).not.toHaveBeenCalled();
  });
  it('opens a browser role-selection flow before creating any single-role session', async () => {
    const h = setup();
    const body = {
      state: 'account_selection_required',
      flowId: id,
      accounts: [{ id, role: 'learner', selectable: true }],
    };
    h.flows.webPasswordLogin.mockResolvedValue({ body, flow: { id, nonce: 'a'.repeat(43) } });
    expect(
      await h.controller.login(
        { username: 'learner_alias', password: 'legacy', role: 'learner' },
        h.request(),
        h.response,
      ),
    ).toEqual(body);
    expect(h.response.cookie).toHaveBeenCalledWith(
      `tnm_auth_flow_${id.replaceAll('-', '')}`,
      'a'.repeat(43),
      expect.objectContaining({ httpOnly: true, path: '/api/auth' }),
    );
    expect(h.sessions.login).not.toHaveBeenCalled();
    expect(h.cookies.establishSession).not.toHaveBeenCalled();
  });
  it('rejects mixed bearer/login credentials before any authentication mutation', async () => {
    const h = setup();
    await expect(
      h.controller.login(
        { email: 'a@example.test', password: 'legacy' },
        h.request({ authorization: 'Bearer raw-provider' }),
        h.response,
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(h.sessions.login).not.toHaveBeenCalled();
  });
  it('does not issue cookies when the authoritative account is inactive', async () => {
    const h = setup();
    h.flows.webPasswordLogin.mockRejectedValue(new UnauthorizedException());
    await expect(
      h.controller.login(
        { email: 'a@example.test', password: 'legacy' },
        h.request(),
        h.response,
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(h.cookies.establishSession).not.toHaveBeenCalled();
  });
  it('pins refresh to the exact known account context and operation', async () => {
    const h = setup();
    await h.controller.refresh(
      { operationId: id },
      h.request({ 'x-account-id': id, 'x-account-context': other }),
      h.response,
    );
    expect(h.sessions.refresh).toHaveBeenCalledWith('refresh-cookie', id, {
      accountId: id,
      context: other,
    });
  });
  it('supports a context-free fresh bootstrap without ever selecting a different account', async () => {
    const h = setup();
    await h.controller.refresh({ operationId: id }, h.request(), h.response);
    expect(h.sessions.refresh).toHaveBeenCalledWith(
      'refresh-cookie',
      id,
      undefined,
    );
  });
  it('rejects partial context and missing refresh credentials without issuing cookies', async () => {
    const h = setup();
    await expect(
      h.controller.refresh(
        { operationId: id },
        h.request({ 'x-account-id': id }),
        h.response,
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    h.cookies.readAuthCookie.mockReturnValue(undefined as never);
    await expect(
      h.controller.refresh({ operationId: id }, h.request(), h.response),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(h.sessions.refresh).not.toHaveBeenCalled();
    expect(h.cookies.establishSession).not.toHaveBeenCalled();
  });
  it('preserves cookies on a verification outage without authorizing or rotating response cookies', async () => {
    const h = setup();
    h.sessions.refresh.mockRejectedValue(new ServiceUnavailableException());
    await expect(
      h.controller.refresh({ operationId: id }, h.request(), h.response),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(h.cookies.clearSession).not.toHaveBeenCalled();
    expect(h.cookies.establishSession).not.toHaveBeenCalled();
  });
  it('does not restore a revoked session during refresh', async () => {
    const h = setup();
    h.sessions.refresh.mockRejectedValue(new UnauthorizedException());
    await expect(
      h.controller.refresh({ operationId: id }, h.request(), h.response),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(h.cookies.establishSession).not.toHaveBeenCalled();
  });
  it('logs out only the verified account context and clears its cookie after commit', async () => {
    const h = setup();
    await h.controller.logout(h.request({}, true), h.response);
    expect(h.sessions.revoke).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: id,
        authUserId: other,
        sessionId: id,
      }),
    );
    expect(h.cookies.clearSession).toHaveBeenCalledOnce();
  });
  it('does not report logout success if database revocation cannot be confirmed', async () => {
    const h = setup();
    h.sessions.revoke.mockRejectedValue(new ServiceUnavailableException());
    await expect(
      h.controller.logout(h.request({}, true), h.response),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
  it('logout-all uses the account operation receipt and does not invoke unbounded provider logout', async () => {
    const h = setup();
    expect(
      await h.controller.logoutAll(
        { operationId: other },
        h.request({}, true),
        h.response,
      ),
    ).toEqual({ state: 'signed_out', operationId: other });
    expect(h.sessions.revoke).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: id }),
      true,
      other,
    );
  });
  it('returns only minimal current Account ID/role/context, not the Auth UID', () => {
    const h = setup();
    expect(h.controller.getMe(h.request({}, true), h.response)).toEqual({
      user: { id, role: 'learner' },
      context: { accountId: id, context: id },
    });
  });
  it('issues anonymous and session-bound CSRF tokens separately', () => {
    const h = setup();
    h.controller.getAnonymousCsrf(h.response, h.request());
    h.controller.getSessionCsrf(h.request({}, true), h.response);
    expect(h.cookies.bootstrapCsrf).toHaveBeenNthCalledWith(
      1,
      h.response,
      { kind: 'anonymous' },
      {},
    );
    expect(h.cookies.bootstrapCsrf).toHaveBeenNthCalledWith(
      2,
      h.response,
      { kind: 'authenticated', sessionId: id },
      {},
    );
  });
  it('forwards the verified source, shared UID password and operation ID when switching roles', async () => {
    const h = setup();
    await h.controller.switchAccount(
      { accountId: other, password: 'uid-password', operationId: id },
      h.request({}, true),
      h.response,
    );
    expect(h.sessions.switchAccount).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: id }),
      other,
      'uid-password',
      id,
    );
  });
  it('returns the reset receipt without issuing or clearing browser session cookies', async () => {
    const h = setup();
    expect(
      await h.lifecycle.reset(
        {
          flowId: id,
          tokenHash: 'a'.repeat(64),
          newPassword: 'new-password-strong',
          operationId: other,
        },
        h.request({}, true),
        h.response,
      ),
    ).toEqual({ state: 'password_changed' });
    expect(h.cookies.clearSession).not.toHaveBeenCalled();
  });
  it('forwards the active role for the UID password change and clears browser cookies after commit', async () => {
    const h = setup();
    await h.lifecycle.change(
      {
        currentPassword: 'old',
        newPassword: 'new-password-strong',
        operationId: other,
      },
      h.request({}, true),
      h.response,
    );
    expect(h.sessions.changePassword).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: id }),
      'old',
      'new-password-strong',
      other,
    );
    expect(h.cookies.clearSession).toHaveBeenCalledOnce();
  });
});
