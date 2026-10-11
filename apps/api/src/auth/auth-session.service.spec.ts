import { BadGatewayException, UnauthorizedException, ServiceUnavailableException } from '@nestjs/common';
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
