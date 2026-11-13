import { hkdfSync } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';

const issuer = 'tutornearme:account-v5';
const audience = 'tnm-api';
const type = 'tnm-account+jwt';
const maximumLifetimeSeconds = 900;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const revision = /^(?:0|[1-9][0-9]{0,18})$/;
const methods = [
  'email_password',
  'phone_password',
  'google',
  'facebook',
] as const;
const claimNames = new Set([
  'v',
  'uid',
  'aid',
  'sid',
  'gid',
  'cr',
  'gr',
  'ctx',
  'method',
  'sub',
  'iss',
  'aud',
  'iat',
  'exp',
]);

export type AccountLoginMethod = (typeof methods)[number];
export interface AppSessionClaims {
  authUserId: string;
  accountId: string;
  sessionId: string;
  grantId: string;
  loginMethod: AccountLoginMethod;
  credentialRevision: string;
  grantRevision: string;
  context: string;
}
export interface VerifiedAppSession extends AppSessionClaims {
  issuedAt: number;
  expiresAt: number;
}
export type AuthV5KeyPurpose =
  | 'account-access-token'
  | 'account-rotation-receipt'
  | 'account-identity-flow'
  | 'account-password-operation';

export class AppSessionTokenError extends Error {
  readonly code = 'AUTH_SESSION_INVALID';
  constructor() {
    super('Invalid or expired account session');
    this.name = 'AppSessionTokenError';
  }
}

/** Domain-separated server-only keys; never reuse the CSRF root directly as a JWT or receipt key. */
export function deriveAuthV5Key(
  encodedRoot: string,
  purpose: AuthV5KeyPurpose,
): Uint8Array {
  if (
    typeof encodedRoot !== 'string' ||
    encodedRoot.length !== 43 ||
    !/^[A-Za-z0-9_-]{43}$/.test(encodedRoot) ||
    ![
      'account-access-token',
      'account-rotation-receipt',
      'account-identity-flow',
      'account-password-operation',
    ].includes(purpose)
  ) {
    throw new TypeError('Invalid authentication key configuration');
  }
  const root = Buffer.from(encodedRoot, 'base64url');
  if (root.length !== 32 || root.toString('base64url') !== encodedRoot) {
    throw new TypeError('Invalid authentication key configuration');
  }
  try {
    return new Uint8Array(
      hkdfSync(
        'sha256',
        root,
        Buffer.from('tutornearme.auth.v5'),
        Buffer.from(purpose),
        32,
      ),
    );
  } finally {
    root.fill(0);
  }
}

function validRevision(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    revision.test(value) &&
    BigInt(value) <= 9223372036854775807n
  );
}
function validClaims(value: AppSessionClaims): boolean {
  return (
    value !== null &&
    typeof value === 'object' &&
    [
      value.authUserId,
      value.accountId,
      value.sessionId,
      value.grantId,
      value.context,
    ].every((id) => typeof id === 'string' && uuid.test(id)) &&
    methods.includes(value.loginMethod) &&
    validRevision(value.credentialRevision) &&
    validRevision(value.grantRevision)
  );
}

/** Verifies cryptographic context only. Every request must still revalidate the live DB binding and grant. */
export class AppSessionTokenCodec {
  private readonly key: Uint8Array;
  constructor(rootSecretBase64url: string) {
    this.key = deriveAuthV5Key(rootSecretBase64url, 'account-access-token');
  }
  async issue(
    claims: AppSessionClaims,
    ttlSeconds = maximumLifetimeSeconds,
  ): Promise<string> {
    if (
      !validClaims(claims) ||
      !Number.isSafeInteger(ttlSeconds) ||
      ttlSeconds < 1 ||
      ttlSeconds > maximumLifetimeSeconds
    ) {
      throw new TypeError('Invalid account session claims');
    }
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({
      v: 5,
      uid: claims.authUserId,
      aid: claims.accountId,
      sid: claims.sessionId,
      gid: claims.grantId,
      cr: claims.credentialRevision,
      gr: claims.grantRevision,
      ctx: claims.context,
      method: claims.loginMethod,
    })
      .setProtectedHeader({ alg: 'HS256', typ: type })
      .setIssuer(issuer)
      .setAudience(audience)
      .setSubject(claims.accountId)
      .setIssuedAt(now)
      .setExpirationTime(now + ttlSeconds)
      .sign(this.key);
  }
  async verify(token: string): Promise<VerifiedAppSession> {
    if (
      typeof token !== 'string' ||
      token.length < 1 ||
      token.length > 4096 ||
      token.split('.').length !== 3
    ) {
      throw new AppSessionTokenError();
    }
    try {
      const { payload, protectedHeader } = await jwtVerify(token, this.key, {
        issuer,
        audience,
        algorithms: ['HS256'],
        typ: type,
        requiredClaims: [...claimNames],
        maxTokenAge: maximumLifetimeSeconds,
        clockTolerance: 0,
      });
      const claims: AppSessionClaims = {
        authUserId: payload.uid as string,
        accountId: payload.aid as string,
        sessionId: payload.sid as string,
        grantId: payload.gid as string,
        loginMethod: payload.method as AccountLoginMethod,
        credentialRevision: payload.cr as string,
        grantRevision: payload.gr as string,
        context: payload.ctx as string,
      };
      const now = Math.floor(Date.now() / 1000);
      if (
        payload.v !== 5 ||
        payload.iss !== issuer ||
        payload.aud !== audience ||
        payload.sub !== claims.accountId ||
        Object.keys(payload).some((key) => !claimNames.has(key)) ||
        Object.keys(protectedHeader).some(
          (key) => !['alg', 'typ'].includes(key),
        ) ||
        !validClaims(claims) ||
        !Number.isSafeInteger(payload.iat) ||
        !Number.isSafeInteger(payload.exp) ||
        payload.iat! < 0 ||
        payload.iat! > now ||
        payload.exp! <= now ||
        payload.exp! <= payload.iat! ||
        payload.exp! - payload.iat! > maximumLifetimeSeconds
      ) {
        throw new AppSessionTokenError();
      }
      return { ...claims, issuedAt: payload.iat!, expiresAt: payload.exp! };
    } catch {
      throw new AppSessionTokenError();
    }
  }
}
