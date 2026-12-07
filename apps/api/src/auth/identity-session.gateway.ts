import { createHash, randomBytes } from 'node:crypto';
import { BadGatewayException, BadRequestException, ConflictException, HttpException, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isEmail } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service.js';
import { applicationOrigin } from './auth-security.config.js';
import { AuthSessionService } from './auth-session.service.js';
import { OtpDeliveryService } from './otp/otp-delivery.service.js';
import { normalizeOtpPhone } from './otp/otp-delivery.config.js';
import { SessionRevocationService } from './session-revocation.service.js';
import { SessionValidityService } from './session-validity.service.js';
import { SupabaseJwtVerifier, type VerifiedSupabaseToken } from './supabase-jwt.verifier.js';

export interface IdentityUser {
  id: string; email: string | null; phone: string | null; emailConfirmed: boolean; phoneConfirmed: boolean;
}
/** Server-only identity proof. Never serialize these tokens as business credentials. */
export interface TemporaryIdentitySession {
  accessToken: string;
  refreshToken: string;
  identity: VerifiedSupabaseToken;
  user: IdentityUser;
}
export interface VerifyEmailIdentityInput {
  tokenHash?: string;
  code?: string;
  codeVerifier?: string;
  type: 'signup' | 'recovery' | 'magiclink' | 'email_change';
}
interface Binding {
  auth_user_id: string; session_kind: string; revoked_at: Date | null;
  upstream_auth_user_id: string | null;
}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const invalid = () => new UnauthorizedException({ code: 'AUTH_IDENTITY_PROOF_INVALID', message: 'Invalid or expired identity verification' });
const inputInvalid = () => new BadRequestException({ code: 'AUTH_IDENTITY_INPUT_INVALID', message: 'Invalid identity verification input' });
const unavailable = (code = 'AUTH_IDENTITY_SERVICE_UNAVAILABLE') => new ServiceUnavailableException({ code, message: 'Identity verification is temporarily unavailable' });

/** Owns transport only. Main Auth core supplies durable flow proof, UID lease and account decisions. */
@Injectable()
export class IdentitySessionGateway {
  private readonly authUrl: URL;
  private readonly publishableKey: string;
  private readonly serviceKey?: string;
  private readonly frontendOrigin: string;
  private readonly nativeRedirect: string;
  constructor(config: ConfigService, private readonly verifier: SupabaseJwtVerifier,
    private readonly validity: SessionValidityService, private readonly revocations: SessionRevocationService,
    private readonly sessions: AuthSessionService, private readonly prisma: PrismaService,
    private readonly otp: OtpDeliveryService) {
    const origin = new URL(config.getOrThrow<string>('SUPABASE_URL'));
    if (origin.protocol !== 'https:' || origin.href !== `${origin.origin}/`) throw new Error('Invalid identity provider origin');
    this.authUrl = new URL('/auth/v1/', origin);
    this.publishableKey = config.getOrThrow<string>('SUPABASE_PUBLISHABLE_KEY');
    this.serviceKey = config.get<string>('SUPABASE_SECRET_KEY') || config.get<string>('SUPABASE_SERVICE_ROLE_KEY');
    this.frontendOrigin = applicationOrigin(config);
    const native = config.get<string>('AUTH_NATIVE_REDIRECT_URL') || 'tutornearme://auth/callback';
    if (native !== 'tutornearme://auth/callback') throw new Error('Invalid native identity callback');
    this.nativeRedirect = native;
  }

