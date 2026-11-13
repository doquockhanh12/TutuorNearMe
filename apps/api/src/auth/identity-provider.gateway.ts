import { createHash, createHmac, randomBytes } from 'node:crypto';
import {
  BadGatewayException,
  HttpException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthSessionService } from './auth-session.service.js';
import { SessionValidityService } from './session-validity.service.js';
import { SessionRevocationService } from './session-revocation.service.js';
import { SupabaseJwtVerifier } from './supabase-jwt.verifier.js';

export interface VerifiedGoogleIdentity {
  authUserId: string;
  method: 'google';
  providerIdentityId: string;
  providerSubject: string;
}
export interface VerifiedFacebookIdentity extends Omit<
  VerifiedGoogleIdentity,
  'method'
> {
  method: 'facebook';
}
type Provider = 'google' | 'facebook';
export interface ProviderAuthorization {
  authorizationUrl: string;
  /** Persist encrypted on the server; never return this property through HTTP. */
  codeVerifier: string;
  redirectTo: string;
}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const invalid = () =>
  new UnauthorizedException({
    code: 'AUTH_PROVIDER_PROOF_INVALID',
    message: 'Provider authentication could not be verified',
  });
const unconfigured = () =>
  new ServiceUnavailableException({
    code: 'AUTH_PROVIDER_NOT_CONFIGURED',
    message: 'Authentication provider is not configured',
  });
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** Identity proof only: never grants a role, selects an account or establishes business cookies. */
@Injectable()
export class IdentityProviderGateway {
  private readonly authOrigin: string;
  private readonly publishableKey: string;
  private readonly webOrigin: string;
  private readonly nativeRedirect: string;
  private readonly facebookAppId?: string;
  private readonly facebookAppSecret?: string;
  constructor(
    config: ConfigService,
    private readonly verifier: SupabaseJwtVerifier,
    private readonly validity: SessionValidityService,
    private readonly revocations: SessionRevocationService,
    private readonly sessions: AuthSessionService,
  ) {
    const auth = new URL(config.getOrThrow<string>('SUPABASE_URL'));
    if (auth.protocol !== 'https:' || auth.href !== `${auth.origin}/`)
      throw new Error('Invalid identity provider configuration');
    const frontend = new URL(
      config.getOrThrow<string>(
        config.get<string>('NODE_ENV') === 'production'
          ? 'APP_ORIGIN'
          : 'FRONTEND_URL',
      ),
    );
    if (
      !['https:', 'http:'].includes(frontend.protocol) ||
      frontend.href !== `${frontend.origin}/` ||
      (frontend.protocol !== 'https:' &&
        (!['localhost', '127.0.0.1', '[::1]'].includes(frontend.hostname) ||
          config.get<string>('NODE_ENV') === 'production'))
    ) {
      throw new Error('Invalid identity callback configuration');
    }
    this.authOrigin = auth.origin;
    this.webOrigin = frontend.origin;
    this.nativeRedirect = config.get<string>('AUTH_NATIVE_REDIRECT_URL') || 'tutornearme://auth/callback';
    if (this.nativeRedirect !== 'tutornearme://auth/callback') throw new Error('Invalid native identity callback');
    this.publishableKey = config.getOrThrow<string>('SUPABASE_PUBLISHABLE_KEY');
    this.facebookAppId = config.get<string>('FACEBOOK_APP_ID');
    this.facebookAppSecret = config.get<string>('FACEBOOK_APP_SECRET');
  }

  async startGoogle(
    flowId: string,
    channel: 'web' | 'native' = 'web',
    identityAccessToken?: string,
  ): Promise<ProviderAuthorization> {
    return this.start('google', flowId, channel, identityAccessToken);
  }
  async startFacebook(
    flowId: string,
    channel: 'web' | 'native' = 'web',
    identityAccessToken?: string,
  ): Promise<ProviderAuthorization> {
    return this.start('facebook', flowId, channel, identityAccessToken);
  }
  private async start(
    provider: Provider,
    flowId: string,
    channel: 'web' | 'native',
    identityAccessToken?: string,
  ): Promise<ProviderAuthorization> {
    if (!uuid.test(flowId) || !['web', 'native'].includes(channel)) throw unconfigured();
    if (identityAccessToken !== undefined && (!identityAccessToken || identityAccessToken.length > 8192)) throw invalid();
    if (identityAccessToken) {
      const identity = await this.verifier.verifyAccessToken(identityAccessToken);
      await this.validity.assertRegisteredSession(identity);
    }
    await this.assertProviderReady(provider);
    const codeVerifier = randomBytes(32).toString('base64url');
    const redirect = channel === 'native' ? new URL(this.nativeRedirect) : new URL('/auth/callback', this.webOrigin);
    redirect.searchParams.set('flow', flowId);
    const url = new URL(identityAccessToken ? '/auth/v1/user/identities/authorize' : '/auth/v1/authorize', this.authOrigin);
    url.searchParams.set('provider', provider);
    url.searchParams.set('redirect_to', redirect.toString());
    url.searchParams.set(
      'code_challenge',
      createHash('sha256').update(codeVerifier).digest('base64url'),
    );
    url.searchParams.set('code_challenge_method', 's256');
    url.searchParams.set(
      'scopes',
      provider === 'google' ? 'openid email profile' : 'email public_profile',
    );
    let authorizationUrl = url.toString();
    if (identityAccessToken) {
      url.searchParams.set('skip_http_redirect', 'true');
      const result = await this.request(url, { method: 'GET', headers: { apikey: this.publishableKey,
        Authorization: `Bearer ${identityAccessToken}` } });
      let target: URL;
      try { if (!object(result) || typeof result.url !== 'string' || result.url.length > 16384) throw new Error(); target = new URL(result.url); }
      catch { throw invalid(); }
      const providerOrigin = provider === 'google' ? 'https://accounts.google.com' : 'https://www.facebook.com';
      if (target.origin !== providerOrigin || target.username || target.password || target.hash ||
        target.searchParams.getAll('redirect_uri').length !== 1 ||
        target.searchParams.get('redirect_uri') !== `${this.authOrigin}/auth/v1/callback`) throw invalid();
      authorizationUrl = target.toString();
    }
    return {
      authorizationUrl,
      codeVerifier,
      redirectTo: redirect.toString(),
    };
  }

