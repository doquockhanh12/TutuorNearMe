import { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import {
  normalizeOtpPhone,
  OTP_STAGING_PROJECT,
  readOtpDeliveryConfig,
} from './otp-delivery.config.js';
import { OtpDeliveryService } from './otp-delivery.service.js';

const now = Date.now();
const testSettings = () => ({
  NODE_ENV: 'test',
  SUPABASE_URL: `https://${OTP_STAGING_PROJECT}.supabase.co`,
  OTP_DELIVERY_MODE: 'test',
  OTP_TEST_PHONE_ALLOWLIST: '+12025550177,+12025550178',
  OTP_TEST_VALID_UNTIL: new Date(now + 3600000).toISOString(),
});

describe('OTP delivery configuration and readiness', () => {
  it('defaults to disabled and never initiates an Auth OTP request', () => {
    const service = new OtpDeliveryService(new ConfigService<Record<string | symbol, unknown>>({}));
    expect(service.mode).toBe('disabled');
    expect(() => service.assertPhoneOperation('+12025550177')).toThrow(
      expect.objectContaining({
        response: {
          code: 'OTP_DELIVERY_DISABLED',
          message: expect.any(String),
        },
      }),
    );
  });
  it.each([
    'production',
    'http://gxplhjprdiomwdrmjwge.supabase.co',
    'https://pwvvbcmdgepxetczlbvg.supabase.co',
    'https://gxplhjprdiomwdrmjwge.supabase.co/other',
  ])('rejects unsafe test environment %s', (unsafe) => {
    const config = testSettings();
    if (unsafe === 'production') config.NODE_ENV = unsafe;
    else config.SUPABASE_URL = unsafe;
    expect(() => readOtpDeliveryConfig(new ConfigService<Record<string | symbol, unknown>>(config), now)).toThrow(
      'OTP test mode requires the isolated Staging project',
    );
  });
  it.each([
    '+84912345678',
    '+12025550200',
    '',
    '+12025550177,+12025550177',
    Array(21).fill('+12025550177').join(','),
  ])('rejects unbounded, real or duplicate fixture allowlist', (phones) => {
    expect(() =>
      readOtpDeliveryConfig(
        new ConfigService<Record<string | symbol, unknown>>({
          ...testSettings(),
          OTP_TEST_PHONE_ALLOWLIST: phones,
        }),
        now,
      ),
    ).toThrow('Invalid OTP_TEST_PHONE_ALLOWLIST');
  });
  it.each([
    new Date(now - 1).toISOString(),
    new Date(now + 86400001).toISOString(),
    '2099-01-01',
    'not a timestamp',
  ])('requires a finite future test expiry within 24 hours', (expiry) => {
    expect(() =>
      readOtpDeliveryConfig(
        new ConfigService<Record<string | symbol, unknown>>({ ...testSettings(), OTP_TEST_VALID_UNTIL: expiry }),
        now,
      ),
    ).toThrow('Invalid OTP_TEST_VALID_UNTIL');
  });
  it('permits only the configured official test phones and rechecks expiration on every operation', () => {
    const service = new OtpDeliveryService(new ConfigService<Record<string | symbol, unknown>>(testSettings()));
    expect(() =>
      service.assertPhoneOperation('+12025550177', now),
    ).not.toThrow();
    expect(() =>
      service.assertPhoneOperation('12025550178', now),
    ).not.toThrow();
    expect(() => service.assertPhoneOperation('+12025550179', now)).toThrow();
    expect(() =>
      service.assertPhoneOperation('+12025550177', now + 3600000),
    ).toThrow();
    expect(() => service.assertLiveProvider()).toThrow(
      expect.objectContaining({
        response: {
          code: 'OTP_TEST_HOOK_FORBIDDEN',
          message: expect.any(String),
        },
      }),
    );
  });
  it.each(['speedsms', 'esms', 'zalo_zbs', 'custom'])(
    'does not fabricate a configured %s adapter',
    (provider) => {
      const service = new OtpDeliveryService(
        new ConfigService<Record<string | symbol, unknown>>({
          OTP_DELIVERY_MODE: 'live',
          OTP_PROVIDER: provider,
        }),
      );
      expect(() => service.assertPhoneOperation('+12025550177')).toThrow(
        expect.objectContaining({
          response: {
            code: 'OTP_PROVIDER_NOT_CONFIGURED',
            message: expect.any(String),
          },
        }),
      );
    },
  );
  it.each([
    { OTP_DELIVERY_MODE: 'fake-success' },
    { OTP_PROVIDER: 'guessed-provider' },
    { OTP_PROVIDER_TIMEOUT_MS: '1000oops' },
    { OTP_PROVIDER_TIMEOUT_MS: 99 },
    { OTP_PROVIDER_TIMEOUT_MS: 4001 },
  ])('rejects malformed configuration', (values) => {
    expect(() => readOtpDeliveryConfig(new ConfigService<Record<string | symbol, unknown>>(values))).toThrow();
  });
  it('normalizes transport formatting without considering any phone verified', () => {
    expect(normalizeOtpPhone('12025550177')).toBe('+12025550177');
    expect(() => normalizeOtpPhone('+1 202 555 0177')).toThrow();
    expect(() => normalizeOtpPhone(12025550177)).toThrow();
  });
  it('does not initiate a live phone operation until the signed delivery hook is configured', () => {
    const adapter = {
      name: 'custom' as const,
      configured: true,
      send: async () => ({
        state: 'accepted' as const,
        providerReference: 'synthetic',
      }),
    };
    const service = new OtpDeliveryService(
      new ConfigService<Record<string | symbol, unknown>>({ OTP_DELIVERY_MODE: 'live', OTP_PROVIDER: 'custom' }),
      [adapter],
    );
    expect(() => service.assertPhoneOperation('+12025550177')).toThrow(
      expect.objectContaining({
        response: {
          code: 'OTP_HOOK_NOT_CONFIGURED',
          message: expect.any(String),
        },
      }),
    );
  });
});
