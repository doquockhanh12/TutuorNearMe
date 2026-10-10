import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import { describe, expect, it, vi } from 'vitest';

import { AuthCookieService } from './auth-cookie.service.js';
import type { CsrfService } from './csrf.service.js';

function setup(env = 'development') {
  const config = {
    get: (key: string) => key === 'NODE_ENV' ? env : undefined,
  } as ConfigService;
  const issueMock = vi.fn().mockReturnValue({ nonce: 'some-nonce', token: 'signed-token' });
  const cookieMock = vi.fn();
  const clearCookieMock = vi.fn();
  const setHeaderMock = vi.fn();
  const csrf = {
    cookieName: env === 'production' ? '__Host-tnm_csrf' : 'tnm_csrf_dev',
    issue: issueMock,
    getCookieOptions: () => ({ httpOnly: true, secure: env === 'production', path: '/', sameSite: 'lax' }),
    getClearCookieOptions: () => ({ httpOnly: true, secure: env === 'production', path: '/', sameSite: 'lax' }),
  } as unknown as CsrfService;
  const response = {
    cookie: cookieMock,
    clearCookie: clearCookieMock,
    setHeader: setHeaderMock,
  } as unknown as Response;
  return { service: new AuthCookieService(config, csrf), response, issueMock, cookieMock, clearCookieMock, setHeaderMock };
}

const verified = {
  authUserId: '11111111-1111-4111-8111-111111111111',
  sessionId: '22222222-2222-4222-8222-222222222222',
  expiresAt: Math.floor(Date.now() / 1000) + 300,
};
const tokens = { accessToken: 'access-secret', refreshToken: 'refresh-secret', expiresIn: 300 };

describe('AuthCookieService', () => {
  it('reads only the configured cookie names', () => {
    const { service } = setup();
    expect(service.readAuthCookie({ tnm_refresh_dev: 'valid' }, 'refresh')).toBe('valid');
    expect(service.readAuthCookie({ tnm_refresh_dev: 123 }, 'refresh')).toBeUndefined();
    expect(service.readAuthCookie(undefined, 'access')).toBeUndefined();
  });

  it('sets access, refresh and CSRF cookies without returning tokens', () => {
    const { service, response, issueMock, cookieMock, setHeaderMock } = setup();
    const csrfToken = service.establishSession(response, tokens, verified);
    expect(csrfToken).toBe('signed-token');
    expect(issueMock).toHaveBeenCalledWith({ kind: 'authenticated', sessionId: verified.sessionId });
    expect(cookieMock).toHaveBeenCalledTimes(3);
    expect(cookieMock).toHaveBeenCalledWith('tnm_access_dev', 'access-secret', expect.objectContaining({ httpOnly: true }));
    expect(cookieMock).toHaveBeenCalledWith('tnm_refresh_dev', 'refresh-secret', expect.objectContaining({ path: '/api/auth' }));
    expect(setHeaderMock).toHaveBeenCalledWith('Cache-Control', 'no-store');
  });

  it('does not issue cookies when the access token expired', () => {
    const { service, response, cookieMock } = setup();
    expect(() => service.establishSession(response, tokens, { ...verified, expiresAt: 1 }))
      .toThrow(UnauthorizedException);
    expect(cookieMock).not.toHaveBeenCalled();
  });

  it('clears all three cookies with matching path settings', () => {
    const { service, response, clearCookieMock } = setup();
    service.clearSession(response);
    expect(clearCookieMock).toHaveBeenCalledTimes(3);
    expect(clearCookieMock).toHaveBeenCalledWith('tnm_refresh_dev', expect.objectContaining({ path: '/api/auth' }));
    expect(clearCookieMock).toHaveBeenCalledWith('tnm_access_dev', expect.objectContaining({ path: '/' }));
    expect(clearCookieMock).toHaveBeenCalledWith('tnm_csrf_dev', expect.objectContaining({ path: '/' }));
  });

  it('uses Secure host-prefixed cookies in production', () => {
    const { service, response, cookieMock } = setup('production');
    service.establishSession(response, tokens, verified);
    expect(cookieMock).toHaveBeenCalledWith('__Host-tnm_access', 'access-secret', expect.objectContaining({ secure: true }));
    expect(cookieMock).toHaveBeenCalledWith('__Secure-tnm_refresh', 'refresh-secret', expect.objectContaining({ secure: true, path: '/api/auth' }));
  });
});
