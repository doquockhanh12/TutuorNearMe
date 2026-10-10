import { UnauthorizedException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';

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