  async signupEmail(email: string, codeVerifier: string, redirectTo: string): Promise<{ authUserId?: string }> {
    const result = await this.request(this.redirectPath('signup', redirectTo), {
      email: this.email(email), password: this.internalPassword(), ...this.pkce(codeVerifier), data: {},
    }, undefined, 'POST', false, 30000);
    return this.signupResult(result);
  }
  async signupPhone(phone: string): Promise<{ authUserId?: string }> {
    const normalized = normalizeOtpPhone(phone); this.otp.assertPhoneOperation(normalized);
    // Supabase owns the one-use phone proof. TutorNearMe stores the shared UID password separately.
    // OTP also lets an expired onboarding resume without stranding a verified Auth UID.
    return this.signupResult(await this.request('otp', { phone: normalized, create_user: true, channel: 'sms', data: {} }));
  }
  async sendRecoveryEmail(email: string, codeVerifier: string, redirectTo: string): Promise<void> {
    await this.request(this.redirectPath('recover', redirectTo), { email: this.email(email), ...this.pkce(codeVerifier) },
      undefined, 'POST', false, 30000, true);
  }
  async sendRecoveryPhone(phone: string): Promise<void> {
    const normalized = normalizeOtpPhone(phone); this.otp.assertPhoneOperation(normalized);
    await this.request('otp', { phone: normalized, create_user: false, channel: 'sms' }, undefined, 'POST', false, 10000, true);
  }
  async verifyEmail(input: VerifyEmailIdentityInput): Promise<TemporaryIdentitySession> {
    if (!input || !['signup', 'recovery', 'magiclink', 'email_change'].includes(input.type) ||
      Number(input.tokenHash !== undefined) + Number(input.code !== undefined) !== 1) throw inputInvalid();
    let payload: unknown;
    if (input.code !== undefined) {
      if (typeof input.code !== 'string' || !/^[A-Za-z0-9_.-]{8,4096}$/.test(input.code)) throw inputInvalid();
      this.pkce(input.codeVerifier);
      payload = await this.request('token?grant_type=pkce', { auth_code: input.code, code_verifier: input.codeVerifier });
    } else {
      if (typeof input.tokenHash !== 'string' || !/^[A-Za-z0-9_-]{20,256}$/.test(input.tokenHash)) throw inputInvalid();
      payload = await this.request('verify', { token_hash: input.tokenHash, type: input.type });
    }
    if (input.type === 'email_change' && object(payload) && !payload.access_token) {
      throw new ConflictException({ code: 'AUTH_PRIMARY_CONFIRMATION_PENDING', message: 'Further identity confirmation is required' });
    }
    // Supabase can mark a successful recovery exchange as otp. The typed token
    // exchange or flow-bound PKCE proves recovery before validating the session.
    return this.captureSession(payload);
  }
  async verifyPhone(input: { phone: string; otp: string; type: 'sms' | 'phone_change' }): Promise<TemporaryIdentitySession> {
    if (!input || !['sms', 'phone_change'].includes(input.type) || typeof input.otp !== 'string' || !/^[0-9]{6,10}$/.test(input.otp)) throw inputInvalid();
    const phone = normalizeOtpPhone(input.phone); this.otp.assertPhoneOperation(phone);
    return this.captureSession(await this.request('verify', { phone, token: input.otp, type: input.type }));
  }
  async verifyRecoverySession(accessToken: string): Promise<TemporaryIdentitySession> {
    const identity = await this.verifier.verifyAccessToken(accessToken, true);
    const session: TemporaryIdentitySession = { accessToken, refreshToken: '', identity,
      user: { id: identity.authUserId, email: null, phone: null, emailConfirmed: false, phoneConfirmed: false } };
    try {
      await this.validity.assertRegisteredSession(identity);
      const user = this.projectUser(await this.request('user', undefined, accessToken, 'GET'));
      if (user.id !== identity.authUserId) throw invalid();
      session.user = user;
      return session;
    } catch (error) { return this.failAfterSession(session, error); }
  }
  async user(session: TemporaryIdentitySession): Promise<IdentityUser> {
    await this.assertSession(session);
    const user = this.projectUser(await this.request('user', undefined, session.accessToken, 'GET'));
    if (user.id !== session.identity.authUserId) throw invalid();
    return user;
  }
  async requestPrimaryChange(session: TemporaryIdentitySession, kind: 'email' | 'phone', value: string,
    redirectTo?: string, codeVerifier?: string): Promise<void> {
    if (!['email', 'phone'].includes(kind)) throw inputInvalid();
    await this.assertSession(session);
    const target = kind === 'email' ? this.email(value) : normalizeOtpPhone(value);
    if (kind === 'phone') this.otp.assertPhoneOperation(target);
    const path = redirectTo ? this.redirectPath('user', redirectTo) : 'user';
    const result = this.projectUser(await this.request(path, { [kind]: target, ...(kind === 'email' && codeVerifier ? this.pkce(codeVerifier) : {}) },
      session.accessToken, 'PUT', false, kind === 'email' ? 30000 : 10000));
    if (result.id !== session.identity.authUserId) throw invalid();
  }

