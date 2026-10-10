import {
  BadGatewayException,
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

type GrantType = 'password' | 'refresh_token';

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

  async signOut(accessToken: string): Promise<void> {
    if (!accessToken) throw new UnauthorizedException('Invalid session');
    const response = await this.post('logout?scope=local', undefined, accessToken);
    this.assertSuccess(response);
  }

  // Idempotent sign-out. If access JWT expired, refresh once to obtain a
  // valid token for Supabase's session revocation endpoint.
  async revokeSession(
    accessToken?: string,
    refreshToken?: string,
  ): Promise<void> {
    if (accessToken) {
      try {
        await this.signOut(accessToken);
        return;
      } catch (error) {
        if (!(error instanceof UnauthorizedException)) throw error;
      }
    }

    if (!refreshToken) return;
    let rotated: AuthSessionTokens;
    try {
      rotated = await this.refreshSession(refreshToken);
    } catch (error) {
      if (error instanceof UnauthorizedException) return;
      throw error;
    }
    // Once refresh succeeded, do not silently hide a failed revocation.
    await this.signOut(rotated.accessToken);
  }

  private async exchange(
    grant: GrantType,
    body: Record<string, string>,
  ): Promise<AuthSessionTokens> {
    const response = await this.post(`token?grant_type=${grant}`, body);
    this.assertSuccess(response);

    let data: unknown;
    try {
      data = await response.json();
    } catch {
      throw new BadGatewayException('Invalid authentication response');
    }
    if (!data || typeof data !== 'object') {
      throw new BadGatewayException('Invalid authentication response');
    }
    const result = data as Record<string, unknown>;
    if (
      typeof result.access_token !== 'string' ||
      !result.access_token ||
      typeof result.refresh_token !== 'string' ||
      !result.refresh_token ||
      typeof result.expires_in !== 'number' ||
      !Number.isFinite(result.expires_in) ||
      result.expires_in <= 0
    ) {
      throw new BadGatewayException('Invalid authentication response');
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
  ): Promise<Response> {
    try {
      return await fetch(new URL(endpoint, this.authUrl), {
        method: 'POST',
        headers: {
          apikey: this.apiKey,
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new ServiceUnavailableException('Authentication service unavailable');
    }
  }

  private assertSuccess(response: Response): void {
    if (response.ok) return;
    if (response.status === 429) {
      throw new HttpException('Too many authentication requests', 429);
    }
    if ([400, 401, 403, 422].includes(response.status)) {
      throw new UnauthorizedException('Authentication failed');
    }
    throw new ServiceUnavailableException('Authentication service unavailable');
  }
}
