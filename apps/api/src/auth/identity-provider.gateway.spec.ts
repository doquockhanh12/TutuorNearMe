import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { IdentityProviderGateway } from './identity-provider.gateway.js';
import type { SupabaseJwtVerifier } from './supabase-jwt.verifier.js';
import type { AuthSessionService } from './auth-session.service.js';
import type { SessionValidityService } from './session-validity.service.js';
import type { SessionRevocationService } from './session-revocation.service.js';

const uid = '00000000-0000-4000-8000-000000000001';
const sid = '00000000-0000-4000-8000-000000000002';
const identityId = '00000000-0000-4000-8000-000000000003';
const verifier = 'a'.repeat(43),
  code = 'server-pkce-code';
function setup({ enabled = true } = {}) {
  const payload = {
    access_token: 'test-only-access-token',
    provider_token: 'test-only-google-token',
    user: {
      id: uid,
      identities: [
        { id: '12345678', identity_id: identityId, user_id: uid, provider: 'google' },
      ],
    },
  };
  const google = { sub: '12345678', email_verified: true };
  const upstream = vi.fn(async (input: URL | string, _init?: RequestInit) => {
    const url = String(input);
    return new Response(
      JSON.stringify(
        url.endsWith('/settings')
          ? { external: { google: enabled } }
          : url.includes('/token?')
            ? payload
            : google,
      ),
    );
  });
  vi.stubGlobal('fetch', upstream);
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
      SUPABASE_PUBLISHABLE_KEY: 'public-fixture',
      FRONTEND_URL: 'http://127.0.0.1:5173',
    }),
    jwt as unknown as SupabaseJwtVerifier,
    validity as unknown as SessionValidityService,
    revocations as unknown as SessionRevocationService,
    sessions as unknown as AuthSessionService,
  );
  return {
    service,
    upstream,
    jwt,
    validity,
    revocations,
    sessions,
    payload,
    google,
  };
}
describe('Google identity gateway (provider doubles; not live OAuth)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  it('uses a unique server PKCE verifier, pinned provider and fixed callback', async () => {
    const h = setup();
    const a = await h.service.startGoogle(uid),
      b = await h.service.startGoogle(uid);
    expect(a.codeVerifier).not.toBe(b.codeVerifier);
    const url = new URL(a.authorizationUrl);
    expect(url.origin).toBe('https://fixture.supabase.co');
    expect(url.pathname).toBe('/auth/v1/authorize');
    expect(url.searchParams.get('provider')).toBe('google');
    expect(url.searchParams.get('code_challenge')).toBe(
      createHash('sha256').update(a.codeVerifier).digest('base64url'),
    );
    expect(a.redirectTo).toBe(
      `http://127.0.0.1:5173/auth/callback?flow=${uid}`,
    );
    expect(a.authorizationUrl).not.toContain(a.codeVerifier);
  });
  it('keeps an unconfigured Google provider closed in both browser and native channels', async () => {
    const h = setup({ enabled: false });
    await expect(h.service.startGoogle(uid)).rejects.toMatchObject({
      response: { code: 'AUTH_PROVIDER_NOT_CONFIGURED' },
    });
    await expect(h.service.startGoogle(uid, 'native')).rejects.toMatchObject({
      status: 503,
    });
  });
  it('uses the configured app callback for native OAuth without exposing server PKCE', async () => {
    const h = setup(); const started = await h.service.startGoogle(uid, 'native');
    expect(started.redirectTo).toBe(`tutornearme://auth/callback?flow=${uid}`);
    expect(new URL(started.authorizationUrl).searchParams.get('redirect_to')).toBe(started.redirectTo);
    expect(started.authorizationUrl).not.toContain(started.codeVerifier);
  });
  it('links through the authenticated identities endpoint with PKCE instead of starting another signin', async () => {
    const h = setup();
    h.upstream.mockResolvedValueOnce(Response.json({ external: { google: true } })).mockResolvedValueOnce(Response.json({
      url: 'https://accounts.google.com/o/oauth2/v2/auth?redirect_uri=' + encodeURIComponent('https://fixture.supabase.co/auth/v1/callback') + '&state=provider-state' }));
    const started = await h.service.startGoogle(uid, 'native', 'temporary-identity-fixture');
    expect(h.jwt.verifyAccessToken).toHaveBeenCalledWith('temporary-identity-fixture');
    expect(h.validity.assertRegisteredSession).toHaveBeenCalled();
    const [input, init] = h.upstream.mock.calls[1]; const url = new URL(String(input));
    expect(url.pathname).toBe('/auth/v1/user/identities/authorize');
    expect(url.searchParams.get('skip_http_redirect')).toBe('true');
    expect(url.searchParams.get('code_challenge_method')).toBe('s256');
    expect(url.searchParams.get('redirect_to')).toBe(`tutornearme://auth/callback?flow=${uid}`);
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer temporary-identity-fixture', apikey: 'public-fixture' });
    expect(started.authorizationUrl).toContain('https://accounts.google.com/');
    expect(started.authorizationUrl).not.toContain('temporary-identity-fixture');
  });
  it.each(['https://attacker.example/authorize', 'https://accounts.google.com/authorize?redirect_uri=https://attacker.example/callback',
    'https://accounts.google.com/authorize?redirect_uri=https://fixture.supabase.co/auth/v1/callback&redirect_uri=https://attacker.test'])('rejects a linking redirect outside the exact provider callback: %s', async target => {
    const h = setup(); h.upstream.mockResolvedValueOnce(Response.json({ external: { google: true } }))
      .mockResolvedValueOnce(Response.json({ url: target }));
    await expect(h.service.startGoogle(uid, 'web', 'temporary-identity-fixture')).rejects.toMatchObject({ status: 401 });
  });
  it('verifies the actual Google subject and retires the upstream session before returning proof', async () => {
    const h = setup();
    const proof = await h.service.verifyGoogleCode(code, verifier, uid);
    expect(proof).toEqual({
      authUserId: uid,
      method: 'google',
      providerIdentityId: identityId,
      providerSubject: '12345678',
    });
    expect(JSON.stringify(proof)).not.toContain('token');
    expect(h.validity.assertRegisteredSession).toHaveBeenCalledWith({
      authUserId: uid,
      sessionId: sid,
    });
    expect(h.revocations.revokeSession).toHaveBeenCalled();
    expect(h.sessions.revokeSessionWithOutcome).toHaveBeenCalled();
    expect(h.upstream.mock.calls[1][1]).toMatchObject({
      method: 'POST',
      redirect: 'error',
      body: JSON.stringify({ auth_code: code, code_verifier: verifier }),
    });
    expect(String(h.upstream.mock.calls[2][0])).toBe(
      'https://openidconnect.googleapis.com/v1/userinfo',
    );
  });
  it.each([
    'google-subject',
    'linked-provider',
    'unverified-email',
    'missing-provider-token',
    'wrong-uid',
    'wrong-identity-owner',
  ])(
    'does not confuse %s with valid current method proof',
    async (scenario) => {
      const h = setup();
      if (scenario === 'google-subject') h.google.sub = '99999';
      if (scenario === 'linked-provider')
        h.payload.user.identities[0].provider = 'facebook';
      if (scenario === 'unverified-email') h.google.email_verified = false;
      if (scenario === 'missing-provider-token') h.payload.provider_token = '';
      if (scenario === 'wrong-uid') h.payload.user.id = sid;
      if (scenario === 'wrong-identity-owner') h.payload.user.identities[0].user_id = sid;
      await expect(
        h.service.verifyGoogleCode(code, verifier),
      ).rejects.toMatchObject({
        response: { code: 'AUTH_PROVIDER_PROOF_INVALID' },
      });
      expect(h.sessions.revokeSessionWithOutcome).toHaveBeenCalled();
    },
  );
  it('denies ambiguous provider identities', async () => {
    const h = setup();
    h.payload.user.identities.push({ ...h.payload.user.identities[0] });
    await expect(
      h.service.verifyGoogleCode(code, verifier),
    ).rejects.toMatchObject({ status: 401 });
  });
  it('requires expected UID when linking to an existing account', async () => {
    const h = setup();
    await expect(
      h.service.verifyGoogleCode(code, verifier, sid),
    ).rejects.toMatchObject({ status: 401 });
  });
  it('does not issue a proof if local revocation fails, even when upstream logout might succeed', async () => {
    const h = setup();
    h.revocations.revokeSession.mockRejectedValueOnce(
      new Error('internal-only'),
    );
    await expect(
      h.service.verifyGoogleCode(code, verifier),
    ).rejects.toMatchObject({
      response: { code: 'AUTH_PROVIDER_CLEANUP_UNCONFIRMED' },
    });
  });
  it('preserves failed verification as the cause while reporting uncertain cleanup accurately', async () => {
    const h = setup();
    h.google.sub = 'invalid';
    h.sessions.revokeSessionWithOutcome.mockRejectedValueOnce(
      new Error('internal-only'),
    );
    const error = await h.service.verifyGoogleCode(code, verifier).catch(error => error);
    expect(error).toMatchObject({ response: { code: 'AUTH_PROVIDER_CLEANUP_UNCONFIRMED' },
      cause: { response: { code: 'AUTH_PROVIDER_PROOF_INVALID' } } });
  });
  it('bounds provider responses without returning bodies or upstream URLs', async () => {
    const h = setup();
    h.upstream.mockResolvedValueOnce(new Response('x'.repeat(65537)));
    await expect(h.service.startGoogle(uid)).rejects.toMatchObject({
      response: { code: 'AUTH_PROVIDER_RESPONSE_INVALID' },
    });
  });
  it('preserves provider throttling instead of treating it as invalid credentials', async () => {
    const h = setup();
    h.upstream.mockResolvedValueOnce(
      new Response('private provider body', { status: 429 }),
    );
    await expect(h.service.startGoogle(uid)).rejects.toMatchObject({
      status: 429,
      response: { code: 'AUTH_RATE_LIMITED' },
    });
  });
  it('does not contact a provider for malformed flow credentials', async () => {
    const h = setup();
    await expect(
      h.service.verifyGoogleCode('invalid space', verifier),
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      h.service.verifyGoogleCode(code, 'invalid'),
    ).rejects.toMatchObject({ status: 401 });
    expect(h.upstream).not.toHaveBeenCalled();
  });
});