  /** Requires a current app-account proof and an active existing-only bridge permit in the caller's DB workflow.
   * The before-user-created hook must block a new UID for this email while the permit is active. */
  async bridgeEmail(expectedAuthUserId: string, primaryEmail: string, leaseId: string): Promise<TemporaryIdentitySession> {
    if (!uuid.test(expectedAuthUserId) || !uuid.test(leaseId)) throw inputInvalid();
    const email = this.email(primaryEmail);
    if (!this.serviceKey) throw unavailable('AUTH_IDENTITY_BRIDGE_NOT_CONFIGURED');
    const current = this.projectUser(await this.request(`admin/users/${expectedAuthUserId}`, undefined, undefined, 'GET', true));
    if (current.id !== expectedAuthUserId || !current.emailConfirmed || current.email?.toLowerCase() !== email) throw invalid();
    let permitted = false;
    try {
      const rows = await this.prisma.$queryRaw<{ allowed: boolean }[]>`
        SELECT tnm_private.auth_v5_bridge_allowed(${expectedAuthUserId}::uuid,${leaseId}::uuid,${email}::text) AS allowed`;
      permitted = rows[0]?.allowed === true;
    } catch { throw unavailable('AUTH_IDENTITY_BRIDGE_UNAVAILABLE'); }
    if (!permitted) throw invalid();
    const result = await this.request('admin/generate_link', { type: 'magiclink', email }, undefined, 'POST', true);
    // Current GoTrue REST returns flattened properties/user. Some SDK-shaped wrappers return {user,properties}.
    const user = object(result) && object(result.user) ? result.user : result;
    const properties = object(result) && object(result.properties) ? result.properties : result;
    if (!object(user) || user.id !== expectedAuthUserId || !object(properties) || typeof properties.hashed_token !== 'string') throw invalid();
    const temporary = await this.captureSession(await this.request('verify', { type: 'magiclink', token_hash: properties.hashed_token }), expectedAuthUserId);
    if (temporary.user.email?.toLowerCase() !== email || !temporary.user.emailConfirmed) {
      return this.failAfterSession(temporary, invalid());
    }
    return temporary;
  }

  /** Only the exact upstream identity session is retired; app/sibling sessions must never be touched. */
  async cleanup(session: TemporaryIdentitySession): Promise<void> {
    const before = await this.binding(session);
    if (before.revoked_at !== null && before.upstream_auth_user_id === null) return;
    let local = false, upstream = false;
    try { await this.revocations.revokeSession(session.identity); local = true; } catch { /* Reconcile uncertain commit below. */ }
    try { upstream = (await this.sessions.revokeSessionWithOutcome(session.accessToken)).status === 'confirmed'; }
    catch { /* An expired token alone never proves logout. */ }
    let after: Binding;
    try { after = await this.binding(session); }
    catch { throw unavailable('AUTH_IDENTITY_CLEANUP_UNCONFIRMED'); }
    local = local || after.revoked_at !== null;
    upstream = upstream || (after.revoked_at !== null && after.upstream_auth_user_id === null);
    if (!local || !upstream) throw unavailable('AUTH_IDENTITY_CLEANUP_UNCONFIRMED');
  }