  /** Call only after durable flow nonce/TTL/one-use checks. Code verifier must come from that server flow. */
  async verifyGoogleCode(
    code: string,
    serverCodeVerifier: string,
    expectedAuthUserId?: string,
  ): Promise<VerifiedGoogleIdentity> {
    return this.verifyCode(
      'google',
      code,
      serverCodeVerifier,
      expectedAuthUserId,
    ) as Promise<VerifiedGoogleIdentity>;
  }
  async verifyFacebookCode(
    code: string,
    serverCodeVerifier: string,
    expectedAuthUserId?: string,
  ): Promise<VerifiedFacebookIdentity> {
    return this.verifyCode(
      'facebook',
      code,
      serverCodeVerifier,
      expectedAuthUserId,
    ) as Promise<VerifiedFacebookIdentity>;
  }
  private async verifyCode(
    provider: Provider,
    code: string,
    serverCodeVerifier: string,
    expectedAuthUserId?: string,
  ): Promise<VerifiedGoogleIdentity | VerifiedFacebookIdentity> {
    if (
      typeof code !== 'string' ||
      !/^[A-Za-z0-9_.-]{8,4096}$/.test(code) ||
      !/^[A-Za-z0-9_-]{43}$/.test(serverCodeVerifier) ||
      (expectedAuthUserId !== undefined && !uuid.test(expectedAuthUserId))
    )
      throw invalid();
    await this.assertProviderReady(provider);
    const payload = await this.request(
      new URL('/auth/v1/token?grant_type=pkce', this.authOrigin),
      {
        method: 'POST',
        headers: {
          apikey: this.publishableKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          auth_code: code,
          code_verifier: serverCodeVerifier,
        }),
      },
    );
    if (
      !object(payload) ||
      typeof payload.access_token !== 'string' ||
      payload.access_token.length > 8192
    )
      throw invalid();
    const accessToken = payload.access_token;
    let identity:
      Awaited<ReturnType<SupabaseJwtVerifier['verifyAccessToken']>> | undefined;
    let proof: VerifiedGoogleIdentity | VerifiedFacebookIdentity | undefined,
      failure: unknown;
    try {
      identity = await this.verifier.verifyAccessToken(accessToken);
      await this.validity.assertRegisteredSession(identity);
      if (
        !object(payload.user) ||
        payload.user.id !== identity.authUserId ||
        (expectedAuthUserId && identity.authUserId !== expectedAuthUserId) ||
        typeof payload.provider_token !== 'string' ||
        payload.provider_token.length < 1 ||
        payload.provider_token.length > 8192
      )
        throw invalid();
      // Fresh token from the server-side PKCE exchange proves the provider actually used;
      // linked identities and client-supplied provider labels cannot establish that proof.
      const subject =
        provider === 'google'
          ? await this.googleSubject(payload.provider_token)
          : await this.facebookSubject(payload.provider_token);
      const matches = Array.isArray(payload.user.identities)
        ? payload.user.identities.filter(
            (entry: unknown) =>
              object(entry) &&
              entry.provider === provider &&
              entry.user_id === identity!.authUserId &&
              entry.id === subject &&
              typeof entry.identity_id === 'string' &&
              uuid.test(entry.identity_id),
          )
        : [];
      if (matches.length !== 1) throw invalid();
      proof = {
        authUserId: identity.authUserId,
        method: provider,
        providerIdentityId: matches[0].identity_id as string,
        providerSubject: subject,
      };
    } catch (error) {
      failure = error;
    }
    // Retire the identity-only session BEFORE a caller can issue an account-bound session.
    // A cleanup failure must never hide the original provider verification failure.
    let localConfirmed = false, cleanupConfirmed = false;
    try { if (identity) { await this.revocations.revokeSession(identity); localConfirmed = true; } }
    catch { /* Upstream cleanup must still run if durable local cleanup is uncertain. */ }
    try { cleanupConfirmed = (await this.sessions.revokeSessionWithOutcome(accessToken)).status === 'confirmed' && localConfirmed; }
    catch { /* Return a stable, secret-free result below. */ }
    if (failure && cleanupConfirmed) throw failure;
    if (!cleanupConfirmed || !proof)
      throw new ServiceUnavailableException({
        code: 'AUTH_PROVIDER_CLEANUP_UNCONFIRMED',
        message: 'Provider session cleanup could not be confirmed',
      }, failure ? { cause: failure } : undefined);
    return proof;
  }

  private async googleSubject(token: string): Promise<string> {
    const google = await this.request(
      new URL('https://openidconnect.googleapis.com/v1/userinfo'),
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (
      !object(google) ||
      typeof google.sub !== 'string' ||
      !/^[0-9]{1,255}$/.test(google.sub) ||
      google.email_verified !== true
    )
      throw invalid();
    return google.sub;
  }
  private async facebookSubject(token: string): Promise<string> {
    if (!this.facebookAppId || !this.facebookAppSecret) throw unconfigured();
    const debugUrl = new URL('https://graph.facebook.com/debug_token');
    // Meta's introspection protocol requires input_token in the query; request() never logs URLs.
    debugUrl.searchParams.set('input_token', token);
    const debug = await this.request(debugUrl, {
      headers: {
        Authorization: `Bearer ${this.facebookAppId}|${this.facebookAppSecret}`,
      },
    });
    const data = object(debug) && object(debug.data) ? debug.data : null;
    const now = Math.floor(Date.now() / 1000);
    if (
      !data ||
      data.is_valid !== true ||
      data.type !== 'USER' ||
      data.app_id !== this.facebookAppId ||
      typeof data.user_id !== 'string' ||
      !/^[0-9]{1,255}$/.test(data.user_id) ||
      !Number.isSafeInteger(data.expires_at) ||
      (data.expires_at as number) <= now ||
      (data.data_access_expires_at !== undefined &&
        data.data_access_expires_at !== 0 &&
        (!Number.isSafeInteger(data.data_access_expires_at) ||
          (data.data_access_expires_at as number) <= now))
    )
      throw invalid();
    const meUrl = new URL('https://graph.facebook.com/me');
    meUrl.searchParams.set('fields', 'id');
    meUrl.searchParams.set(
      'appsecret_proof',
      createHmac('sha256', this.facebookAppSecret).update(token).digest('hex'),
    );
    const user = await this.request(meUrl, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!object(user) || user.id !== data.user_id) throw invalid();
    return data.user_id;
  }
  private async assertProviderReady(provider: Provider) {
    if (
      provider === 'facebook' &&
      (!/^[1-9][0-9]{5,30}$/.test(this.facebookAppId ?? '') ||
        !/^[a-fA-F0-9]{32}$/.test(this.facebookAppSecret ?? ''))
    )
      throw unconfigured();
    const settings = await this.request(
      new URL('/auth/v1/settings', this.authOrigin),
      { headers: { apikey: this.publishableKey } },
    );
    if (
      !object(settings) ||
      !object(settings.external) ||
      settings.external[provider] !== true
    )
      throw unconfigured();
  }
  private async request(url: URL, init: RequestInit): Promise<unknown> {
    let response: Response;
    try {
      response = await fetch(url, {
        ...init,
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      throw new ServiceUnavailableException({
        code: 'AUTH_PROVIDER_UNAVAILABLE',
        message: 'Authentication provider unavailable',
      });
    }
    if ([400, 401, 403, 422].includes(response.status)) {
      await response.body?.cancel();
      throw invalid();
    }
    if (response.status === 429) {
      await response.body?.cancel();
      throw new HttpException(
        {
          code: 'AUTH_RATE_LIMITED',
          message: 'Too many authentication requests',
        },
        429,
      );
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new ServiceUnavailableException({
        code: 'AUTH_PROVIDER_UNAVAILABLE',
        message: 'Authentication provider unavailable',
      });
    }
    // Bound upstream data before JSON parsing; never include upstream bodies/URLs in errors or logs.
    const reader = response.body?.getReader();
    if (!reader)
      throw new BadGatewayException({
        code: 'AUTH_PROVIDER_RESPONSE_INVALID',
        message: 'Invalid authentication provider response',
      });
    const parts: Uint8Array[] = [];
    let total = 0;
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        total += chunk.value.byteLength;
        if (total > 65536) {
          await reader.cancel();
          throw new Error();
        }
        parts.push(chunk.value);
      }
      return JSON.parse(Buffer.concat(parts).toString('utf8')) as unknown;
    } catch {
      throw new BadGatewayException({
        code: 'AUTH_PROVIDER_RESPONSE_INVALID',
        message: 'Invalid authentication provider response',
      });
    } finally {
      reader.releaseLock();
    }
  }
}
