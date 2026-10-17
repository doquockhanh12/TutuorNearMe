
import {
  UnauthorizedException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createLocalJWKSet,
  errors,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type JWTPayload,
} from 'jose';
import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import {
  SupabaseJwtVerifier,
} from '../src/auth/supabase-jwt.verifier.js';

const jwksState = vi.hoisted(() => ({
  resolver: undefined as
    | ReturnType<
        typeof import('jose').createLocalJWKSet
      >
    | undefined,
}));

/**
 * Preserve the actual JOSE cryptography.
 *
 * Only replace remote JWKS retrieval with a
 * local public-key resolver.
 */
vi.mock('jose', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('jose')>();

  return {
    ...actual,

    createRemoteJWKSet: vi.fn(() => {
      if (!jwksState.resolver) {
        throw new Error(
          'Test JWKS has not been initialized',
        );
      }

      return jwksState.resolver;
    }),
  };
});

const SUPABASE_URL =
  'https://test-project.supabase.co';

const ISSUER =
  `${SUPABASE_URL}/auth/v1`;

const AUTH_USER_ID =
  '11111111-1111-4111-8111-111111111111';

const SESSION_ID =
  '22222222-2222-4222-8222-222222222222';

const KEY_ID = 'test-es256-key';

type SigningKey = Awaited<
  ReturnType<typeof generateKeyPair>
>['privateKey'];

let signingKey: SigningKey;
let verifier: SupabaseJwtVerifier;

function configuration(
  url = SUPABASE_URL,
): ConfigService {
  return {
    getOrThrow: (key: string) => {
      if (key === 'SUPABASE_URL') {
        return url;
      }

      throw new Error(
        `Unexpected configuration key: ${key}`,
      );
    },
  } as unknown as ConfigService;
}

function defaultClaims(): JWTPayload {
  const now =
    Math.floor(Date.now() / 1000);

  return {
    sub: AUTH_USER_ID,
    iss: ISSUER,
    aud: 'authenticated',
    role: 'authenticated',
    session_id: SESSION_ID,
    iat: now,
    exp: now + 300,
  };
}

/**
 * Sign an actual JWT using a test-only
 * private ES256 key.
 */
async function signToken(
  claims: JWTPayload = defaultClaims(),
  key: SigningKey = signingKey,
): Promise<string> {
  return new SignJWT(claims)
    .setProtectedHeader({
      alg: 'ES256',
      kid: KEY_ID,
      typ: 'JWT',
    })
    .sign(key);
}

async function expectRejected(
  token: string,
): Promise<void> {
  await expect(
    verifier.verifyAccessToken(token),
  ).rejects.toBeInstanceOf(
    UnauthorizedException,
  );
}

