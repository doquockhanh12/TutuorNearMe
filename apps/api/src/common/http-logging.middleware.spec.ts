import express from 'express';
import request from 'supertest';
import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { httpLogging } from './http-logging.middleware.js';

describe('HTTP request correlation and safe log allowlist', () => {
  afterEach(() => vi.restoreAllMocks());
  it('logs one server ID and declared route without credentials, private text or query values', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const app = express(); app.use(express.json()); app.use(httpLogging);
    app.post('/notes/:id', (_req, res) => { res.status(204).end(); });
    const response = await request(app).post('/notes/private-id?token=secret-query')
      .set('Authorization', 'Bearer secret-token').set('X-Request-Id', 'forged-id')
      .send({ privateNote: 'secret-note', password: 'secret-password' }).expect(204);
    expect(response.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(log).toHaveBeenCalledOnce();
    const entry = JSON.parse(log.mock.calls[0][0]);
    expect(entry).toEqual({ requestId: response.headers['x-request-id'], method: 'POST',
      route: '/notes/:id', statusCode: 204, durationMs: expect.any(Number) });
    expect(JSON.stringify(entry)).not.toMatch(/secret|private-id|forged-id/);
  });
  it('does not log arbitrary unmatched paths', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const app = express(); app.use(httpLogging);
    await request(app).get('/unmatched-secret').expect(404);
    expect(JSON.parse(log.mock.calls[0][0]).route).toBe('unmatched');
  });
  it('includes stable failure classifications, never a private diagnostic value', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const app = express(); app.use(httpLogging);
    app.get('/safe', (_req, res) => { res.locals.apiErrorCode = 'KYC_GATEWAY_CONTENT_TYPE_INVALID'; res.sendStatus(400); });
    app.get('/unsafe', (_req, res) => { res.locals.apiErrorCode = 'secret /private?token=canary'; res.sendStatus(400); });
    await request(app).get('/safe').expect(400);
    await request(app).get('/unsafe').expect(400);
    expect(JSON.parse(log.mock.calls[0][0]).code).toBe('KYC_GATEWAY_CONTENT_TYPE_INVALID');
    expect(JSON.parse(log.mock.calls[1][0]).code).toBeUndefined();
  });
});
