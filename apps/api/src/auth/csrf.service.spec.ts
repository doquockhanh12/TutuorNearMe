
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { CsrfService } from './csrf.service.js';

const SESSION_A = '11111111-1111-4111-8111-111111111111';
const SESSION_B = '22222222-2222-4222-8222-222222222222';

function createService(
  nodeEnv = 'development',
  secret = randomBytes(32).toString('base64url'),
): CsrfService {
  const config = {
    get: (key: string) =>
      key === 'NODE_ENV' ? nodeEnv : undefined,

    getOrThrow: (key: string) => {
      if (key === 'CSRF_HMAC_KEY') return secret;
      throw new Error(`Missing configuration: ${key}`);
    },
  } as unknown as ConfigService;

  return new CsrfService(config);
}

describe('CsrfService', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-09T12:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('accepts a valid anonymous token', () => {
    const service = createService();
    const binding = { kind: 'anonymous' } as const;

    const { nonce, token } = service.issue(binding);

    expect(service.verify(nonce, token, binding)).toBe(true);
  });

  it('reuses an existing nonce without extending its signed expiry, preserving another tab token', () => {
    const service = createService();
    const binding = { kind: 'authenticated', sessionId: SESSION_A } as const;
    const pair = service.issue(binding);
    vi.advanceTimersByTime(30 * 60 * 1000);
    expect(service.reuse(pair.nonce, binding)).toBe(pair.token);
    vi.advanceTimersByTime(31 * 60 * 1000);
    expect(service.reuse(pair.nonce, binding)).toBeUndefined();
    expect(service.reuse('attacker', binding)).toBeUndefined();
  });

  it('accepts a valid authenticated token', () => {
    const service = createService();
    const binding = {
      kind: 'authenticated',
      sessionId: SESSION_A,
    } as const;

    const { nonce, token } = service.issue(binding);

    expect(service.verify(nonce, token, binding)).toBe(true);
  });

  it('rejects a token from another session', () => {
    const service = createService();

    const { nonce, token } = service.issue({
      kind: 'authenticated',
      sessionId: SESSION_A,
    });

    expect(
      service.verify(nonce, token, {
        kind: 'authenticated',
        sessionId: SESSION_B,
      }),
    ).toBe(false);
  });

  it('rejects anonymous tokens in authenticated sessions', () => {
    const service = createService();

    const { nonce, token } = service.issue({
      kind: 'anonymous',
    });

    expect(
      service.verify(nonce, token, {
        kind: 'authenticated',
        sessionId: SESSION_A,
      }),
    ).toBe(false);
  });

  it('rejects authenticated tokens as anonymous', () => {
    const service = createService();

    const { nonce, token } = service.issue({
      kind: 'authenticated',
      sessionId: SESSION_A,
    });

    expect(
      service.verify(nonce, token, {
        kind: 'anonymous',
      }),
    ).toBe(false);
  });

  it('rejects a tampered token', () => {
    const service = createService();
    const binding = { kind: 'anonymous' } as const;

    const { nonce, token } = service.issue(binding);

    const modified =
      (token[0] === 'A' ? 'B' : 'A') + token.slice(1);

    expect(
      service.verify(nonce, modified, binding),
    ).toBe(false);
  });

  it('rejects a tampered nonce', () => {
    const service = createService();
    const binding = { kind: 'anonymous' } as const;

    const { nonce, token } = service.issue(binding);

    const modified =
      nonce.slice(0, -1) +
      (nonce.endsWith('A') ? 'B' : 'A');

    expect(
      service.verify(modified, token, binding),
    ).toBe(false);
  });

  it('rejects expired tokens', () => {
    const service = createService();
    const binding = { kind: 'anonymous' } as const;

    const { nonce, token } = service.issue(binding);

    vi.advanceTimersByTime(3601 * 1000);

    expect(
      service.verify(nonce, token, binding),
    ).toBe(false);
  });

  it('rejects tokens issued too far in the future', () => {
    const service = createService();
    const binding = { kind: 'anonymous' } as const;

    const { nonce, token } = service.issue(binding);

    vi.setSystemTime(new Date('2026-10-09T11:58:59Z'));

    expect(
      service.verify(nonce, token, binding),
    ).toBe(false);
  });

  it('rejects malformed tokens', () => {
    const service = createService();
    const binding = { kind: 'anonymous' } as const;

    expect(service.verify('', '', binding)).toBe(false);
    expect(service.verify(null, null, binding)).toBe(false);
    expect(service.verify('abc', 'invalid', binding)).toBe(false);
  });

  it('rejects invalid session IDs', () => {
    const service = createService();

    const binding = {
      kind: 'authenticated',
      sessionId: SESSION_A,
    } as const;

    const { nonce, token } = service.issue(binding);

    expect(
      service.verify(nonce, token, {
        kind: 'authenticated',
        sessionId: 'invalid-session',
      }),
    ).toBe(false);
  });

  it('rejects tokens signed with another secret', () => {
    const first = createService();
    const second = createService();
    const binding = { kind: 'anonymous' } as const;

    const { nonce, token } = first.issue(binding);

    expect(
      second.verify(nonce, token, binding),
    ).toBe(false);
  });

  it('rejects an invalid secret', () => {
    expect(() =>
      createService('development', 'invalid'),
    ).toThrow('CSRF_HMAC_KEY');
  });

  it('uses secure cookies in production', () => {
    const service = createService('production');
    const options = service.getCookieOptions();

    expect(service.cookieName).toBe('__Host-tnm_csrf');
    expect(options.secure).toBe(true);
    expect(options.httpOnly).toBe(true);
    expect(options.sameSite).toBe('lax');
    expect(options.path).toBe('/');
  });

  it('supports local HTTP development', () => {
    const service = createService();
    const options = service.getCookieOptions();

    expect(service.cookieName).toBe('tnm_csrf_dev');
    expect(options.secure).toBe(false);
    expect(options.httpOnly).toBe(true);
  });
});
