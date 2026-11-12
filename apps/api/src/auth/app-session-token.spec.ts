import { randomBytes } from 'node:crypto';
import { SignJWT } from 'jose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AppSessionTokenCodec,
  deriveAuthV5Key,
  type AppSessionClaims,
} from './app-session-token.js';

const root = randomBytes(32).toString('base64url');
const claims: AppSessionClaims = {
  authUserId: '00000000-0000-4000-8000-000000000001',
  accountId: '00000000-0000-4000-8000-000000000002',
  sessionId: '00000000-0000-4000-8000-000000000003',
  grantId: '00000000-0000-4000-8000-000000000004',
  context: '00000000-0000-4000-8000-000000000005',
  loginMethod: 'email_password',
  credentialRevision: '1',
  grantRevision: '1',
};
describe('Auth V5 account token', () => {
  afterEach(() => vi.useRealTimers());
  it('round-trips account, UID, context and method without a client role', async () => {
    const codec = new AppSessionTokenCodec(root);
    const token = await codec.issue(claims);
    expect(await codec.verify(token)).toMatchObject(claims);
    expect(
      JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()),
    ).not.toHaveProperty('role');
  });
  it('separates JWT and encrypted-receipt keys', () => {
    expect(deriveAuthV5Key(root, 'account-access-token')).not.toEqual(
      deriveAuthV5Key(root, 'account-rotation-receipt'),
    );
  });
  it.each([
    '',
    'x'.repeat(43),
    randomBytes(31).toString('base64url'),
    root + '=',
  ])('rejects malformed roots', (invalid) => {
    // x repeated 43 has noncanonical trailing bits, despite decoding to 32 bytes.
    expect(() => new AppSessionTokenCodec(invalid)).toThrow();
  });
  it('rejects another key and tampered payloads', async () => {
    const codec = new AppSessionTokenCodec(root);
    const token = await codec.issue(claims);
    await expect(
      new AppSessionTokenCodec(randomBytes(32).toString('base64url')).verify(
        token,
      ),
    ).rejects.toThrow();
    const parts = token.split('.');
    parts[1] = Buffer.from(
      JSON.stringify({ ...claims, accountId: claims.authUserId }),
    ).toString('base64url');
    await expect(codec.verify(parts.join('.'))).rejects.toThrow();
  });
  it('rejects expiry and future issuance', async () => {
    vi.useFakeTimers();
    const codec = new AppSessionTokenCodec(root);
    const now = Date.now();
    const token = await codec.issue(claims, 1);
    vi.setSystemTime(now + 2000);
    await expect(codec.verify(token)).rejects.toThrow();
    vi.setSystemTime(now - 2000);
    await expect(codec.verify(token)).rejects.toThrow();
  });
  it.each([0, -1, 901, 1.5, NaN])('rejects lifetime %s', async (ttl) => {
    await expect(
      new AppSessionTokenCodec(root).issue(claims, ttl),
    ).rejects.toThrow();
  });
  it.each([
    { accountId: 'not-uuid' },
    { loginMethod: 'password' },
    { credentialRevision: '01' },
    { grantRevision: '9223372036854775808' },
    { context: null },
  ])('rejects invalid claims %j', async (change) => {
    await expect(
      new AppSessionTokenCodec(root).issue({
        ...claims,
        ...change,
      } as AppSessionClaims),
    ).rejects.toThrow();
  });
  it('rejects signed extra claims, shared-provider tokens and wrong purpose', async () => {
    const codec = new AppSessionTokenCodec(root);
    const valid = await codec.issue(claims);
    const payload = JSON.parse(
      Buffer.from(valid.split('.')[1], 'base64url').toString(),
    );
    const key = deriveAuthV5Key(root, 'account-access-token');
    for (const [body, header] of [
      [
        { ...payload, role: 'admin' },
        { alg: 'HS256', typ: 'tnm-account+jwt' },
      ],
      [
        { ...payload, sub: claims.authUserId },
        { alg: 'HS256', typ: 'tnm-account+jwt' },
      ],
      [payload, { alg: 'HS256', typ: 'JWT' }],
      [payload, { alg: 'HS256', typ: 'tnm-account+jwt', kid: 'untrusted' }],
    ] as const) {
      await expect(
        codec.verify(
          await new SignJWT(body).setProtectedHeader(header).sign(key),
        ),
      ).rejects.toThrow();
    }
    await expect(
      codec.verify(
        await new SignJWT(payload)
          .setProtectedHeader({ alg: 'HS256', typ: 'tnm-account+jwt' })
          .sign(deriveAuthV5Key(root, 'account-rotation-receipt')),
      ),
    ).rejects.toThrow();
  });
});
