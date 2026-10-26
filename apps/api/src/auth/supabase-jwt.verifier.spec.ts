import { ConfigService } from '@nestjs/config';
import { UnauthorizedException } from '@nestjs/common';
import { exportJWK, generateKeyPair, SignJWT, type JWTPayload } from 'jose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SupabaseJwtVerifier } from './supabase-jwt.verifier.js';

const issuer = 'https://auth.example.invalid/auth/v1';
const userId = '11111111-1111-4111-8111-111111111111';
const sessionId = '22222222-2222-4222-8222-222222222222';

describe('Supabase JWT cryptographic boundary (local keys and mocked JWKS HTTP)', () => {
  let privateKey: CryptoKey;
  let verifier: SupabaseJwtVerifier;
  let now: number;
  beforeEach(async () => {
    const pair = await generateKeyPair('ES256');
    privateKey = pair.privateKey;
    const key = { ...await exportJWK(pair.publicKey), kid: 'test-key', alg: 'ES256', use: 'sig' };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ keys: [key] }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    })));
    verifier = new SupabaseJwtVerifier(new ConfigService({ SUPABASE_URL: 'https://auth.example.invalid' }));
    now = Math.floor(Date.now() / 1000);
  });
  afterEach(() => { vi.unstubAllGlobals(); });
  const token = (claims: JWTPayload = {}, key = privateKey) => new SignJWT({
    iss: issuer, aud: 'authenticated', sub: userId, role: 'authenticated', session_id: sessionId,
    iat: now, exp: now + 600, ...claims,
  }).setProtectedHeader({ alg: 'ES256', kid: 'test-key' }).sign(key);

  it('verifies a provider-signed token without accepting its application role as authority', async () => {
    await expect(verifier.verifyAccessToken(await token({ app_metadata: { role: 'super_admin' } }))).resolves.toEqual({
      authUserId: userId, sessionId, expiresAt: now + 600,
    });
  });

  it.each([
    { iss: 'https://foreign.example.invalid/auth/v1' }, { aud: 'service_role' },
    { exp: 1 }, { iat: 9999999999 }, { role: 'service_role' }, { is_anonymous: true },
    { sub: 'not-a-uuid' }, { session_id: 'not-a-session' }, { exp: 0 },
  ])('rejects invalid signed claims %j', async claims => {
    await expect(verifier.verifyAccessToken(await token(claims))).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects a token signed by a different private key', async () => {
    const foreign = await generateKeyPair('ES256');
    await expect(verifier.verifyAccessToken(await token({}, foreign.privateKey))).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('requires a signed recovery authentication method for recovery access tokens', async () => {
    await expect(verifier.verifyAccessToken(await token(), true)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(verifier.verifyAccessToken(await token({ amr: [{ method: 'recovery', timestamp: now }] }), true))
      .resolves.toMatchObject({ authUserId: userId, sessionId });
  });
});
