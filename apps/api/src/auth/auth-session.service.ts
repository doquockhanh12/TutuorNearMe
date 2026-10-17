import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface AuthSessionTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export type UpstreamRevocationOutcome =
  | { status: 'confirmed' }
  | { status: 'not_confirmed'; reason: 'missing_credentials' | 'credentials_rejected' };

type GrantType = 'password' | 'refresh_token';
export interface ConfirmedAuthUser {
  id: string;
  email: string | null;
  emailConfirmedAt: string | null;
}
function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

@Injectable()
export class AuthSessionService {
  private readonly authUrl: string;
  private readonly apiKey: string;

  constructor(config: ConfigService) {
    const url = new URL(config.getOrThrow<string>('SUPABASE_URL'));
    if (url.protocol !== 'https:' || url.href !== `${url.origin}/`) {
      throw new Error('Invalid SUPABASE_URL');
    }
    this.authUrl = `${url.origin}/auth/v1/`;
    this.apiKey = config.getOrThrow<string>('SUPABASE_PUBLISHABLE_KEY');
  }

  signInWithPassword(email: string, password: string): Promise<AuthSessionTokens> {
    return this.exchange('password', { email, password });
  }

  refreshSession(refreshToken: string): Promise<AuthSessionTokens> {
    if (!refreshToken) throw new UnauthorizedException('Invalid session');
    return this.exchange('refresh_token', { refresh_token: refreshToken });
  }

  async sendRecovery(email: string, redirectTo: string): Promise<void> {
    let response: Response;
    try {
      response = await this.post(`recover?redirect_to=${encodeURIComponent(redirectTo)}`, { email }, undefined, 'POST', 30_000);
    } catch (error) {
      if (!(error instanceof ServiceUnavailableException)) throw error;
      const detail = error.getResponse();
      const timedOut = isObject(detail) && detail.code === 'AUTH_UPSTREAM_TIMEOUT';
      throw new ServiceUnavailableException({ code: timedOut ? 'AUTH_RECOVERY_OUTCOME_UNKNOWN' : 'AUTH_RECOVERY_AUTH_UNAVAILABLE',
        message: 'Recovery delivery could not be confirmed' }, { cause: error });
    }
    // Provider email cooldowns must not become an account-existence oracle.
    if (response.status === 429) return;
    if (!response.ok) throw new ServiceUnavailableException({ code: 'AUTH_RECOVERY_DELIVERY_UNAVAILABLE',
      upstreamStatus: response.status, message: 'Password recovery unavailable' });
  }

  async verifyEmailToken(tokenHash: string, type: 'recovery' | 'email'): Promise<AuthSessionTokens> {
    const response = await this.post('verify', { token_hash: tokenHash, type });
    if ([400, 401, 403, 422].includes(response.status)) throw new UnauthorizedException({
      code: 'AUTH_RECOVERY_LINK_INVALID', message: 'Invalid or expired verification link' });
    this.assertSuccess(response);
    return this.parseTokens(response);
  }

  async getUser(accessToken: string): Promise<ConfirmedAuthUser> {
    return this.parseUser(await this.post('user', undefined, accessToken, 'GET'));
  }

  async updatePassword(accessToken: string, password: string, currentPassword?: string): Promise<ConfirmedAuthUser> {
    const response = await this.post('user', { password, ...(currentPassword ? { current_password: currentPassword } : {}) }, accessToken, 'PUT');
    if ([400, 422].includes(response.status)) {
      let failure: unknown;
      try { failure = await response.clone().json(); } catch { throw new BadGatewayException({ code: 'AUTH_UPSTREAM_RESPONSE_INVALID', message: 'Invalid authentication response' }); }
      const code = isObject(failure) ? failure.error_code ?? failure.code : undefined;
      if (['weak_password', 'same_password', 'validation_failed'].includes(String(code))) {
        throw new BadRequestException({ code: 'INVALID_NEW_PASSWORD', message: 'New password does not meet the password requirements' });
      }
    }
    return this.parseUser(response);
  }

  private async parseUser(response: Response): Promise<ConfirmedAuthUser> {
    this.assertSuccess(response);
    let user: unknown;
    try { user = await response.json(); } catch { throw new BadGatewayException({ code: 'AUTH_UPSTREAM_RESPONSE_INVALID', message: 'Invalid authentication response' }); }
    if (!isObject(user) || typeof user.id !== 'string' ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(user.id) ||
      user.aud !== 'authenticated' || user.is_anonymous !== false ||
      (user.email !== null && user.email !== undefined && typeof user.email !== 'string') ||
      (user.email_confirmed_at !== null && user.email_confirmed_at !== undefined &&
        (typeof user.email_confirmed_at !== 'string' || !Number.isFinite(Date.parse(user.email_confirmed_at))))) {
      throw new BadGatewayException({ code: 'AUTH_UPSTREAM_RESPONSE_INVALID', message: 'Invalid authentication response' });
    }
    return { id: user.id.toLowerCase(), email: typeof user.email === 'string' && user.email ? user.email : null,
      emailConfirmedAt: typeof user.email_confirmed_at === 'string' ? user.email_confirmed_at : null };
  }

