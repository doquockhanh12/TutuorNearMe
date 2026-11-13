import { createHmac, timingSafeEqual } from 'node:crypto';

export const SIGNED_SMS_HOOK_KEY = 'auth:signed-sms-hook';
export const MAX_SMS_HOOK_BYTES = 20 * 1024;
export interface SmsHookHeaders {
  id: unknown;
  timestamp: unknown;
  signature: unknown;
}
export interface VerifiedSmsHook {
  id: string;
  timestamp: number;
  body: Buffer;
}
export class SmsHookSignatureError extends Error {
  readonly code = 'OTP_HOOK_SIGNATURE_INVALID';
  constructor() {
    super('Invalid SMS hook signature');
  }
}
export function smsHookKeys(value: unknown): ReadonlyArray<Buffer> {
  if (typeof value !== 'string' || value.length > 1024)
    throw new Error('SMS hook signing is not configured');
  const entries = value.split('|');
  if (entries.length < 1 || entries.length > 3)
    throw new Error('SMS hook signing is not configured');
  return entries.map((entry) => {
    const match = /^v1,whsec_([A-Za-z0-9+/]+={0,2})$/.exec(entry.trim());
    if (!match) throw new Error('Invalid SMS hook signing configuration');
    const bytes = Buffer.from(match[1], 'base64');
    if (
      bytes.length < 24 ||
      bytes.length > 64 ||
      bytes.toString('base64') !== match[1]
    )
      throw new Error('Invalid SMS hook signing configuration');
    return bytes;
  });
}

/** Standard Webhooks v1 HMAC-SHA256, signing exactly id.timestamp.raw-body. */
export function verifySmsHook(
  body: unknown,
  headers: SmsHookHeaders,
  keys: ReadonlyArray<Buffer>,
  now = Date.now(),
): VerifiedSmsHook {
  if (
    !Buffer.isBuffer(body) ||
    body.length < 1 ||
    body.length > MAX_SMS_HOOK_BYTES ||
    typeof headers.id !== 'string' ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(headers.id) ||
    typeof headers.timestamp !== 'string' ||
    !/^\d{10}$/.test(headers.timestamp) ||
    Math.abs(now - Number(headers.timestamp) * 1000) > 300000 ||
    typeof headers.signature !== 'string' ||
    headers.signature.length > 2048 ||
    keys.length < 1
  )
    throw new SmsHookSignatureError();
  const signatures = headers.signature.split(' ');
  if (signatures.length > 5) throw new SmsHookSignatureError();
  let valid = false;
  for (const key of keys) {
    const expected = createHmac('sha256', key)
      .update(`${headers.id}.${headers.timestamp}.`)
      .update(body)
      .digest();
    for (const signature of signatures) {
      const match = /^v1,([A-Za-z0-9+/]{43}=)$/.exec(signature);
      if (!match) continue;
      const candidate = Buffer.from(match[1], 'base64');
      if (candidate.length === 32 && candidate.toString('base64') === match[1])
        valid = timingSafeEqual(expected, candidate) || valid;
    }
  }
  if (!valid) throw new SmsHookSignatureError();
  return { id: headers.id, timestamp: Number(headers.timestamp), body };
}
