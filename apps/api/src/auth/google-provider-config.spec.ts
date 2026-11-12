import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { validateGoogleWebCredential } from '../../test/configure-google-staging.mjs';
import { facebookCredential } from '../../test/configure-facebook-staging.mjs';
import {
  configureStagingProvider,
  providerPatch,
} from '../../test/oauth-staging-management.mjs';

const project = 'gxplhjprdiomwdrmjwge',
  origin = `https://${project}.supabase.co`;
const fixture = () => ({
  web: {
    client_id: '123-fake.apps.googleusercontent.com',
    client_secret: 'synthetic-test-value-not-a-secret',
    redirect_uris: [`${origin}/auth/v1/callback`],
  },
});
const facebook = { clientId: '12345678', secret: 'f'.repeat(32) };
describe('OAuth Staging configuration safety (Google and Facebook)', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('accepts exactly the Staging Google web credential and callback', () => {
    expect(validateGoogleWebCredential(fixture(), origin)).toEqual(
      fixture().web,
    );
  });
  it.each([
    'https://pwvvbcmdgepxetczlbvg.supabase.co',
    'https://axluynjbepziayabjlnv.supabase.co',
    'https://example.test',
    `${origin}/other`,
  ])('refuses another project or path: %s', (url) => {
    expect(() => validateGoogleWebCredential(fixture(), url)).toThrow(
      'PROJECT_MISMATCH',
    );
    expect(() => providerPatch('facebook', facebook, url)).toThrow(
      'PROJECT_MISMATCH',
    );
  });
  it('refuses another callback and installed Google credentials', () => {
    const bad = fixture();
    bad.web.redirect_uris = ['https://example.test/auth/v1/callback'];
    for (const file of [bad, { installed: fixture().web }])
      expect(() => validateGoogleWebCredential(file, origin)).toThrow(
        'INVALID_GOOGLE_WEB_CREDENTIAL',
      );
  });
  it.each([
    { clientId: 'injected\nconfig', secret: facebook.secret },
    { clientId: facebook.clientId, secret: '' },
    { clientId: facebook.clientId, secret: 'not-hex'.repeat(5) },
  ])('rejects invalid Facebook credentials', (credential) => {
    expect(() => providerPatch('facebook', credential, origin)).toThrow(
      'PROVIDER_CREDENTIALS_INVALID',
    );
  });
  it('allows exactly three Facebook fields and prevents activation before V5 cutover', () => {
    expect(providerPatch('facebook', facebook, origin)).toEqual({
      external_facebook_enabled: false,
      external_facebook_client_id: facebook.clientId,
      external_facebook_secret: facebook.secret,
    });
    expect(
      facebookCredential({
        SUPABASE_URL: origin,
        FACEBOOK_APP_ID: facebook.clientId,
        FACEBOOK_APP_SECRET: facebook.secret,
      }),
    ).toEqual(facebook);
    expect(() => providerPatch('phone', facebook, origin)).toThrow(
      'INVALID_PROVIDER',
    );
  });
  function transport(change?: Record<string, unknown>) {
    const before = {
      external_facebook_enabled: false,
      external_facebook_client_id: '87654321',
      external_facebook_secret: 'e'.repeat(32),
      external_google_enabled: false,
      site_url: 'http://127.0.0.1:5173',
      hook_custom_access_token_enabled: true,
    };
    const after = {
      ...before,
      ...providerPatch('facebook', facebook, origin),
      ...change,
    };
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: project })))
      .mockResolvedValueOnce(new Response(JSON.stringify(before)))
      .mockResolvedValueOnce(new Response(JSON.stringify(after)))
      .mockResolvedValueOnce(new Response(JSON.stringify(after)));
    vi.stubGlobal('fetch', fetcher);
    return fetcher;
  }
  const options = () => ({
    provider: 'facebook',
    credential: facebook,
    supabaseUrl: origin,
    managementToken: 'management-fixture-only',
    apply: true,
  });
  it('PATCHes the supported Management API and verifies client ID and actual stored secret', async () => {
    const fetcher = transport();
    const result = await configureStagingProvider(options());
    expect(result).toMatchObject({
      provider: 'facebook',
      enabled: false,
      mode: 'credentials_saved',
      clientIdVerified: true,
      secretReadback: 'matched',
      unrelatedConfigUnchanged: true,
    });
    expect(JSON.stringify(result)).not.toContain(facebook.secret);
    expect(fetcher.mock.calls).toHaveLength(4);
    const [url, request] = fetcher.mock.calls[2];
    expect(url).toBe(
      `https://api.supabase.com/v1/projects/${project}/config/auth`,
    );
    expect(request.method).toBe('PATCH');
    expect(JSON.parse(request.body)).toEqual(
      providerPatch('facebook', facebook, origin),
    );
    expect(request.redirect).toBe('error');
  });
  it('preview never changes Cloud configuration', async () => {
    const fetcher = transport();
    expect(
      await configureStagingProvider({ ...options(), apply: false }),
    ).toMatchObject({ mode: 'preview' });
    expect(fetcher.mock.calls).toHaveLength(2);
    expect(
      fetcher.mock.calls.every(([, init]) => init.method !== 'PATCH'),
    ).toBe(true);
  });
  it('does not report success when another Auth setting changed', async () => {
    transport({ site_url: 'https://unexpected.example.test' });
    await expect(configureStagingProvider(options())).rejects.toThrow(
      'UNRELATED_AUTH_CONFIG_CHANGED',
    );
  });
  it('does not report success when a provider secret was not persisted', async () => {
    transport({ external_facebook_secret: '' });
    await expect(configureStagingProvider(options())).rejects.toThrow(
      'PROVIDER_SECRET_READBACK_UNCONFIRMED',
    );
  });
  it('distinguishes a masked secret readback from a matched secret', async () => {
    transport({ external_facebook_secret: '********' });
    expect(await configureStagingProvider(options())).toMatchObject({
      secretReadback: 'masked',
    });
  });
  it('verifies a SHA-256 secret fingerprint instead of treating it as a plaintext secret', async () => {
    transport({
      external_facebook_secret: createHash('sha256')
        .update(facebook.secret)
        .digest('hex'),
    });
    expect(await configureStagingProvider(options())).toMatchObject({
      secretReadback: 'sha256_matched',
    });
  });
  it('does not claim secret verification for an opaque management readback', async () => {
    transport({ external_facebook_secret: 'a'.repeat(64) });
    expect(await configureStagingProvider(options())).toMatchObject({
      mode: 'credentials_write_accepted',
      secretReadback: 'opaque_unverified',
      secretValueVerified: false,
    });
  });
  it('rejects management 403 without leaking the response body', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response('sensitive server body', { status: 403 }),
        ),
    );
    await expect(configureStagingProvider(options())).rejects.toThrow(
      'MANAGEMENT_AUTH_REQUIRED',
    );
  });
  it('does not read or change Cloud when credentials or target are invalid', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    await expect(
      configureStagingProvider({
        ...options(),
        supabaseUrl: 'https://other.supabase.co',
      }),
    ).rejects.toThrow('PROJECT_MISMATCH');
    await expect(
      configureStagingProvider({ ...options(), managementToken: '' }),
    ).rejects.toThrow('MANAGEMENT_AUTH_REQUIRED');
    expect(fetcher).not.toHaveBeenCalled();
  });
});