  async signOut(accessToken: string): Promise<void> {
    if (!accessToken) throw new UnauthorizedException('Invalid session');
    const response = await this.post('logout?scope=local', undefined, accessToken);
    this.assertSuccess(response);
    if (response.status !== 204) throw new BadGatewayException('Unconfirmed authentication revocation response');
  }

  // Idempotent sign-out. If access JWT expired, refresh once to obtain a
  // valid token for Supabase's session revocation endpoint.
  async revokeSession(
    accessToken?: string,
    refreshToken?: string,
  ): Promise<void> {
    // Preserve the existing logout API; integration must inspect the explicit outcome below.
    await this.revokeSessionWithOutcome(accessToken, refreshToken);
  }

  /** Legacy refresh fallback is optional; AUTH-02 passes only accessToken after local commit. */
  async revokeSessionWithOutcome(
    accessToken?: string,
    refreshToken?: string,
  ): Promise<UpstreamRevocationOutcome> {
    if (accessToken) {
      try {
        await this.signOut(accessToken);
        return { status: 'confirmed' };
      } catch (error) {
        if (!(error instanceof UnauthorizedException)) throw error;
      }
    }

    if (!refreshToken) {
      return { status: 'not_confirmed', reason: accessToken ? 'credentials_rejected' : 'missing_credentials' };
    }
    let rotated: AuthSessionTokens;
    try {
      rotated = await this.refreshSession(refreshToken);
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        return { status: 'not_confirmed', reason: 'credentials_rejected' };
      }
      throw error;
    }
    // Once refresh succeeded, do not silently hide a failed revocation.
    await this.signOut(rotated.accessToken);
    return { status: 'confirmed' };
  }

  private async exchange(
    grant: GrantType,
    body: Record<string, string>,
  ): Promise<AuthSessionTokens> {
    const response = await this.post(`token?grant_type=${grant}`, body);
    if ([400, 401, 403, 422].includes(response.status)) {
      // Do not distinguish a missing account from a wrong password or unconfirmed email.
      throw new UnauthorizedException({ code: grant === 'refresh_token' ? 'AUTH_SESSION_INVALID'
        : 'AUTH_INVALID_CREDENTIALS', message: 'Authentication failed' });
    }
    this.assertSuccess(response);
    return this.parseTokens(response);
  }

  private async parseTokens(response: Response): Promise<AuthSessionTokens> {
    let data: unknown;
    try {
      data = await response.json();
    } catch {
      throw new BadGatewayException({ code: 'AUTH_UPSTREAM_RESPONSE_INVALID', message: 'Invalid authentication response' });
    }
    if (!isObject(data)) {
      throw new BadGatewayException({ code: 'AUTH_UPSTREAM_RESPONSE_INVALID', message: 'Invalid authentication response' });
    }
    const result = data;
    if (
      typeof result.access_token !== 'string' ||
      !result.access_token ||
      typeof result.refresh_token !== 'string' ||
      !result.refresh_token ||
      typeof result.expires_in !== 'number' ||
      !Number.isFinite(result.expires_in) ||
      result.expires_in <= 0
    ) {
      throw new BadGatewayException({ code: 'AUTH_UPSTREAM_RESPONSE_INVALID', message: 'Invalid authentication response' });
    }
    return {
      accessToken: result.access_token,
      refreshToken: result.refresh_token,
      expiresIn: result.expires_in,
    };
  }

  private async post(
    endpoint: string,
    body?: Record<string, string>,
    accessToken?: string,
    method: 'POST' | 'GET' | 'PUT' = 'POST',
    timeoutMs = 8000,
  ): Promise<Response> {
    try {
      return await fetch(new URL(endpoint, this.authUrl), {
        method,
        headers: {
          apikey: this.apiKey,
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const timedOut = error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name);
      throw new ServiceUnavailableException({ code: timedOut ? 'AUTH_UPSTREAM_TIMEOUT' : 'AUTH_UPSTREAM_NETWORK_ERROR',
        message: 'Authentication service unavailable' }, { cause: error });
    }
  }

  private assertSuccess(response: Response): void {
    if (response.ok) return;
    if (response.status === 409) {
      throw new ConflictException({ code: 'AUTH_CONFLICT', message: 'Authentication request conflicted; retry' });
    }
    if (response.status === 429) {
      throw new HttpException('Too many authentication requests', 429);
    }
    if ([400, 401, 403, 422].includes(response.status)) {
      throw new UnauthorizedException('Authentication failed');
    }
    throw new ServiceUnavailableException({ code: 'AUTH_UPSTREAM_UNAVAILABLE', upstreamStatus: response.status, message: 'Authentication service unavailable' });
  }
}
