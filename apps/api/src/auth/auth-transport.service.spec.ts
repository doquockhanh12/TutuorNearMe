import { ConfigService } from '@nestjs/config';
import { UnauthorizedException } from '@nestjs/common';
import type { Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { AuthTransportService } from './auth-transport.service.js';
import type { AuthCookieService } from './auth-cookie.service.js';
import type {
  AuthenticatedRequest,
  AuthPrincipal,
} from './supabase-auth.guard.js';

const id = '00000000-0000-4000-8000-000000000001';
const proof = 'a'.repeat(43);
const principal: AuthPrincipal = {
  userId: id,
  authUserId: id,
  sessionId: id,
  role: 'learner',
  expiresAt: 4102444800,
  context: id,
  grantId: id,
  loginMethod: 'email_password',
  credentialRevision: '1',
  grantRevision: '1',
};
function request(headers: Record<string, string> = {}, extra: object = {}) {
  return {
    get: (key: string) => headers[key.toLowerCase()],
    ...extra,
  } as unknown as AuthenticatedRequest;
}
function setup(production = false) {
  const cookie = {
    establishSession: vi.fn().mockReturnValue('csrf'),
    readAuthCookie: vi.fn().mockReturnValue('cookie-refresh'),
    clearSession: vi.fn(),
  };
  const response = { cookie: vi.fn(), setHeader: vi.fn() };
  return {
    service: new AuthTransportService(
      new ConfigService({ NODE_ENV: production ? 'production' : 'test' }),
      cookie as unknown as AuthCookieService,
    ),
    cookie,
    response: response as unknown as Response,
    calls: response,
  };
}
const session = {
  state: 'authenticated' as const,
  user: { id, role: 'learner' },
  context: { accountId: id, context: id },
  tokens: {
    accessToken: 'application-access',
    refreshToken: `${id}.${proof}`,
    expiresIn: 900,
  },
};
describe('Auth V5 HTTP secret transport', () => {
  it.each([
    'cookie',
    'origin',
    'sec-fetch-site',
    'sec-fetch-mode',
    'sec-fetch-dest',
  ])('rejects native claims mixed with browser %s', (header) => {
    expect(() =>
      setup().service.native(
        request({ 'x-tnm-client': 'native', [header]: 'present' }),
      ),
    ).toThrow(UnauthorizedException);
  });
  it('returns tokens only to the explicit header-only native transport', () => {
    const native = setup(),
      web = setup();
    expect(
      native.service.session(
        session,
        request({ 'x-tnm-client': 'native' }),
        native.response,
      ),
    ).toEqual(session);
    expect(native.cookie.establishSession).not.toHaveBeenCalled();
    expect(web.service.session(session, request(), web.response)).toEqual({
      state: 'authenticated',
      user: session.user,
      context: session.context,
      csrfToken: 'csrf',
    });
    expect(web.cookie.establishSession).toHaveBeenCalledOnce();
  });
  it('keeps flow proof in a scoped secure HttpOnly cookie for browsers', async () => {
    const { service, response, calls } = setup(true);
    const result = await service.flow(
      { body: { flowId: id }, flow: { id, nonce: proof } },
      request(),
      response,
    );
    expect(result).toEqual({ flowId: id });
    expect(calls.cookie).toHaveBeenCalledWith(
      `__Secure-tnm_auth_flow_${id.replaceAll('-', '')}`,
      proof,
      {
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/api/auth',
        maxAge: 600_000,
      },
    );
    expect(calls.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
  });
  it('returns native flow proof without setting a cookie and reads it only via native transport', async () => {
    const { service, response, calls } = setup();
    expect(
      await service.flow(
        { body: { flowId: id }, flow: { id, nonce: proof } },
        request({ 'x-tnm-client': 'native' }),
        response,
      ),
    ).toEqual({ flowId: id, flowNonce: proof });
    expect(calls.cookie).not.toHaveBeenCalled();
    expect(
      service.client(
        request({ 'x-tnm-client': 'native', 'x-auth-flow-nonce': proof }),
        { flowId: id },
      ),
    ).toEqual({ native: true, proof });
    expect(() =>
      service.client(request(), { flowId: id, flowNonce: proof }),
    ).toThrow(UnauthorizedException);
  });
  it('a flow id alone is not accepted as proof, and flow cookies cannot cross flow ids', () => {
    const { service } = setup();
    const browser = request(
      {},
      { cookies: { [`tnm_auth_flow_${id.replaceAll('-', '')}`]: proof } },
    );
    expect(service.client(browser, { flowId: id }).proof).toBe(proof);
    expect(
      service.client(browser, {
        flowId: '00000000-0000-4000-8000-000000000002',
      }).proof,
    ).toBeUndefined();
  });
  it('never accepts body/header refresh credentials in a browser or bearer refresh', () => {
    const { service } = setup();
    expect(service.refreshToken(request(), {})).toBe('cookie-refresh');
    expect(
      service.refreshToken(request({ 'x-tnm-client': 'native' }), {
        refreshToken: 'native-refresh',
      }),
    ).toBe('native-refresh');
    expect(() =>
      service.refreshToken(request(), { refreshToken: 'body' }),
    ).toThrow(UnauthorizedException);
    expect(() =>
      service.refreshToken(request({ authorization: 'Bearer token' }), {}),
    ).toThrow(UnauthorizedException);
    expect(() =>
      service.refreshToken(request({ 'x-tnm-client': 'native' }), {}),
    ).toThrow(UnauthorizedException);
  });
  it('requires both pinned account headers and a complete verified principal', () => {
    const { service } = setup();
    expect(
      service.expected(
        request({ 'x-account-id': id, 'x-account-context': id }),
      ),
    ).toEqual({ accountId: id, context: id });
    expect(() => service.expected(request({ 'x-account-id': id }))).toThrow(
      UnauthorizedException,
    );
    expect(service.claims(request({}, { auth: principal }))).toMatchObject({
      accountId: id,
      grantId: id,
      credentialRevision: '1',
    });
    expect(() =>
      service.claims(
        request({}, { auth: { ...principal, context: undefined } }),
      ),
    ).toThrow(UnauthorizedException);
  });
  it('clears only browser cookies after unlinking the active method requires reauthentication', async () => {
    const { service, response, cookie } = setup();
    expect(
      await service.flow(
        { body: { state: 'reauthentication_required' } },
        request(),
        response,
      ),
    ).toEqual({ state: 'reauthentication_required' });
    expect(cookie.clearSession).toHaveBeenCalledWith(response);
    cookie.clearSession.mockClear();
    await service.flow(
      { body: { state: 'reauthentication_required' } },
      request({ 'x-tnm-client': 'native' }),
      response,
    );
    expect(cookie.clearSession).not.toHaveBeenCalled();
  });
});
