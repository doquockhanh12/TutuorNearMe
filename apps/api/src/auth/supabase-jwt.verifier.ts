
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

// Allow a small clock difference between
// Supabase Auth and the NestJS API server.
const CLOCK_TOLERANCE_SECONDS = 5;

const MAX_TOKEN_LENGTH = 8192;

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
      token.length > MAX_TOKEN_LENGTH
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
          clockTolerance:
            CLOCK_TOLERANCE_SECONDS,
        },
      );

      const authUserId = payload.sub;
      const sessionId = payload.session_id;
      const expiresAt = payload.exp;
      const issuedAt = payload.iat;

      if (
        payload.role !== 'authenticated' ||
        typeof authUserId !== 'string' ||
        !UUID_PATTERN.test(authUserId) ||
        typeof sessionId !== 'string' ||
        !UUID_PATTERN.test(sessionId) ||
        typeof expiresAt !== 'number' ||
        !Number.isSafeInteger(expiresAt) ||
        typeof issuedAt !== 'number' ||
        !Number.isSafeInteger(issuedAt)
      ) {
        throw new Error('Invalid token claims');
      }

      const now = Math.floor(
        Date.now() / 1000,
      );

      // A JWT must not claim to have been issued
      // too far in the future.
      //
      // JOSE validates the required iat claim,
      // but the future-iat policy is enforced here.
      if (
        issuedAt >
        now + CLOCK_TOLERANCE_SECONDS
      ) {
        throw new Error(
          'Token issued in the future',
        );
      }

      return {
        authUserId,
        sessionId,
        expiresAt,
      };
    } catch {
      // Do not expose JWT validation details
      // or cryptographic errors to clients.
      throw new UnauthorizedException(
        'Invalid or expired session',
      );
    }
  }
}