  private async captureSession(payload: unknown, expectedAuthUserId?: string): Promise<TemporaryIdentitySession> {
    if (!object(payload) || typeof payload.access_token !== 'string' || !payload.access_token || payload.access_token.length > 8192 ||
      typeof payload.refresh_token !== 'string' || !payload.refresh_token || payload.refresh_token.length > 8192) {
      throw new BadGatewayException({ code: 'AUTH_IDENTITY_RESPONSE_INVALID', message: 'Invalid identity provider response' });
    }
    let identity: VerifiedSupabaseToken | undefined;
    let session: TemporaryIdentitySession | undefined;
    try {
      identity = await this.verifier.verifyAccessToken(payload.access_token, false);
      session = { accessToken: payload.access_token, refreshToken: payload.refresh_token, identity,
        user: { id: identity.authUserId, email: null, phone: null, emailConfirmed: false, phoneConfirmed: false } };
      await this.validity.assertRegisteredSession(identity);
      const user = this.projectUser(payload.user);
      if (user.id !== identity.authUserId || (expectedAuthUserId && identity.authUserId !== expectedAuthUserId)) throw invalid();
      session.user = user;
      return session;
    } catch (error) {
      if (session) return this.failAfterSession(session, error);
      // A malformed/unverifiable response is not authority for a DB session identity.
      try { await this.sessions.revokeSessionWithOutcome(payload.access_token); } catch { /* Preserve proof failure. */ }
      throw error;
    }
  }
  private async failAfterSession(session: TemporaryIdentitySession, error: unknown): Promise<never> {
    try { await this.cleanup(session); }
    catch (cleanupError) {
      throw new ServiceUnavailableException({ code: 'AUTH_IDENTITY_CLEANUP_UNCONFIRMED', message: 'Temporary identity verification could not be completed safely' },
        { cause: new AggregateError([error, cleanupError], 'Identity proof and cleanup failed') });
    }
    throw error;
  }
  private async assertSession(session: TemporaryIdentitySession) {
    if (!session || typeof session.accessToken !== 'string') throw invalid();
    const identity = await this.verifier.verifyAccessToken(session.accessToken);
    if (identity.authUserId !== session.identity?.authUserId || identity.sessionId !== session.identity?.sessionId) throw invalid();
    await this.validity.assertRegisteredSession(identity);
  }
  private async binding(session: TemporaryIdentitySession): Promise<Binding> {
    if (!session?.identity || !uuid.test(session.identity.authUserId) || !uuid.test(session.identity.sessionId)) throw unavailable('AUTH_IDENTITY_CLEANUP_UNCONFIRMED');
    let rows: Binding[];
    try {
      rows = await this.prisma.$queryRaw<Binding[]>`
        SELECT b.auth_user_id,b.session_kind,b.revoked_at,a.auth_user_id AS upstream_auth_user_id
        FROM public.app_session_bindings b
        LEFT JOIN public.auth02_session_lookup(${session.identity.sessionId}::uuid) a ON true
        WHERE b.session_id=${session.identity.sessionId}::uuid`;
    } catch { throw unavailable('AUTH_IDENTITY_CLEANUP_UNCONFIRMED'); }
    const row = rows[0];
    if (!row || row.auth_user_id !== session.identity.authUserId || row.session_kind !== 'supabase_identity' ||
      (row.upstream_auth_user_id !== null && row.upstream_auth_user_id !== session.identity.authUserId)) throw unavailable('AUTH_IDENTITY_CLEANUP_UNCONFIRMED');
    return row;
  }
  private async signupResult(payload: unknown): Promise<{ authUserId?: string }> {
    // Auto-confirm must not leave an unowned identity session; it still does not create an app account.
    if (object(payload) && typeof payload.access_token === 'string') await this.cleanup(await this.captureSession(payload));
    const user = object(payload) && object(payload.user) ? payload.user : payload;
    return object(user) && typeof user.id === 'string' && uuid.test(user.id) ? { authUserId: user.id } : {};
  }
  private projectUser(value: unknown): IdentityUser {
    if (!object(value) || typeof value.id !== 'string' || !uuid.test(value.id) || value.is_anonymous === true) throw invalid();
    const email = typeof value.email === 'string' && value.email ? this.email(value.email) : null;
    const phone = typeof value.phone === 'string' && value.phone ? normalizeOtpPhone(value.phone) : null;
    const confirmed = (timestamp: unknown) => typeof timestamp === 'string' && Number.isFinite(Date.parse(timestamp)) && Date.parse(timestamp) <= Date.now() + 300000;
    return { id: value.id, email, phone, emailConfirmed: email !== null && confirmed(value.email_confirmed_at), phoneConfirmed: phone !== null && confirmed(value.phone_confirmed_at) };
  }
  private pkce(verifier: unknown) {
    if (typeof verifier !== 'string' || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) throw inputInvalid();
    return { code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 's256' };
  }
  private email(value: unknown) {
    if (typeof value !== 'string' || value.length > 254 || !isEmail(value)) throw inputInvalid();
    return value.toLowerCase();
  }
  private internalPassword() { return `Tnm#${randomBytes(48).toString('base64url')}aA9!`; }
  private redirectPath(path: string, redirectTo: string) {
    let url: URL;
    try { url = new URL(redirectTo); } catch { throw inputInvalid(); }
    const native = new URL(this.nativeRedirect);
    const allowedWeb = url.origin === this.frontendOrigin && ['/auth/callback', '/reset-password', '/verify-email'].includes(url.pathname);
    const allowedNative = url.protocol === native.protocol && url.hostname === native.hostname && url.pathname === native.pathname;
    if (url.username || url.password || url.hash || (!allowedWeb && !allowedNative) ||
      [...url.searchParams.keys()].some(key => key !== 'flow') || url.searchParams.getAll('flow').length > 1 ||
      (url.searchParams.has('flow') && !uuid.test(url.searchParams.get('flow')!))) throw inputInvalid();
    return `${path}?redirect_to=${encodeURIComponent(url.toString())}`;
  }
  private async request(path: string, body?: unknown, accessToken?: string, method = 'POST', admin = false, timeoutMs = 10000, concealCooldown = false): Promise<unknown> {
    const key = admin ? this.serviceKey : this.publishableKey;
    if (!key) throw unavailable('AUTH_IDENTITY_BRIDGE_NOT_CONFIGURED');
    let response: Response;
    try {
      response = await fetch(new URL(path, this.authUrl), { method, headers: { apikey: key, ...(admin ? { Authorization: `Bearer ${key}` }
        : accessToken ? { Authorization: `Bearer ${accessToken}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }), redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      const timeout = error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name);
      throw unavailable(timeout ? 'AUTH_IDENTITY_OPERATION_UNCONFIRMED' : 'AUTH_IDENTITY_NETWORK_UNAVAILABLE');
    }
    if (response.status === 429) {
      await response.body?.cancel();
      if (concealCooldown) return {};
      throw new HttpException({ code: 'AUTH_RATE_LIMITED', message: 'Too many identity verification requests' }, 429);
    }
    if ([400, 401, 403, 404, 409, 422].includes(response.status)) { await response.body?.cancel(); throw invalid(); }
    if (!response.ok) { await response.body?.cancel(); throw unavailable(); }
    if (response.status === 204) return {};
    const reader = response.body?.getReader();
    if (!reader) throw new BadGatewayException({ code: 'AUTH_IDENTITY_RESPONSE_INVALID', message: 'Invalid identity provider response' });
    const parts: Uint8Array[] = []; let size = 0;
    try {
      for (;;) { const chunk = await reader.read(); if (chunk.done) break; size += chunk.value.byteLength;
        if (size > 131072) { await reader.cancel(); throw new Error(); } parts.push(chunk.value); }
      const text = Buffer.concat(parts).toString('utf8');
      return text ? JSON.parse(text) as unknown : {};
    } catch { throw new BadGatewayException({ code: 'AUTH_IDENTITY_RESPONSE_INVALID', message: 'Invalid identity provider response' }); }
    finally { reader.releaseLock(); }
  }
}
