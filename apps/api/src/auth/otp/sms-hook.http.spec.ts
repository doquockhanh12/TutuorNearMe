import { createHmac } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../../prisma/prisma.service.js';
import { OTP_DELIVERY_PROVIDERS } from './otp-delivery.provider.js';
import { OtpDeliveryService } from './otp-delivery.service.js';
import { SmsHookSignatureGuard } from './sms-hook.guard.js';
import { SupabaseSmsHookController } from './sms-hook.controller.js';
import { SupabaseSmsHookService } from './sms-hook.service.js';

const key = Buffer.alloc(32, 2);
const payload = JSON.stringify({
  user: { id: '00000000-0000-4000-8000-000000000001', phone: '+12025550177' },
  sms: { otp: '123456' },
});
describe('signed Supabase SMS hook HTTP boundary (no live SMS)', () => {
  let app: INestApplication;
  const send = vi.fn(async () => ({
    state: 'accepted',
    providerReference: 'synthetic-reference',
  }));
  const query = vi.fn(
    async (strings: TemplateStringsArray, ...values: unknown[]) =>
      strings.join('').includes('_claim')
        ? [
            {
              result: {
                state: 'claimed',
                claimId: '00000000-0000-4000-8000-000000000002',
              },
            },
          ]
        : [{ result: { state: values[2] } }],
  );
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [SupabaseSmsHookController],
      providers: [
        SmsHookSignatureGuard,
        SupabaseSmsHookService,
        OtpDeliveryService,
        {
          provide: ConfigService,
          useValue: new ConfigService({
            OTP_DELIVERY_MODE: 'live',
            OTP_PROVIDER: 'custom',
            OTP_SEND_SMS_HOOK_SECRETS: `v1,whsec_${key.toString('base64')}`,
            CSRF_HMAC_KEY: Buffer.alloc(32, 1).toString('base64url'),
          }),
        },
        { provide: PrismaService, useValue: { $queryRaw: query } },
        {
          provide: OTP_DELIVERY_PROVIDERS,
          useValue: [{ name: 'custom', configured: true, send }],
        },
      ],
    }).compile();
    app = module.createNestApplication({ rawBody: true });
    app.setGlobalPrefix('api');
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
  });
  function headers(body = payload) {
    const timestamp = String(Math.floor(Date.now() / 1000)),
      id = 'msg_http_fixture';
    return {
      'webhook-id': id,
      'webhook-timestamp': timestamp,
      'webhook-signature': `v1,${createHmac('sha256', key).update(`${id}.${timestamp}.`).update(body).digest('base64')}`,
    };
  }
  it('refuses an unsigned public hook without reaching delivery', async () => {
    const before = send.mock.calls.length;
    const result = await request(app.getHttpServer())
      .post('/api/auth/hooks/send-sms')
      .set('Content-Type', 'application/json')
      .send(payload);
    expect(result.status).toBe(401);
    expect(result.body.message).not.toContain('123456');
    expect(send.mock.calls.length).toBe(before);
  });
  it('acknowledges a signed hook with a secret-free response', async () => {
    const result = await request(app.getHttpServer())
      .post('/api/auth/hooks/send-sms')
      .set(headers())
      .set('Content-Type', 'application/json')
      .send(payload);
    expect(result.status).toBe(200);
    expect(result.body).toEqual({});
    expect(result.headers['cache-control']).toBe('no-store');
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('rejects an altered body even when parsed JSON would be semantically identical', async () => {
    const result = await request(app.getHttpServer())
      .post('/api/auth/hooks/send-sms')
      .set(headers())
      .set('Content-Type', 'application/json')
      .send(payload + ' ');
    expect(result.status).toBe(401);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
