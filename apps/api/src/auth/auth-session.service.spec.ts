import { BadGatewayException, BadRequestException, ConflictException, UnauthorizedException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AuthSessionService } from './auth-session.service.js';

function setup() {
  const config = {
    getOrThrow: (key: string) => {
      if (key === 'SUPABASE_URL') return 'https://example.supabase.co';
      if (key === 'SUPABASE_PUBLISHABLE_KEY') return 'test-publishable-key';
      throw new Error(key);
    },
  } as ConfigService;
  return new AuthSessionService(config);
}

describe('AuthSessionService.revokeSession', () => {
  it('revokes a valid access token without rotating refresh', async () => {
    const service = setup();
    const signOut = vi.spyOn(service, 'signOut').mockResolvedValue();
    const refresh = vi.spyOn(service, 'refreshSession');
    await service.revokeSession('access', 'refresh');
    expect(signOut).toHaveBeenCalledWith('access');
    expect(refresh).not.toHaveBeenCalled();
  });

  it('refreshes and revokes when access token was rejected', async () => {
    const service = setup();
    const signOut = vi.spyOn(service, 'signOut')
      .mockRejectedValueOnce(new UnauthorizedException())
      .mockResolvedValueOnce();
    const refresh = vi.spyOn(service, 'refreshSession').mockResolvedValue({
      accessToken: 'new-access', refreshToken: 'new-refresh', expiresIn: 300,
    });
    await service.revokeSession('expired-access', 'refresh');
    expect(refresh).toHaveBeenCalledWith('refresh');
    expect(signOut).toHaveBeenNthCalledWith(2, 'new-access');
  });

  it('handles a missing or already invalid session', async () => {
    const service = setup();
    const refresh = vi.spyOn(service, 'refreshSession')
      .mockRejectedValue(new UnauthorizedException());
    await expect(service.revokeSession()).resolves.toBeUndefined();
    await expect(service.revokeSession(undefined, 'invalid-refresh')).resolves.toBeUndefined();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('does not hide a remote service outage', async () => {
    const service = setup();
    vi.spyOn(service, 'signOut').mockRejectedValue(new ServiceUnavailableException());
    await expect(service.revokeSession('access')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});

describe('AuthSessionService upstream revocation outcome', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('uses only supported local Supabase logout and confirms its 204 response', async () => {
    const service = setup();
    const upstream = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', upstream);
    expect(await service.revokeSessionWithOutcome('access')).toEqual({ status: 'confirmed' });
    expect(upstream).toHaveBeenCalledOnce();
    expect(String(upstream.mock.calls[0][0])).toBe('https://example.supabase.co/auth/v1/logout?scope=local');
    expect(upstream.mock.calls[0][1].headers.Authorization).toBe('Bearer access');
    expect(upstream.mock.calls[0][1].redirect).toBe('error');
  });

  it.each([200, 202])('does not infer revocation from an unexpected success response %s', async (status) => {
    const service = setup();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status })));
    await expect(service.revokeSessionWithOutcome('access')).rejects.toBeInstanceOf(BadGatewayException);
  });
  it('reports confirmation only after Supabase logout succeeds', async () => {
    const service = setup();
    vi.spyOn(service, 'signOut').mockResolvedValue();
    await expect(service.revokeSessionWithOutcome('access')).resolves.toEqual({ status: 'confirmed' });
  });

  it('does not report missing credentials as upstream success', async () => {
    const service = setup();
    await expect(service.revokeSessionWithOutcome()).resolves.toEqual({
      status: 'not_confirmed', reason: 'missing_credentials',
    });
  });

  it('does not infer upstream revocation from rejected credentials', async () => {
    const service = setup();
    vi.spyOn(service, 'signOut').mockRejectedValue(new UnauthorizedException());
    vi.spyOn(service, 'refreshSession').mockRejectedValue(new UnauthorizedException());
    await expect(service.revokeSessionWithOutcome('expired', 'invalid')).resolves.toEqual({
      status: 'not_confirmed', reason: 'credentials_rejected',
    });
    await expect(service.revokeSessionWithOutcome('expired')).resolves.toEqual({
      status: 'not_confirmed', reason: 'credentials_rejected',
    });
  });

  it('does not report success when logout of rotated tokens fails', async () => {
    const service = setup();
    vi.spyOn(service, 'signOut').mockRejectedValueOnce(new UnauthorizedException())
      .mockRejectedValueOnce(new ServiceUnavailableException());
    vi.spyOn(service, 'refreshSession').mockResolvedValue({
      accessToken: 'rotated', refreshToken: 'rotated-refresh', expiresIn: 300,
    });
    await expect(service.revokeSessionWithOutcome('expired', 'refresh')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});

describe('AuthSessionService lifecycle transport boundary (provider responses isolated)', () => {
  afterEach(() => vi.unstubAllGlobals());
  it.each(['weak_password', 'same_password', 'validation_failed'])('maps new-password rejection %s to safe invalid input', async code => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ error_code: code, msg: 'private-password-canary' }, { status: 422 })));
    const error = await setup().updatePassword('access', 'new', 'old').catch(error => error);
    expect(error).toBeInstanceOf(BadRequestException);
    expect(error.getResponse()).toMatchObject({ code: 'INVALID_NEW_PASSWORD' });
    expect(JSON.stringify(error.getResponse())).not.toContain('canary');
  });
  it('keeps current-password and invalid-session failures unauthenticated', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ error_code: 'current_password_mismatch' }, { status: 400 })));
    await expect(setup().updatePassword('access', 'new', 'wrong')).rejects.toBeInstanceOf(UnauthorizedException);
  });
  it('preserves retryable refresh conflicts instead of reporting a provider outage', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ error_code: 'conflict', msg: 'private-canary' }, { status: 409 })));
    await expect(setup().refreshSession('refresh')).rejects.toBeInstanceOf(ConflictException);
  });
  it('uses fixed recovery destination and conceals provider account cooldowns', async () => {
    const upstream = vi.fn().mockResolvedValue(new Response(null, { status: 429 }));
    vi.stubGlobal('fetch', upstream);
    await expect(setup().sendRecovery('owner@example.test', 'https://app.example/reset')).resolves.toBeUndefined();
    expect(String(upstream.mock.calls[0][0])).toBe('https://example.supabase.co/auth/v1/recover?redirect_to=https%3A%2F%2Fapp.example%2Freset');
    expect(upstream.mock.calls[0][1].redirect).toBe('error');
  });
  it('distinguishes recovery connectivity and delivery failures without exposing upstream details', async () => {
    const upstream = vi.fn().mockRejectedValueOnce(new Error('private-canary'))
      .mockResolvedValueOnce(Response.json({ message: 'private-canary' }, { status: 500 }));
    vi.stubGlobal('fetch', upstream);
    await expect(setup().sendRecovery('owner@example.test', 'https://app.example/reset')).rejects.toMatchObject({
      response: { code: 'AUTH_RECOVERY_AUTH_UNAVAILABLE' } });
    await expect(setup().sendRecovery('owner@example.test', 'https://app.example/reset')).rejects.toMatchObject({
      response: { code: 'AUTH_RECOVERY_DELIVERY_UNAVAILABLE' } });
  });
  it('gives only recovery email a 30-second timeout and never retries an ambiguous send', async () => {
    const budgets: number[] = [];
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms => { budgets.push(ms); return new AbortController().signal; });
    const upstream = vi.fn().mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(Response.json({ access_token: 'access', refresh_token: 'refresh', expires_in: 300 }))
      .mockRejectedValueOnce(new DOMException('private-canary', 'TimeoutError'));
    vi.stubGlobal('fetch', upstream);
    try {
      await setup().sendRecovery('owner@example.test', 'https://app.example/reset');
      await setup().signInWithPassword('owner@example.test', 'password');
      await expect(setup().sendRecovery('owner@example.test', 'https://app.example/reset')).rejects.toMatchObject({
        response: { code: 'AUTH_RECOVERY_OUTCOME_UNKNOWN' } });
      expect(budgets).toEqual([30_000, 8000, 30_000]);
      expect(upstream).toHaveBeenCalledTimes(3);
    } finally { timeout.mockRestore(); }
  });
  it.each(['invalid_credentials', 'email_not_confirmed', 'user_not_found'])('does not expose login provider code %s', async code => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ error_code: code }, { status: 400 })));
    await expect(setup().signInWithPassword('owner@example.test', 'password')).rejects.toMatchObject({
      response: { code: 'AUTH_INVALID_CREDENTIALS', message: 'Authentication failed' } });
  });
  it('updates only password fields over PUT and validates the confirmed provider identity', async () => {
    const upstream = vi.fn().mockResolvedValue(Response.json({ id: '11111111-1111-4111-8111-111111111111',
      aud: 'authenticated', is_anonymous: false, email: 'owner@example.test', email_confirmed_at: '2026-10-01T00:00:00Z' }));
    vi.stubGlobal('fetch', upstream);
    await setup().updatePassword('access', 'new', 'old');
    expect(upstream.mock.calls[0][1]).toMatchObject({ method: 'PUT', redirect: 'error',
      body: JSON.stringify({ password: 'new', current_password: 'old' }) });
    upstream.mockResolvedValueOnce(Response.json({ id: 'client-impostor', role: 'admin' }));
    await expect(setup().getUser('access')).rejects.toBeInstanceOf(BadGatewayException);
  });
  it('rejects malformed successful OTP responses and upstream redirects/outages instead of creating cookies', async () => {
    const upstream = vi.fn().mockResolvedValue(Response.json({ access_token: 'untrusted', expires_in: 300 }));
    vi.stubGlobal('fetch', upstream);
    await expect(setup().verifyEmailToken('hash', 'recovery')).rejects.toBeInstanceOf(BadGatewayException);
    upstream.mockRejectedValueOnce(new Error('private upstream details'));
    await expect(setup().verifyEmailToken('hash', 'email')).rejects.toMatchObject({ response: { message: 'Authentication service unavailable' } });
  });
});
