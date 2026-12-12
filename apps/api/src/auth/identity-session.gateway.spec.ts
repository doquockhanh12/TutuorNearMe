import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { IdentitySessionGateway, type TemporaryIdentitySession } from './identity-session.gateway.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { SupabaseJwtVerifier } from './supabase-jwt.verifier.js';
import type { SessionValidityService } from './session-validity.service.js';
import type { SessionRevocationService } from './session-revocation.service.js';
import type { AuthSessionService } from './auth-session.service.js';
import type { OtpDeliveryService } from './otp/otp-delivery.service.js';

const uid = '00000000-0000-4000-8000-000000000001';
const sid = '00000000-0000-4000-8000-000000000002';
const lease = '00000000-0000-4000-8000-000000000003';
const email = 'identity-fixture@example.test';
const verifier = 'a'.repeat(43);
const user = { id: uid, email, phone: '12025550101', email_confirmed_at: '2020-01-01T00:00:00Z', phone_confirmed_at: '2020-01-01T00:00:00Z' };
function setup({ serviceKey = true } = {}) {
  const payload = { access_token: 'identity-access-fixture', refresh_token: 'identity-refresh-fixture', user: { ...user } };
  const binding = { auth_user_id: uid, session_kind: 'supabase_identity', revoked_at: null as Date | null, upstream_auth_user_id: uid as string | null };
  const query = vi.fn(async (sql: TemplateStringsArray, ..._values: unknown[]) => sql.join('').includes('bridge_allowed') ? [{ allowed: true }] : [binding]);
  const upstream = vi.fn(async (input: URL | string, _init?: RequestInit): Promise<Response> => {
    const path = new URL(String(input)).pathname;
    const result = path.endsWith('/generate_link') ? { ...user, hashed_token: 'h'.repeat(64) }
      : path.includes('/admin/users/') || path.endsWith('/user') ? user : path.endsWith('/signup') ? { user } : payload;
    return Response.json(result);
  });
  vi.stubGlobal('fetch', upstream);
  const jwt = { verifyAccessToken: vi.fn().mockResolvedValue({ authUserId: uid, sessionId: sid, expiresAt: 1999999999 }) };
  const validity = { assertRegisteredSession: vi.fn().mockResolvedValue(undefined) };
  const revocations = { revokeSession: vi.fn().mockResolvedValue(undefined) };
  const sessions = { revokeSessionWithOutcome: vi.fn().mockResolvedValue({ status: 'confirmed' }) };
  const otp = { assertPhoneOperation: vi.fn() };
  const gateway = new IdentitySessionGateway(new ConfigService({ SUPABASE_URL: 'https://fixture.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'publishable-fixture', ...(serviceKey ? { SUPABASE_SERVICE_ROLE_KEY: 'server-only-fixture' } : {}),
    FRONTEND_URL: 'http://127.0.0.1:5173' }), jwt as unknown as SupabaseJwtVerifier, validity as unknown as SessionValidityService,
  revocations as unknown as SessionRevocationService, sessions as unknown as AuthSessionService,
  { $queryRaw: query } as unknown as PrismaService, otp as unknown as OtpDeliveryService);
  const temporary: TemporaryIdentitySession = { accessToken: payload.access_token, refreshToken: payload.refresh_token,
    identity: { authUserId: uid, sessionId: sid, expiresAt: 1999999999 },
    user: { id: uid, email, phone: '+12025550101', emailConfirmed: true, phoneConfirmed: true } };
  return { gateway, query, upstream, jwt, validity, revocations, sessions, otp, payload, binding, temporary };
}

