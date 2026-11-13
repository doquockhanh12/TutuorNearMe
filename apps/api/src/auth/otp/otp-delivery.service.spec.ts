import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OtpDeliveryService } from './otp-delivery.service.js';
import type {
  OtpDeliveryProvider,
  OtpDeliveryResult,
} from './otp-delivery.provider.js';
import { SupabaseSmsHookService } from './sms-hook.service.js';
import type { PrismaService } from '../../prisma/prisma.service.js';

const message = {
  phone: '+12025550177',
  otp: '123456',
  idempotencyKey: 'msg_fixture_1',
};
const config = () =>
  new ConfigService({
    OTP_DELIVERY_MODE: 'live',
    OTP_PROVIDER: 'custom',
    OTP_PROVIDER_TIMEOUT_MS: 100,
    OTP_SEND_SMS_HOOK_SECRETS: `v1,whsec_${Buffer.alloc(32, 2).toString('base64')}`,
    CSRF_HMAC_KEY: Buffer.alloc(32, 1).toString('base64url'),
  });
const verified = () => ({
  id: 'msg_fixture_1',
  timestamp: Math.floor(Date.now() / 1000),
  body: Buffer.from(
    JSON.stringify({
      user: {
        id: '00000000-0000-4000-8000-000000000001',
        phone: message.phone,
      },
      sms: { otp: message.otp },
    }),
  ),
});

