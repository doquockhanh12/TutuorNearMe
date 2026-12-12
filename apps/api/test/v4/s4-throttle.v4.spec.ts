import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { AuthAdmissionGuard } from '../../src/auth/auth-admission.guard.js';
import { PaymentsController, SignedProviderGuard } from '../../src/payments/payments.controller.js';
import { PaymentsService } from '../../src/payments/payments.service.js';
import { PayosTopupService } from '../../src/payments/payos-topup.service.js';
import { providerSignature, verifyProviderSignature } from '../../src/payments/sandbox-provider.js';

// In-process HTTP boundary only: fixture persistence is not evidence of database idempotency.
async function fixture(enabled: boolean) {
  const key = Buffer.alloc(32, 42), seen = new Set<string>();
  let effects = 0;
  const once = (id: string) => { if (!seen.has(id)) { seen.add(id); effects++; } return { id }; };
  const service = {
    verify: vi.fn((t, s, b) => verifyProviderSignature(key, t, s, b)),
    webhook: vi.fn(async (event) => once(event.eventId)),
    command: vi.fn(async (_actor, _kind, input) => once(input.operationId)),
    process: vi.fn(async (_actor, id) => once(id)),
  };
  const payos = {
    enabled,
    create: vi.fn(async (_actor, input) => once(input.operationId)),
    refresh: vi.fn(async (_actor, id) => once(id)),
    webhook: vi.fn(async (event) => once(event.data.reference)),
  };
  const module = await Test.createTestingModule({
    imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }])],
    controllers: [PaymentsController],
    providers: [SignedProviderGuard, { provide: PaymentsService, useValue: service },
      { provide: PayosTopupService, useValue: payos },
      { provide: ConfigService, useValue: new ConfigService({ CSRF_HMAC_KEY: Buffer.alloc(32, 1).toString('base64url') }) },
      { provide: APP_GUARD, useClass: AuthAdmissionGuard }],
  }).compile();
  const app = module.createNestApplication({ rawBody: true });
  app.use((req, _res, next) => { req.auth = { userId: '11111111-1111-4111-8111-111111111111', role: 'learner' }; next(); });
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.init();
  return { app, service, payos, key, effects: () => effects };
}

describe('S4 isolated throttle boundary', () => {
  it('CC-429-02 separates 20/60s intent and process quotas, resets and admits replay', async () => {
    let now = Date.now(); const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
    const h = await fixture(true);
    try {
      const id = randomUUID(), operationId = randomUUID();
      const intent = () => request(h.app.getHttpServer()).post('/api/payments/intents').send({ operationId, amountMinor: '10000', currency: 'VND' });
      const process = () => request(h.app.getHttpServer()).post(`/api/payments/${id}/process`).send({ operationId });
      for (let n = 0; n < 20; n++) await intent().expect(201);
      await intent().expect(429);
      for (let n = 0; n < 20; n++) await process().expect(201);
      await process().expect(429);
      expect(h.payos.create).toHaveBeenCalledTimes(20); expect(h.payos.refresh).toHaveBeenCalledTimes(20);
      expect(h.effects()).toBe(2);
      now += 60_001;
      await intent().expect(201); await process().expect(201);
      expect(h.effects()).toBe(2);
    } finally { await h.app.close(); clock.mockRestore(); }
  });

  it('CC-429-03 simulator accepts signed replay until default quota; disabled PayOS rejects', async () => {
    const h = await fixture(false);
    try {
      const body = JSON.stringify({ eventId: randomUUID(), operationId: randomUUID(), status: 'succeeded', amountMinor: '10000', currency: 'VND' });
      const timestamp = String(Math.floor(Date.now() / 1000));
      const signature = providerSignature(h.key, timestamp, Buffer.from(body));
      const send = () => request(h.app.getHttpServer()).post('/api/payments/webhooks/provider').set('Content-Type', 'application/json').set('X-Provider-Timestamp', timestamp).set('X-Provider-Signature', signature).send(body);
      for (let n = 0; n < 120; n++) await send().expect(200);
      await send().expect(429);
      expect(h.service.webhook).toHaveBeenCalledTimes(120); expect(h.effects()).toBe(1);
      await request(h.app.getHttpServer()).post('/api/payments/webhooks/payos').send({ data: { reference: 'fixture' } }).expect(401);
      expect(h.payos.webhook).not.toHaveBeenCalled();
    } finally { await h.app.close(); }
  });

  it('CC-429-03 PayOS mock profile enforces its separate 120/60s route quota', async () => {
    const h = await fixture(true);
    try {
      const send = () => request(h.app.getHttpServer()).post('/api/payments/webhooks/payos').send({ data: { reference: 'synthetic-reference' } });
      for (let n = 0; n < 120; n++) await send().expect(200);
      await send().expect(429);
      expect(h.payos.webhook).toHaveBeenCalledTimes(120); expect(h.effects()).toBe(1);
    } finally { await h.app.close(); }
  });
});