describe('temporary identity transport (provider doubles, not live OTP/OAuth)', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  it('email signup sends a random identity-only password and server-held PKCE', async () => {
    const h = setup();
    await h.gateway.signupEmail(email, verifier, `http://127.0.0.1:5173/auth/callback?flow=${uid}`);
    await h.gateway.signupEmail(email, verifier, `tutornearme://auth/callback?flow=${uid}`);
    const first = JSON.parse(h.upstream.mock.calls[0][1]!.body as string);
    const second = JSON.parse(h.upstream.mock.calls[1][1]!.body as string);
    expect(first.password).not.toBe(second.password);
    expect(first.code_challenge).toBe(createHash('sha256').update(verifier).digest('base64url'));
    expect(first).not.toHaveProperty('code_verifier'); expect(first.data).toEqual({});
    expect(h.upstream.mock.calls[0][1]).toMatchObject({ redirect: 'error', method: 'POST' });
    expect(h.upstream.mock.calls[0][1]!.headers).not.toHaveProperty('Authorization');
  });
  it.each(['https://attacker.example/auth/callback', 'http://127.0.0.1:5173/auth/callback?next=https://attacker.test',
    `tutornearme://other/callback?flow=${uid}`, `tutornearme://auth/callback?flow=${uid}&flow=${sid}`,
    `http://127.0.0.1:5173/auth/callback#token=anything`])('never dispatches to or redirects to %s', async redirect => {
    const h = setup(); await expect(h.gateway.signupEmail(email, verifier, redirect)).rejects.toMatchObject({ status: 400 });
    expect(h.upstream).not.toHaveBeenCalled();
  });
  it('checks OTP delivery policy before any signup/recovery/phone-change request', async () => {
    const h = setup(); h.otp.assertPhoneOperation.mockImplementation(() => { throw new Error('delivery-disabled'); });
    await expect(h.gateway.signupPhone('+12025550101')).rejects.toThrow('delivery-disabled');
    await expect(h.gateway.sendRecoveryPhone('+12025550101')).rejects.toThrow('delivery-disabled');
    await expect(h.gateway.requestPrimaryChange(h.temporary, 'phone', '+12025550101')).rejects.toThrow('delivery-disabled');
    expect(h.upstream).not.toHaveBeenCalled();
  });
  it('starts phone registration with provider-owned OTP and no UID password, including onboarding retries', async()=>{
    const h=setup();h.upstream.mockImplementation(async()=>Response.json({}));
    await h.gateway.signupPhone('+12025550101');await h.gateway.signupPhone('+12025550101');
    for(const call of h.upstream.mock.calls){
      expect(new URL(String(call[0])).pathname).toBe('/auth/v1/otp');
      expect(JSON.parse(call[1]!.body as string)).toEqual({phone:'+12025550101',create_user:true,channel:'sms',data:{}});
    }
    expect(h.validity.assertRegisteredSession).not.toHaveBeenCalled();
  });
  it('recovery uses the longer email deadline without globally lengthening identity operations', async () => {
    const timeouts = vi.spyOn(AbortSignal, 'timeout');
    const h = setup();
    await h.gateway.sendRecoveryEmail(email, verifier, 'http://127.0.0.1:5173/reset-password');
    await h.gateway.verifyPhone({ phone: '+12025550101', otp: '123456', type: 'sms' });
    expect(timeouts.mock.calls.map(call => call[0])).toEqual([30000, 10000]);
  });
  it.each(['TimeoutError', 'TypeError'])('does not retry an ambiguous %s sending outcome', async name => {
    const h = setup(); h.upstream.mockRejectedValueOnce(Object.assign(new Error('sensitive-provider-details'), { name }));
    await expect(h.gateway.sendRecoveryEmail(email, verifier, 'http://127.0.0.1:5173/reset-password')).rejects.toMatchObject({
      response: { code: name === 'TimeoutError' ? 'AUTH_IDENTITY_OPERATION_UNCONFIRMED' : 'AUTH_IDENTITY_NETWORK_UNAVAILABLE' }, status: 503 });
    expect(h.upstream).toHaveBeenCalledTimes(1);
  });
  it('conceals recovery cooldown without concealing verification rejection', async () => {
    const h = setup(); h.upstream.mockResolvedValue(Response.json({ private: 'do-not-return' }, { status: 429 }));
    await expect(h.gateway.sendRecoveryEmail(email, verifier, 'http://127.0.0.1:5173/reset-password')).resolves.toBeUndefined();
    await expect(h.gateway.verifyPhone({ phone: '+12025550101', otp: '123456', type: 'sms' })).rejects.toMatchObject({ status: 429 });
  });
  it('validates exact provider-signed identity and registry before returning a temporary proof', async () => {
    const h = setup();
    const proof = await h.gateway.verifyEmail({ code: 'server-pkce-code', codeVerifier: verifier, type: 'signup' });
    expect(h.jwt.verifyAccessToken).toHaveBeenCalledWith('identity-access-fixture', false);
    expect(h.validity.assertRegisteredSession).toHaveBeenCalledWith(proof.identity);
    expect(proof.user).toEqual(h.temporary.user);
    expect(JSON.parse(h.upstream.mock.calls[0][1]!.body as string)).toEqual({ auth_code: 'server-pkce-code', code_verifier: verifier });
  });
  it.each([
    [{ tokenHash: 'h'.repeat(64) }, '/auth/v1/verify', { token_hash: 'h'.repeat(64), type: 'recovery' }],
    [{ code: 'server-pkce-code', codeVerifier: verifier }, '/auth/v1/token', { auth_code: 'server-pkce-code', code_verifier: verifier }],
  ] as const)('accepts a provider-exchanged recovery proof with otp AMR (%o)', async (exchange, path, body) => {
    const h = setup();
    h.jwt.verifyAccessToken.mockImplementation(async (_token: string, requireRecovery: boolean) => {
      if (requireRecovery) throw new Error('Provider session has otp AMR');
      return h.temporary.identity;
    });

    await expect(h.gateway.verifyEmail({ ...exchange, type: 'recovery' })).resolves.toEqual(h.temporary);
    const [url, init] = h.upstream.mock.calls[0];
    expect(new URL(String(url)).pathname).toBe(path);
    expect(JSON.parse(init!.body as string)).toEqual(body);
    expect(h.validity.assertRegisteredSession).toHaveBeenCalledWith(h.temporary.identity);
    await expect(h.gateway.verifyRecoverySession('identity-access-fixture')).rejects.toThrow('Provider session has otp AMR');
    expect(h.upstream).toHaveBeenCalledTimes(1);
  });
  it('requires recovery AMR for an access-token recovery proof', async () => {
    const h = setup(); await h.gateway.verifyRecoverySession('recovery-access-fixture');
    expect(h.jwt.verifyAccessToken).toHaveBeenCalledWith('recovery-access-fixture', true);
    expect(h.validity.assertRegisteredSession).toHaveBeenCalled();
    expect(h.upstream.mock.calls[0][1]).toMatchObject({ method: 'GET', headers: expect.objectContaining({ Authorization: 'Bearer recovery-access-fixture' }) });
  });
  it('does not exchange ambiguous PKCE/token-hash proof or malformed OTP', async () => {
    const h = setup();
    await expect(h.gateway.verifyEmail({ code: 'valid-code', tokenHash: 'a'.repeat(64), codeVerifier: verifier, type: 'signup' })).rejects.toMatchObject({ status: 400 });
    await expect(h.gateway.verifyPhone({ phone: '+12025550101', otp: 'invalid', type: 'sms' })).rejects.toMatchObject({ status: 400 });
    expect(h.upstream).not.toHaveBeenCalled();
  });
  it('keeps an email-change first confirmation pending when Supabase has not returned a session', async () => {
    const h = setup(); h.upstream.mockResolvedValueOnce(Response.json({ message: 'Further confirmation required' }));
    await expect(h.gateway.verifyEmail({ tokenHash: 'a'.repeat(64), type: 'email_change' })).rejects.toMatchObject({ response: { code: 'AUTH_PRIMARY_CONFIRMATION_PENDING' } });
    expect(h.jwt.verifyAccessToken).not.toHaveBeenCalled();
  });
  it('rejects bridge creation before making provider calls without server credentials', async () => {
    const h = setup({ serviceKey: false });
    await expect(h.gateway.bridgeEmail(uid, email, lease)).rejects.toMatchObject({ response: { code: 'AUTH_IDENTITY_BRIDGE_NOT_CONFIGURED' } });
    expect(h.upstream).not.toHaveBeenCalled();
  });
  it('requires a live exact UID/email/lease bridge permit before generate_link', async () => {
    const h = setup(); h.query.mockResolvedValueOnce([{ allowed: false }] as never);
    await expect(h.gateway.bridgeEmail(uid, email, lease)).rejects.toMatchObject({ status: 401 });
    expect(h.upstream).toHaveBeenCalledTimes(1);
    expect(h.query.mock.calls[0].slice(1)).toEqual([uid, lease, email]);
  });
  it('bridges only the existing trusted UID and never treats a returned different user as proof', async () => {
    const h = setup();
    h.upstream.mockResolvedValueOnce(Response.json(user)).mockResolvedValueOnce(Response.json({ ...user, id: sid, hashed_token: 'a'.repeat(64) }));
    await expect(h.gateway.bridgeEmail(uid, email, lease)).rejects.toMatchObject({ status: 401 });
    expect(h.upstream).toHaveBeenCalledTimes(2); expect(h.jwt.verifyAccessToken).not.toHaveBeenCalled();
  });
  it('accepts an existing-only bridge only after the verified response still matches the requested UID and primary', async () => {
    const h = setup(); const result = await h.gateway.bridgeEmail(uid, email, lease);
    expect(result.identity.authUserId).toBe(uid); expect(result.user.email).toBe(email);
    expect(h.upstream).toHaveBeenCalledTimes(3);
    expect(h.upstream.mock.calls[1][1]).toMatchObject({ headers: expect.objectContaining({ Authorization: 'Bearer server-only-fixture' }) });
  });
  it('cleans a newly issued session when the provider user does not match signed claims', async () => {
    const h = setup(); h.payload.user.id = sid;
    await expect(h.gateway.verifyEmail({ tokenHash: 'a'.repeat(64), type: 'signup' })).rejects.toMatchObject({ status: 401 });
    expect(h.revocations.revokeSession).toHaveBeenCalledWith(h.temporary.identity);
    expect(h.sessions.revokeSessionWithOutcome).toHaveBeenCalledWith(h.temporary.accessToken);
  });
  it('does not mask failed verification as success when temporary cleanup is unconfirmed', async () => {
    const h = setup(); h.payload.user.id = sid; h.revocations.revokeSession.mockRejectedValue(new Error('db-private'));
    h.sessions.revokeSessionWithOutcome.mockResolvedValue({ status: 'unconfirmed' });
    await expect(h.gateway.verifyEmail({ tokenHash: 'a'.repeat(64), type: 'signup' })).rejects.toMatchObject({
      response: { code: 'AUTH_IDENTITY_CLEANUP_UNCONFIRMED' }, status: 503 });
  });
  it('never interprets a lone upstream 401 as confirmed revocation', async () => {
    const h = setup(); h.sessions.revokeSessionWithOutcome.mockResolvedValue({ status: 'unconfirmed' });
    await expect(h.gateway.cleanup(h.temporary)).rejects.toMatchObject({ response: { code: 'AUTH_IDENTITY_CLEANUP_UNCONFIRMED' } });
  });
  it('allows durable local/upstream reconciliation after an ambiguous logout response', async () => {
    const h = setup(); h.binding.revoked_at = new Date(); h.binding.upstream_auth_user_id = null;
    await expect(h.gateway.cleanup(h.temporary)).resolves.toBeUndefined();
    expect(h.revocations.revokeSession).not.toHaveBeenCalled(); expect(h.sessions.revokeSessionWithOutcome).not.toHaveBeenCalled();
  });
  it('does not retain a session returned by signup auto-confirm', async () => {
    const h = setup(); h.upstream.mockResolvedValueOnce(Response.json(h.payload));
    await expect(h.gateway.signupEmail(email, verifier, 'http://127.0.0.1:5173/auth/callback')).resolves.toEqual({ authUserId: uid });
    expect(h.revocations.revokeSession).toHaveBeenCalled(); expect(h.sessions.revokeSessionWithOutcome).toHaveBeenCalled();
  });
  it('limits provider response bodies and never surfaces their private text', async () => {
    const h = setup(); h.upstream.mockResolvedValueOnce(new Response('sensitive'.repeat(20000)));
    await expect(h.gateway.verifyEmail({ tokenHash: 'a'.repeat(64), type: 'signup' })).rejects.toMatchObject({ response: {
      code: 'AUTH_IDENTITY_RESPONSE_INVALID', message: 'Invalid identity provider response' } });
  });
});