describe('OTP delivery adapter and durable dispatch orchestration', () => {
  afterEach(() => vi.useRealTimers());
  function fixture(
    state = 'claimed',
    options: {
      send?: OtpDeliveryProvider['send'];
      finishError?: boolean;
      claimError?: unknown;
    } = {},
  ) {
    const send = vi.fn<OtpDeliveryProvider['send']>(
      options.send ??
        (async () => ({
          state: 'accepted' as const,
          providerReference: 'synthetic-reference',
        })),
    );
    const provider: OtpDeliveryProvider = {
      name: 'custom',
      configured: true,
      send,
    };
    const delivery = new OtpDeliveryService(config(), [provider]);
    const query = vi.fn(
      async (strings: TemplateStringsArray, ...values: unknown[]) => {
        if (strings.join('').includes('auth_v5_sms_hook_claim')) {
          if (options.claimError) throw options.claimError;
          return [
            {
              result: {
                state,
                claimId: '00000000-0000-4000-8000-000000000002',
              },
            },
          ];
        }
        if (options.finishError) throw new Error('private SQL detail');
        return [{ result: { state: values[2] } }];
      },
    );
    const service = new SupabaseSmsHookService(
      config(),
      { $queryRaw: query } as unknown as PrismaService,
      delivery,
    );
    return { send, delivery, query, service };
  }
  it('records accepted separately from delivered and stores no OTP, phone or raw provider reference', async () => {
    const h = fixture();
    await h.service.handle(verified());
    expect(h.send).toHaveBeenCalledTimes(1);
    expect(h.query.mock.calls).toHaveLength(2);
    const stored = JSON.stringify(
      h.query.mock.calls.map((call) => call.slice(1)),
    );
    expect(stored).not.toContain(message.phone);
    expect(stored).not.toContain(message.otp);
    expect(stored).not.toContain('synthetic-reference');
    expect(h.query.mock.calls[1][3]).toBe('accepted');
  });
  it.each(['accepted', 'delivered'])(
    'acknowledges a committed %s receipt without sending twice',
    async (state) => {
      const h = fixture(state);
      await h.service.handle(verified());
      expect(h.send).not.toHaveBeenCalled();
      expect(h.query).toHaveBeenCalledTimes(1);
    },
  );
  it.each(['processing', 'unknown', 'failed'])(
    'does not resend an ambiguous or terminal %s receipt',
    async (state) => {
      const h = fixture(state);
      await expect(h.service.handle(verified())).rejects.toMatchObject({
        status: 503,
      });
      expect(h.send).not.toHaveBeenCalled();
    },
  );
  it('does not call the provider if the durable registry is unavailable', async () => {
    const h = fixture('claimed', { claimError: new Error('raw SQL') });
    await expect(h.service.handle(verified())).rejects.toMatchObject({
      response: { code: 'OTP_DELIVERY_REGISTRY_UNAVAILABLE' },
    });
    expect(h.send).not.toHaveBeenCalled();
  });
  it.each([
    { sql: 'TA429', status: 429, code: 'OTP_RATE_LIMITED' },
    { sql: 'TA409', status: 409, code: 'OTP_HOOK_REPLAY_CONFLICT' },
  ])(
    'maps durable registry rejection $sql without leaking the payload',
    async (test) => {
      const h = fixture('claimed', {
        claimError: {
          code: 'P2010',
          meta: { driverAdapterError: { cause: { originalCode: test.sql } } },
        },
      });
      await expect(h.service.handle(verified())).rejects.toMatchObject({
        status: test.status,
        response: { code: test.code },
      });
      expect(h.send).not.toHaveBeenCalled();
    },
  );
  it('does not retry after a timeout and marks the attempt unknown', async () => {
    vi.useFakeTimers();
    const h = fixture('claimed', { send: () => new Promise(() => {}) });
    const pending = h.service.handle(verified()).catch((error) => error);
    await vi.advanceTimersByTimeAsync(101);
    expect(await pending).toMatchObject({
      status: 503,
      response: { code: 'OTP_DELIVERY_UNCONFIRMED' },
    });
    expect(h.send).toHaveBeenCalledTimes(1);
    expect(h.query.mock.calls[1][3]).toBe('unknown');
    expect(h.send.mock.calls[0][1].aborted).toBe(true);
  });
  it('never embeds an unsafe provider exception as a response or cause', async () => {
    const h = fixture('claimed', {
      send: async () => {
        throw new Error(`raw provider credential and OTP ${message.otp}`);
      },
    });
    const failure = await h.service.handle(verified()).catch((error) => error);
    expect(failure).toMatchObject({ status: 503 });
    expect(JSON.stringify(failure)).not.toContain(message.otp);
    expect(failure.cause).toBeUndefined();
  });
  it('does not report success if receipt finalization fails after the provider accepted', async () => {
    const h = fixture('claimed', { finishError: true });
    await expect(h.service.handle(verified())).rejects.toMatchObject({
      response: { code: 'OTP_DELIVERY_REGISTRY_UNAVAILABLE' },
    });
    expect(h.send).toHaveBeenCalledTimes(1);
  });
  it('rejects missing verification and malformed payload before accessing a registry or provider', async () => {
    const h = fixture();
    await expect(h.service.handle(undefined)).rejects.toMatchObject({
      status: 401,
    });
    await expect(
      h.service.handle({
        ...verified(),
        body: Buffer.from('{"user":{},"sms":{"otp":"not-a-code"}}'),
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect(h.query).not.toHaveBeenCalled();
    expect(h.send).not.toHaveBeenCalled();
  });
  it('bounds concurrent adapter work without queueing an unbounded SMS backlog', async () => {
    const resolvers: Array<(result: OtpDeliveryResult) => void> = [];
    const h = fixture('claimed', {
      send: () =>
        new Promise((resolve) => {
          resolvers.push(resolve);
        }),
    });
    const attempts = Array.from({ length: 5 }, () =>
      h.delivery.deliver(message).catch((error) => error),
    );
    await Promise.resolve();
    await Promise.resolve();
    expect(h.send).toHaveBeenCalledTimes(4);
    for (const resolve of resolvers)
      resolve({ state: 'accepted', providerReference: 'synthetic-ref' });
    const results = await Promise.all(attempts);
    expect(
      results.filter(
        (result) => result?.response?.code === 'OTP_DELIVERY_CAPACITY_EXCEEDED',
      ),
    ).toHaveLength(1);
  });
});