describe(
  'SupabaseJwtVerifier cryptographic verification',
  () => {
    beforeEach(async () => {
      const pair =
        await generateKeyPair('ES256', {
          extractable: true,
        });

      signingKey = pair.privateKey;

      const publicJwk =
        await exportJWK(pair.publicKey);

      jwksState.resolver = createLocalJWKSet({
        keys: [
          {
            ...publicJwk,
            kid: KEY_ID,
            alg: 'ES256',
            use: 'sig',
          },
        ],
      });

      verifier = new SupabaseJwtVerifier(
        configuration(),
      );
    });

    it(
      'accepts a correctly signed Supabase access JWT',
      async () => {
        const token = await signToken();

        const result =
          await verifier.verifyAccessToken(
            token,
          );

        expect(result).toEqual({
          authUserId: AUTH_USER_ID,
          sessionId: SESSION_ID,
          expiresAt:
            expect.any(Number),
        });
      },
    );

    it('requires a signed recovery method when validating a recovery link', async () => {
      const claims = defaultClaims();
      await expect(verifier.verifyAccessToken(await signToken(claims), true)).rejects.toBeInstanceOf(UnauthorizedException);
      await expect(verifier.verifyAccessToken(await signToken({ ...claims,
        amr: [{ method: 'password', timestamp: claims.iat }] }), true)).rejects.toBeInstanceOf(UnauthorizedException);
      await expect(verifier.verifyAccessToken(await signToken({ ...claims,
        amr: [{ method: 'recovery', timestamp: claims.iat }] }), true)).resolves.toMatchObject({ authUserId: AUTH_USER_ID });
    });

    it.each([new errors.JWKSTimeout(), new TypeError('fetch failed private-canary'), new errors.JWKSInvalid('private-canary')])(
      'fails closed on JWKS availability errors without declaring the session invalid', async failure => {
        jwksState.resolver = (async () => { throw failure; }) as unknown as typeof jwksState.resolver;
        const unavailable = new SupabaseJwtVerifier(configuration());
        const error = await unavailable.verifyAccessToken(await signToken()).catch(error => error);
        expect(error).toBeInstanceOf(ServiceUnavailableException);
        expect(JSON.stringify(error.getResponse())).not.toContain('canary');
      },
    );

    it(
      'rejects a signature from an untrusted key',
      async () => {
        const attackerKey =
          await generateKeyPair('ES256');

        const token = await signToken(
          defaultClaims(),
          attackerKey.privateKey,
        );

        await expectRejected(token);
      },
    );

    it(
      'rejects modified JWT payload without resigning',
      async () => {
        const original =
          await signToken();

        const parts = original.split('.');

        const modifiedPayload = {
          ...defaultClaims(),
          role: 'admin',
        };

        parts[1] = Buffer.from(
          JSON.stringify(modifiedPayload),
        ).toString('base64url');

        await expectRejected(
          parts.join('.'),
        );
      },
    );

    it(
      'rejects an incorrect issuer',
      async () => {
        const token = await signToken({
          ...defaultClaims(),
          iss:
            'https://another-project.supabase.co/auth/v1',
        });

        await expectRejected(token);
      },
    );

    it(
      'rejects an incorrect audience',
      async () => {
        const token = await signToken({
          ...defaultClaims(),
          aud: 'service_role',
        });

        await expectRejected(token);
      },
    );

    it(
      'rejects an expired access token',
      async () => {
        const now =
          Math.floor(Date.now() / 1000);

        const token = await signToken({
          ...defaultClaims(),
          iat: now - 600,
          exp: now - 30,
        });

        await expectRejected(token);
      },
    );

    it(
      'rejects a token issued too far in the future',
      async () => {
        const now =
          Math.floor(Date.now() / 1000);

        const token = await signToken({
          ...defaultClaims(),
          iat: now + 120,
          exp: now + 600,
        });

        await expectRejected(token);
      },
    );

    it(
      'rejects a missing expiration claim',
      async () => {
        const {
          exp: _expiration,
          ...claims
        } = defaultClaims();

        const token =
          await signToken(claims);

        await expectRejected(token);
      },
    );

    it(
      'rejects a missing issued-at claim',
      async () => {
        const {
          iat: _issuedAt,
          ...claims
        } = defaultClaims();

        const token =
          await signToken(claims);

        await expectRejected(token);
      },
    );

    it(
      'rejects a missing session ID',
      async () => {
        const {
          session_id: _sessionId,
          ...claims
        } = defaultClaims();

        const token =
          await signToken(claims);

        await expectRejected(token);
      },
    );

    it(
      'rejects an invalid session ID',
      async () => {
        const token = await signToken({
          ...defaultClaims(),
          session_id: 'invalid-session',
        });

        await expectRejected(token);
      },
    );

    it(
      'rejects an invalid subject',
      async () => {
        const token = await signToken({
          ...defaultClaims(),
          sub: 'not-a-uuid',
        });

        await expectRejected(token);
      },
    );

    it(
      'rejects a non-authenticated role',
      async () => {
        const token = await signToken({
          ...defaultClaims(),
          role: 'service_role',
        });

        await expectRejected(token);
      },
    );

    it(
      'rejects missing role',
      async () => {
        const {
          role: _role,
          ...claims
        } = defaultClaims();

        const token =
          await signToken(claims);

        await expectRejected(token);
      },
    );

    it(
      'rejects unsigned JWTs',
      async () => {
        const header = Buffer.from(
          JSON.stringify({
            alg: 'none',
            typ: 'JWT',
          }),
        ).toString('base64url');

        const payload = Buffer.from(
          JSON.stringify(defaultClaims()),
        ).toString('base64url');

        await expectRejected(
          `${header}.${payload}.`,
        );
      },
    );

    it(
      'rejects empty and malformed tokens',
      async () => {
        for (const token of [
          '',
          'invalid',
          'a.b.c',
          'x'.repeat(8193),
        ]) {
          await expectRejected(token);
        }
      },
    );
    it('rejects anonymous identities and impossible token lifetimes even with a valid signature', async () => {
      await expectRejected(await signToken({ ...defaultClaims(), is_anonymous: true }));
      const claims = defaultClaims();
      await expectRejected(await signToken({ ...claims, iat: claims.exp }));
      await expectRejected(await signToken({ ...claims, iat: -1 }));
    });

    it(
      'rejects insecure or malformed Supabase URLs',
      () => {
        for (const url of [
          'http://example.supabase.co',
          'https://example.supabase.co/path',
          'https://example.supabase.co/?x=1',
          'https://user:pass@example.supabase.co',
        ]) {
          expect(
            () =>
              new SupabaseJwtVerifier(
                configuration(url),
              ),
          ).toThrow();
        }
      },
    );
  },
);
