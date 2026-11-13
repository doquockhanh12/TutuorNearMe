import { createHmac, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  MAX_SMS_HOOK_BYTES,
  smsHookKeys,
  verifySmsHook,
} from './sms-hook-signature.js';

const key = randomBytes(32),
  other = randomBytes(32),
  now = Date.now();
const body = Buffer.from(
  '{"user":{"id":"synthetic-user"},"sms":{"otp":"123456"}}',
);
const id = 'msg_fixture_1',
  timestamp = String(Math.floor(now / 1000));
const signature = (
  payload = body,
  usedKey = key,
  usedId = id,
  usedTimestamp = timestamp,
) =>
  `v1,${createHmac('sha256', usedKey).update(`${usedId}.${usedTimestamp}.`).update(payload).digest('base64')}`;

describe('Supabase Standard Webhooks SMS signature boundary', () => {
  it('verifies exact signed bytes, id and timestamp', () => {
    expect(
      verifySmsHook(
        body,
        { id, timestamp, signature: signature() },
        [key],
        now,
      ),
    ).toEqual({ id, timestamp: Number(timestamp), body });
  });
  it('supports explicit signing-key rotation and multiple v1 signatures', () => {
    const keys = smsHookKeys(
      `v1,whsec_${other.toString('base64')}|v1,whsec_${key.toString('base64')}`,
    );
    expect(
      verifySmsHook(
        body,
        {
          id,
          timestamp,
          signature: `${signature(body, other)} ${signature()}`,
        },
        keys,
        now,
      ).id,
    ).toBe(id);
  });
  it.each(['id', 'timestamp', 'body', 'signature', 'key'])(
    'rejects altered %s',
    (changed) => {
      const headers = { id, timestamp, signature: signature() };
      if (changed === 'id') headers.id = 'msg_another';
      if (changed === 'timestamp')
        headers.timestamp = String(Number(timestamp) + 1);
      if (changed === 'signature') headers.signature = signature(body, other);
      expect(() =>
        verifySmsHook(
          changed === 'body' ? Buffer.from(`${body.toString()} `) : body,
          headers,
          [changed === 'key' ? other : key],
          now,
        ),
      ).toThrow('Invalid SMS hook signature');
    },
  );
  it.each([-301000, 301000])(
    'rejects stale/future timestamps beyond tolerance',
    (offset) => {
      const stamp = String(Math.floor((now + offset) / 1000));
      expect(() =>
        verifySmsHook(
          body,
          { id, timestamp: stamp, signature: signature(body, key, id, stamp) },
          [key],
          now,
        ),
      ).toThrow();
    },
  );
  it.each(['id.with.dot', '', 'a'.repeat(129)])(
    'rejects unsafe message IDs',
    (unsafeId) => {
      expect(() =>
        verifySmsHook(
          body,
          {
            id: unsafeId,
            timestamp,
            signature: signature(body, key, unsafeId),
          },
          [key],
          now,
        ),
      ).toThrow();
    },
  );
  it('does not accept reserialized JSON or oversize bodies', () => {
    expect(() =>
      verifySmsHook(
        Buffer.from(JSON.stringify(JSON.parse(body.toString()), null, 2)),
        { id, timestamp, signature: signature() },
        [key],
        now,
      ),
    ).toThrow();
    const oversized = Buffer.alloc(MAX_SMS_HOOK_BYTES + 1);
    expect(() =>
      verifySmsHook(
        oversized,
        { id, timestamp, signature: signature(oversized) },
        [key],
        now,
      ),
    ).toThrow();
  });
  it.each([
    'v1,whsec_invalid',
    `v1,whsec_${randomBytes(23).toString('base64')}`,
    `v1,whsec_${randomBytes(65).toString('base64')}`,
    '',
    undefined,
  ])(
    'rejects malformed or insufficient signing key configuration',
    (encoded) => {
      expect(() => smsHookKeys(encoded)).toThrow();
    },
  );
  it('rejects malformed signatures and header arrays without revealing signed data', () => {
    for (const bad of [
      'v1,garbage',
      'v2,' + signature().slice(3),
      'x'.repeat(2049),
      [signature()],
    ]) {
      try {
        verifySmsHook(body, { id, timestamp, signature: bad }, [key], now);
        throw new Error('Expected rejection');
      } catch (error) {
        expect(JSON.stringify(error)).not.toContain('123456');
        expect((error as Error).message).toBe('Invalid SMS hook signature');
      }
    }
  });
});
