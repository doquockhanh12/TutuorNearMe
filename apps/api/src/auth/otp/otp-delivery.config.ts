import { ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';

export const OTP_STAGING_PROJECT = 'gxplhjprdiomwdrmjwge';
export type OtpDeliveryMode = 'disabled' | 'test' | 'live';
export type OtpProviderName = 'speedsms' | 'esms' | 'zalo_zbs' | 'custom';
export interface OtpDeliveryConfig {
  mode: OtpDeliveryMode;
  provider: OtpProviderName | null;
  timeoutMs: number;
  testPhones: ReadonlySet<string>;
  testValidUntil: number | null;
  testEnvironmentAllowed: boolean;
}
export const otpUnavailable = (code: string) =>
  new ServiceUnavailableException({
    code,
    message: 'Phone verification is not available',
  });

export function normalizeOtpPhone(value: unknown): string {
  if (typeof value !== 'string' || !/^\+?[1-9][0-9]{7,14}$/.test(value))
    throw otpUnavailable('OTP_PHONE_INVALID');
  return value.startsWith('+') ? value : `+${value}`;
}

/** Delivery configuration never contains OTP values: those belong exclusively to GoTrue. */
export function readOtpDeliveryConfig(
  config: Pick<ConfigService, 'get'>,
  now = Date.now(),
): OtpDeliveryConfig {
  const mode = config.get<string>('OTP_DELIVERY_MODE') ?? 'disabled';
  if (!['disabled', 'test', 'live'].includes(mode))
    throw new Error('Invalid OTP_DELIVERY_MODE');
  const provider = config.get<string>('OTP_PROVIDER') || null;
  if (
    provider !== null &&
    !['speedsms', 'esms', 'zalo_zbs', 'custom'].includes(provider)
  )
    throw new Error('Invalid OTP_PROVIDER');
  const timeout =
    config.get<string | number>('OTP_PROVIDER_TIMEOUT_MS') ?? 2000;
  const timeoutMs =
    typeof timeout === 'number'
      ? timeout
      : /^\d{3,4}$/.test(timeout)
        ? Number(timeout)
        : NaN;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 4000)
    throw new Error('Invalid OTP_PROVIDER_TIMEOUT_MS');
  let testEnvironmentAllowed = false;
  try {
    const url = new URL(config.get<string>('SUPABASE_URL') ?? '');
    testEnvironmentAllowed =
      config.get<string>('NODE_ENV') !== 'production' &&
      url.href === `https://${OTP_STAGING_PROJECT}.supabase.co/`;
  } catch {
    /* Invalid origins never qualify for test bypass. */
  }
  let testPhones = new Set<string>(),
    testValidUntil: number | null = null;
  if (mode === 'test') {
    if (!testEnvironmentAllowed)
      throw new Error('OTP test mode requires the isolated Staging project');
    const raw = config.get<string>('OTP_TEST_PHONE_ALLOWLIST') ?? '';
    const entries = raw
      .split(',')
      .map((phone) => phone.trim())
      .filter(Boolean);
    // Reserved NANP fiction numbers prevent a fixed test OTP becoming a real person's credential.
    if (
      entries.length < 1 ||
      entries.length > 20 ||
      entries.some((phone) => !/^\+120255501[0-9]{2}$/.test(phone)) ||
      new Set(entries).size !== entries.length
    ) {
      throw new Error('Invalid OTP_TEST_PHONE_ALLOWLIST');
    }
    const expiry = config.get<string>('OTP_TEST_VALID_UNTIL') ?? '';
    const parsed = Date.parse(expiry);
    if (
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(expiry) ||
      !Number.isFinite(parsed) ||
      parsed <= now ||
      parsed > now + 86400000
    )
      throw new Error('Invalid OTP_TEST_VALID_UNTIL');
    testPhones = new Set(entries);
    testValidUntil = parsed;
  }
  return {
    mode: mode as OtpDeliveryMode,
    provider: provider as OtpProviderName | null,
    timeoutMs,
    testPhones,
    testValidUntil,
    testEnvironmentAllowed,
  };
}
