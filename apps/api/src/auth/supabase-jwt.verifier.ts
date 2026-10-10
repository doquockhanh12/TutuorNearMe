
import {
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createRemoteJWKSet,
  jwtVerify,
} from 'jose';

export interface VerifiedSupabaseToken {
  authUserId: string;
  sessionId: string;
  expiresAt: number;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

@Injectable()
export class SupabaseJwtVerifier {
  private readonly issuer: string;
  private readonly jwks: ReturnType<
    typeof createRemoteJWKSet
  >;

  constructor(config: ConfigService) {
    const rawUrl =
      config.getOrThrow<string>('SUPABASE_URL');

    const url = new URL(rawUrl);

    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== '/'
    ) {
      throw new Error(
        'SUPABASE_URL must be a valid HTTPS origin',
      );
    }

    this.issuer = `${url.origin}/auth/v1`;

    this.jwks = createRemoteJWKSet(
      new URL(
        `${this.issuer}/.well-known/jwks.json`,
      ),
      {
        timeoutDuration: 5000,
        cooldownDuration: 30000,
        cacheMaxAge: 600000,
      },
    );
  }

  async verifyAccessToken(
    token: string,
  ): Promise<VerifiedSupabaseToken> {
    if (
      typeof token !== 'string' ||
      !token ||
      token.length > 8192
    ) {
      throw new UnauthorizedException(
        'Invalid or expired session',
      );
    }

    try {
      const { payload } = await jwtVerify(
        token,
        this.jwks,
        {
          issuer: this.issuer,
          audience: 'authenticated',
          algorithms: ['ES256', 'RS256'],
          requiredClaims: [
            'sub',
            'exp',
            'iat',
            'role',
            'session_id',
          ],
          clockTolerance: 5,
        },
      );

      const authUserId = payload.sub;
      const sessionId = payload.session_id;
      const expiresAt = payload.exp;

      if (
        payload.role !== 'authenticated' ||
        typeof authUserId !== 'string' ||
        !UUID_PATTERN.test(authUserId) ||
        typeof sessionId !== 'string' ||
        !UUID_PATTERN.test(sessionId) ||
        typeof expiresAt !== 'number'
      ) {
        throw new Error('Invalid token claims');
      }

      return {
        authUserId,
        sessionId,
        expiresAt,
      };
    } catch {
      throw new UnauthorizedException(
        'Invalid or expired session',
      );
    }
  }
}
