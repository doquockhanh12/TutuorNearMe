import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createReadTestApp, READ_CONTEXT_HEADERS } from '../read-test-app.js';

describe('S0 HTTP liveness and readiness', () => {
  let harness: Awaited<ReturnType<typeof createReadTestApp>>;
  let databaseAvailable: boolean;

  beforeAll(async () => {
    harness = await createReadTestApp();
  });
  beforeEach(() => {
    databaseAvailable = true;
    harness.db.$queryRaw.mockClear().mockImplementation(async (strings: TemplateStringsArray) => {
      if (strings.join('?').trim() !== 'SELECT 1') return [];
      if (!databaseAvailable) throw new Error('private-readiness-fixture');
      return [{ '?column?': 1 }];
    });
  });
  afterAll(async () => { await harness?.app.close(); });

  const get = (path: string) => request(harness.app.getHttpServer()).get(path)
    .set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS);

  it('preserves authentication on root, liveness and database readiness', async () => {
    for (const path of ['/api', '/api/health', '/api/health/db']) {
      await request(harness.app.getHttpServer()).get(path).expect(401);
    }
    expect(harness.db.$queryRaw).not.toHaveBeenCalled();
  });

  it('T-API-012-OK returns the root response', async () => {
    const response = await get('/api').expect(200);
    expect(response.text).toBe('Hello World!');
    expect(harness.db.$queryRaw).not.toHaveBeenCalled();
  });

  it('T-API-080-OK returns liveness without a readiness query', async () => {
    const response = await get('/api/health').expect(200);
    expect(response.body).toEqual({
      status: 'ok', service: 'tutornearme-api', timestamp: expect.any(String),
    });
    expect(Number.isFinite(Date.parse(response.body.timestamp))).toBe(true);
    expect(harness.db.$queryRaw).not.toHaveBeenCalled();
  });

  it('T-API-081-OK executes a database readiness query (mocked database)', async () => {
    const response = await get('/api/health/db').expect(200);
    expect(response.body).toEqual({ status: 'ok', database: 'connected', timestamp: expect.any(String) });
    expect(Number.isFinite(Date.parse(response.body.timestamp))).toBe(true);
    expect(harness.db.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('T-API-012-DB-FAIL and T-API-080-DB-FAIL keep liveness separate from readiness', async () => {
    databaseAvailable = false;
    await get('/api').expect(200);
    await get('/api/health').expect(200);
    expect(harness.db.$queryRaw).not.toHaveBeenCalled();
  });

  it('T-API-081-DB-FAIL reports sanitized 503 readiness and recovers after dependency restart', async () => {
    databaseAvailable = false;
    const response = await get('/api/health/db').expect(503);
    expect(response.body).toEqual({
      statusCode: 503, error: 'Service Unavailable', code: 'SERVICE_UNAVAILABLE',
      message: 'Service temporarily unavailable', requestId: response.headers['x-request-id'],
    });
    expect(response.body.requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(JSON.stringify(response.body)).not.toContain('private-readiness-fixture');
    databaseAvailable = true;
    await get('/api/health/db').expect(200);
  });
});
