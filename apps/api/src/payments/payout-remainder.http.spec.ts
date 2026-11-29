import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ApiErrorFilter } from '../common/api-error.filter.js';
import { PayoutRequestsController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';
import { RolesGuard } from '../auth/roles.guard.js';
import type { AuthenticatedRequest } from '../auth/supabase-auth.guard.js';

describe('payout HTTP contract with isolated payment service', () => {
  let app: INestApplication;
  const command = vi.fn();
  const service = { command, enabled: true };
  const input = { operationId: 'be8400dd-7e4b-4639-92f2-e732a6151460', amountMinor: '0.50', currency: 'VND' };
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [PayoutRequestsController],
      providers: [{ provide: PaymentsService, useValue: service }],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalGuards({
      canActivate(context) {
        const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
        if (req.headers.authorization === 'Bearer unit-owner') {
          req.auth = {
            role: 'tutor', userId: 'test-account', authUserId: 'test-identity',
            sessionId: 'test-session', expiresAt: Math.floor(Date.now() / 1000) + 60,
          };
        }
        return true;
      },
    }, new RolesGuard(new Reflector()));
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    app.useGlobalFilters(new ApiErrorFilter());
    await app.init();
  });
  afterAll(async () => { await app?.close(); });

  it('shows the amount and asks the owner about a donation before a write', async () => {
    const response = await request(app.getHttpServer()).post('/payout-requests')
      .set('Authorization', 'Bearer unit-owner').send(input).expect(409);
    expect(response.body).toMatchObject({
      code: 'PAYOUT_REMAINDER_CONSENT_REQUIRED', requestedVnd: '0.50', wholeVnd: '0', remainderVnd: '0.50', currency: 'VND',
      message: expect.stringContaining('0,50 đồng'),
    });
    expect(command).not.toHaveBeenCalled();
  });

  it('returns 200 for a declined standalone fraction without calling the payment service', async () => {
    const response = await request(app.getHttpServer()).post('/payout-requests')
      .set('Authorization', 'Bearer unit-owner').send({ ...input, donateRemainder: false }).expect(200);
    expect(response.body).toMatchObject({ status: 'no_payout', donatedVnd: '0' });
    expect(command).not.toHaveBeenCalled();
  });

  it('keeps the decimal request and the explicit refusal when starting a whole-VND payout', async () => {
    const body = { ...input, amountMinor: '10000.50', donateRemainder: false };
    const quote = { requestedVnd: '10000.50', wholeVnd: '10000', remainderVnd: '0.50', currency: 'VND' };
    command.mockResolvedValueOnce({ ...quote, status: 'pending', donatedVnd: '0', sandbox: true });
    const response = await request(app.getHttpServer()).post('/payout-requests')
      .set('Authorization', 'Bearer unit-owner').send(body).expect(201);
    expect(command).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ role: 'tutor' }), 'payout', body, quote);
    expect(response.body).toMatchObject({ ...quote, status: 'pending', donatedVnd: '0', sandbox: true });
  });

  it('holds external payout disabled when the environment has no sandbox', async () => {
    service.enabled = false;
    command.mockClear();
    try {
      const response = await request(app.getHttpServer()).post('/payout-requests')
        .set('Authorization', 'Bearer unit-owner').send({ ...input, amountMinor: '10000' }).expect(503);
      expect(response.body).toMatchObject({ code: 'EXTERNAL_PAYOUT_BLOCKED' });
      expect(command).not.toHaveBeenCalled();
    } finally {
      service.enabled = true;
    }
  });
});
