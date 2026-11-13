import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cutoverPatch, main, project } from '../../test/auth-v5-staging.mjs';

const callback = 'http://127.0.0.1:5173/auth/callback';
const nativeCallback = 'tutornearme://auth/callback';
const config = {
  external_google_client_id: '123456789012-fixture.apps.googleusercontent.com',
  external_facebook_client_id: '1234567890123456',
  external_google_enabled: false,
  external_facebook_enabled: false,
  external_google_secret: 'fixture-google-secret',
  external_facebook_secret: 'fixture-facebook-secret',
  external_phone_enabled: false,
  sms_test_otp: 'fixture-private-test-map',
  password_min_length: 12,
  mailer_autoconfirm: false,
  uri_allow_list: `${callback},${nativeCallback},http://localhost:5173/reset-password`,
};

function mockEnvironment(url = `https://${project}.supabase.co`) {
  vi.spyOn(fs, 'readFileSync').mockImplementation((file) => {
    if (String(file).replaceAll('\\', '/').endsWith('/apps/api/.env'))
      return `SUPABASE_URL=${url}\n`;
    throw new Error('Unexpected private file access');
  });
  vi.stubEnv('SUPABASE_ACCESS_TOKEN', 'fixture-management-token');
}
function upstream(value: unknown) {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('Auth V5 administrative cutover safety (isolated HTTP/filesystem adapters, not Cloud evidence)', () => {
  it('pins the only allowed Staging project instead of accepting a caller-selected project', () => {
    expect(project).toBe('gxplhjprdiomwdrmjwge');
    expect(project).not.toBe('pwvvbcmdgepxetczlbvg');
  });
  it.each([
    'https://pwvvbcmdgepxetczlbvg.supabase.co',
    'https://other-project.supabase.co',
    'https://gxplhjprdiomwdrmjwge.supabase.co.attacker.test',
  ])(
    'rejects wrong environment %s before any management request',
    async (url) => {
      mockEnvironment(url);
      const fetch = vi.fn();
      vi.stubGlobal('fetch', fetch);
      await expect(main('inspect-auth')).rejects.toThrow('PROJECT_MISMATCH');
      expect(fetch).not.toHaveBeenCalled();
    },
  );
  it('also checks authoritative management metadata before reading or changing Auth configuration', async () => {
    mockEnvironment();
    const fetch = vi.fn().mockResolvedValue(upstream({ id: 'other-project' }));
    vi.stubGlobal('fetch', fetch);
    await expect(main('inspect-auth')).rejects.toThrow('PROJECT_MISMATCH');
    expect(fetch).toHaveBeenCalledOnce();
    expect(String(fetch.mock.calls[0][0])).toBe(
      `https://api.supabase.com/v1/projects/${project}`,
    );
  });
  it('activates Facebook only in a patch that also installs the before-user-created hook and manual linking', () => {
    const patch = cutoverPatch(config);
    expect(patch.external_facebook_enabled).toBe(true);
    expect(patch.external_google_enabled).toBe(true);
    expect(patch.hook_before_user_created_enabled).toBe(true);
    expect(patch.hook_before_user_created_uri).toBe(
      'pg-functions://postgres/tnm_private/auth_v5_before_user_created',
    );
    expect(patch.security_manual_linking_enabled).toBe(true);
  });
  it('changes only the reviewed cutover fields and preserves unrelated credentials, OTP and password policy', () => {
    const original = structuredClone(config),
      patch = cutoverPatch(config);
    expect(Object.keys(patch).sort()).toEqual(
      [
        'external_facebook_enabled',
        'external_google_enabled',
        'hook_before_user_created_enabled',
        'hook_before_user_created_uri',
        'security_manual_linking_enabled',
        'uri_allow_list',
      ].sort(),
    );
    const after = { ...config, ...patch };
    for (const key of [
      'external_google_secret',
      'external_facebook_secret',
      'external_phone_enabled',
      'sms_test_otp',
      'password_min_length',
      'mailer_autoconfirm',
    ])
      expect(after[key as keyof typeof after]).toEqual(
        config[key as keyof typeof config],
      );
    expect(config).toEqual(original);
    expect(JSON.stringify(patch)).not.toContain('fixture-google-secret');
    expect(JSON.stringify(patch)).not.toContain('fixture-facebook-secret');
  });
  it.each(['external_google_client_id', 'external_facebook_client_id'])(
    'does not activate unconfigured %s',
    (field) => {
      expect(() => cutoverPatch({ ...config, [field]: '' })).toThrow(
        'OAUTH_CREDENTIALS_REQUIRED',
      );
    },
  );
  it('adds the exact Web/native callback URIs once without introducing wildcard or alternate schemes', () => {
    const patch = cutoverPatch({ ...config, uri_allow_list: callback });
    expect(patch.uri_allow_list.split(',')).toEqual([callback, nativeCallback]);
    const repeated = cutoverPatch({
      ...config,
      uri_allow_list: patch.uri_allow_list,
    });
    expect(repeated.uri_allow_list).toBe(patch.uri_allow_list);
    expect(repeated.uri_allow_list).not.toContain('*');
    expect(repeated.uri_allow_list).not.toMatch(
      /javascript:|data:|access_token|client_secret/,
    );
  });
  it('retains existing unrelated callback entries rather than silently deleting them', () => {
    const uri = 'http://localhost:5173/reset-password';
    const patch = cutoverPatch({ ...config, uri_allow_list: uri });
    expect(patch.uri_allow_list.split(',')).toEqual([
      uri,
      callback,
      nativeCallback,
    ]);
  });
  it('does not enable providers when the runtime schema is not ready', async () => {
    mockEnvironment();
    const fetch = vi.fn(async (url: string, _init: RequestInit) => {
      if (url.endsWith('/config/auth')) return upstream(config);
      if (url.endsWith('/database/query'))
        return upstream([{ ready: false, flows: true }]);
      return upstream({ id: project });
    });
    vi.stubGlobal('fetch', fetch);
    await expect(main('configure-cutover')).rejects.toThrow(
      'RUNTIME_SCHEMA_NOT_READY',
    );
    expect(fetch.mock.calls.some(([, init]) => init.method === 'PATCH')).toBe(
      false,
    );
  });
  it('prints only safe configuration status and never the management token or provider/OTP secrets', async () => {
    mockEnvironment();
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const fetch = vi.fn(async (url: string) =>
      url.endsWith('/config/auth')
        ? upstream(config)
        : upstream({ id: project }),
    );
    vi.stubGlobal('fetch', fetch);
    await main('inspect-auth');
    const output = log.mock.calls.map((call) => String(call[0])).join('\n');
    expect(JSON.parse(output)).toMatchObject({
      project,
      action: 'inspect-auth',
      google: false,
      facebook: false,
      phone: false,
    });
    for (const secret of [
      'fixture-management-token',
      'fixture-google-secret',
      'fixture-facebook-secret',
      'fixture-private-test-map',
    ])
      expect(output).not.toContain(secret);
    for (const [url] of fetch.mock.calls)
      expect(
        url.startsWith(`https://api.supabase.com/v1/projects/${project}`),
      ).toBe(true);
  });
});
