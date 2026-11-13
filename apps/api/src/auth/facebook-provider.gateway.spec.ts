import { createHmac } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IdentityProviderGateway } from './identity-provider.gateway.js';
import type { SupabaseJwtVerifier } from './supabase-jwt.verifier.js';
import type { SessionValidityService } from './session-validity.service.js';
import type { SessionRevocationService } from './session-revocation.service.js';
import type { AuthSessionService } from './auth-session.service.js';

const uid = '00000000-0000-4000-8000-000000000001',
  sid = '00000000-0000-4000-8000-000000000002',
  identityId = '00000000-0000-4000-8000-000000000003';
function setup() {
  const appId = '12345678',
    appSecret = 'f'.repeat(32),
    providerToken = 'synthetic-facebook-token';
  const payload = {
    access_token: 'synthetic-supabase-token',
    provider_token: providerToken,
    user: {
      id: uid,
      identities: [
        { provider: 'facebook', id: '87654321', identity_id: identityId, user_id: uid },
      ],
    },
  };
  const debug = {
    data: {
      is_valid: true,
      type: 'USER',
      app_id: appId,
      user_id: '87654321',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      data_access_expires_at: 0,
    },
  };
  const me = { id: '87654321' };
  const fetcher = vi.fn(async (input: URL | string) => {
    const url = new URL(input);
    return new Response(
      JSON.stringify(
        url.pathname.endsWith('/settings')
          ? { external: { facebook: true } }
          : url.pathname.endsWith('/token')
            ? payload
            : url.pathname === '/debug_token'
              ? debug
              : me,
      ),
    );
  });
  vi.stubGlobal('fetch', fetcher);
  const jwt = {
    verifyAccessToken: vi
      .fn()
      .mockResolvedValue({ authUserId: uid, sessionId: sid }),
  };
  const validity = {
    assertRegisteredSession: vi.fn().mockResolvedValue(undefined),
  };
  const revocations = { revokeSession: vi.fn().mockResolvedValue(undefined) };
  const sessions = {
    revokeSessionWithOutcome: vi
      .fn()
      .mockResolvedValue({ status: 'confirmed' }),
  };
  const service = new IdentityProviderGateway(
    new ConfigService({
      SUPABASE_URL: 'https://fixture.supabase.co',
      SUPABASE_PUBLISHABLE_KEY: 'synthetic-public-key',
      FRONTEND_URL: 'http://127.0.0.1:5173',
      FACEBOOK_APP_ID: appId,
      FACEBOOK_APP_SECRET: appSecret,
    }),
    jwt as unknown as SupabaseJwtVerifier,
    validity as unknown as SessionValidityService,
    revocations as unknown as SessionRevocationService,
    sessions as unknown as AuthSessionService,
  );
  return {
    service,
    fetcher,
    payload,
    debug,
    me,
    appId,
    appSecret,
    providerToken,
    sessions,
  };
}
describe('Facebook proof gateway (provider doubles, no live consent)', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('starts only a fixed Facebook PKCE flow without exposing app secrets', async () => {
    const h = setup(),
      flow = await h.service.startFacebook(uid),
      url = new URL(flow.authorizationUrl);
    expect(url.searchParams.get('provider')).toBe('facebook');
    expect(url.searchParams.get('scopes')).toBe('email public_profile');
    expect(flow.authorizationUrl).not.toContain(h.appSecret);
    expect(flow.authorizationUrl).not.toContain(flow.codeVerifier);
  });
  it('checks the token app, expiry, /me subject and immutable Supabase identity', async () => {
    const h = setup(),
      proof = await h.service.verifyFacebookCode(
        'synthetic-code',
        'a'.repeat(43),
        uid,
      );
    expect(proof).toEqual({
      authUserId: uid,
      method: 'facebook',
      providerIdentityId: identityId,
      providerSubject: '87654321',
    });
    expect(h.sessions.revokeSessionWithOutcome).toHaveBeenCalled();
    const meUrl = new URL(h.fetcher.mock.calls[3][0]);
    expect(meUrl.searchParams.get('appsecret_proof')).toBe(
      createHmac('sha256', h.appSecret).update(h.providerToken).digest('hex'),
    );
    expect(JSON.stringify(proof)).not.toContain(h.providerToken);
  });
  it.each([
    'wrong-app',
    'expired',
    'invalid',
    'page-token',
    'wrong-subject',
    'wrong-provider',
    'expired-data-access',
  ])('rejects %s and cleans the identity-only session', async (scenario) => {
    const h = setup();
    if (scenario === 'wrong-app') h.debug.data.app_id = '99999999';
    if (scenario === 'expired') h.debug.data.expires_at = 1;
    if (scenario === 'invalid') h.debug.data.is_valid = false;
    if (scenario === 'page-token') h.debug.data.type = 'PAGE';
    if (scenario === 'wrong-subject') h.me.id = '99999999';
    if (scenario === 'wrong-provider')
      h.payload.user.identities[0].provider = 'google';
    if (scenario === 'expired-data-access')
      h.debug.data.data_access_expires_at = 1;
    await expect(
      h.service.verifyFacebookCode('synthetic-code', 'a'.repeat(43)),
    ).rejects.toMatchObject({ status: 401 });
    expect(h.sessions.revokeSessionWithOutcome).toHaveBeenCalled();
  });
});
