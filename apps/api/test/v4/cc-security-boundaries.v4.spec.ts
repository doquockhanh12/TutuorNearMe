import { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClassesService } from '../../src/classes/classes.service.js';
import { RequestsService } from '../../src/requests/requests.service.js';
import { createReadTestApp, OTHER_ID, READ_CONTEXT_HEADERS } from '../read-test-app.js';
import { ACCOUNT_HEADERS, FRONTEND_ORIGIN, createAuthTestApp, validAccountRow } from '../auth-test-app.js';

describe('S0 strict validation and error hygiene over HTTP', () => {
  let harness: Awaited<ReturnType<typeof createReadTestApp>>;
  const booking = {
    operationId: randomUUID(), offeringId: OTHER_ID, format: 'online', scheduleSlotIds: [OTHER_ID],
  };
  const marker = 'private-diagnostic-fixture';

  beforeAll(async () => {
    harness = await createReadTestApp();
  });
  beforeEach(() => {
    harness.identity.role = 'learner';
    harness.db.$queryRaw.mockReset().mockResolvedValue([]);
  });
  afterAll(async () => { vi.restoreAllMocks(); await harness?.app.close(); });

  const call = (method: 'get' | 'post', path: string) => request(harness.app.getHttpServer())[method](path)
    .set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS);

  it('CC-SEC-03 rejects unknown DTO fields before calls to the booking service', async () => {
    const create = vi.spyOn(harness.app.get(ClassesService), 'createRequest');
    try {
      for (const extra of [{ role: 'learner' }, { balanceMinor: '0' }, { isVerified: false }]) {
        const response = await call('post', '/api/requests').send({ ...booking, ...extra }).expect(400);
        expect(response.body.code).toBe('INVALID_INPUT');
      }
      expect(create).not.toHaveBeenCalled();
    } finally { create.mockRestore(); }
  });

  it('CC-SEC-03 rejects malformed resource IDs before lookup', async () => {
    const detail = vi.spyOn(harness.app.get(RequestsService), 'detail');
    try {
      const response = await call('get', '/api/requests/not-a-uuid').expect(400);
      expect(response.body.code).toBe('INVALID_INPUT');
      expect(detail).not.toHaveBeenCalled();
      expect(harness.db.tutoring_requests.findFirst).not.toHaveBeenCalled();
    } finally { detail.mockRestore(); }
  });

  it('CC-SEC-06 API envelopes and server logs redact internal detail across supported failure statuses', async () => {
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const listing = vi.spyOn(harness.app.get(RequestsService), 'list').mockRejectedValue(new Error(marker));
    try {
      const badId = await call('get', '/api/requests/not-a-uuid').expect(400);
      const unauthenticated = await request(harness.app.getHttpServer()).get('/api/health').expect(401);
      const forbidden = await call('get', '/api/conversations').expect(403);
      const absent = await call('get', '/api/unknown-fixture').expect(404);
      const unexpected = await call('get', '/api/requests').expect(500);
      harness.db.$queryRaw.mockRejectedValueOnce(new Error(marker));
      const unavailable = await call('get', '/api/health/db').expect(503);
      for (const response of [badId, unauthenticated, forbidden, absent, unexpected, unavailable]) {
        expect(Object.keys(response.body).sort()).toEqual(['code', 'error', 'message', 'requestId', 'statusCode']);
        expect(response.body.requestId).toBe(response.headers['x-request-id']);
        expect(response.body.requestId).toMatch(/^[0-9a-f-]{36}$/);
        expect(response.headers['cache-control']).toBe('no-store');
        expect(JSON.stringify(response.body)).not.toMatch(/private-diagnostic-fixture|stack|postgres:\/\//i);
      }
      const diagnostics = JSON.stringify(log.mock.calls);
      expect(diagnostics).toContain(unexpected.body.requestId);
      expect(diagnostics).toContain(unavailable.body.requestId);
      expect(diagnostics).not.toContain(marker);
    } finally { listing.mockRestore(); log.mockRestore(); }
  });
});

describe('CC-SEC-04 V5 session context on protected mutations', () => {
  it('rejects incomplete, foreign and expired session bindings before changing state', async () => {
    const auth = await createAuthTestApp(true, { apiErrorFilter: true });
    const agent = request.agent(auth.app.getHttpServer());
    try {
      const csrf = await agent.get('/api/auth/csrf/session').set(ACCOUNT_HEADERS)
        .set('Cookie', 'tnm_access_dev=valid-access').expect(200);
      expect(csrf.headers['set-cookie'][0]).toMatch(/HttpOnly/i);
      expect(csrf.headers['set-cookie'][0]).toMatch(/SameSite=Lax|SameSite=Strict/i);
      const csrfCookie = csrf.headers['set-cookie'][0].split(';')[0];
      const mutate = (headers: Record<string, string>, endpoint = 'mutation') =>
        request(auth.app.getHttpServer()).post('/api/test-auth/' + endpoint).set({
          ...headers, Origin: FRONTEND_ORIGIN,
          Cookie: `tnm_access_dev=valid-access; ${csrfCookie}`, 'X-CSRF-Token': csrf.body.csrfToken,
        });

      await mutate({ 'X-Account-Id': ACCOUNT_HEADERS['X-Account-Id'] }).expect(401);
      await mutate({ ...ACCOUNT_HEADERS, 'X-Account-Context': 'not-a-uuid' }).expect(401);
      const foreign = await mutate({ ...ACCOUNT_HEADERS, 'X-Account-Id': OTHER_ID }).expect(409);
      expect(foreign.body.code).toBe('AUTH_ACCOUNT_CONTEXT_CHANGED');
      await mutate(ACCOUNT_HEADERS, 'admin-mutation').expect(403);
      auth.prisma.$queryRaw.mockResolvedValueOnce([{ ...validAccountRow, credential_revision: '2' }]);
      await mutate(ACCOUNT_HEADERS).expect(401);
      expect(auth.mutations).not.toHaveBeenCalled();
      await mutate(ACCOUNT_HEADERS).expect(200);
      expect(auth.mutations).toHaveBeenCalledOnce();
    } finally {
      await auth.app.close();
    }
  });

  it('T-API-070-AUTH-RBAC and T-API-069-AUTH-RBAC keep staff out of participant policy and discipline history', async () => {
    const auth = await createAuthTestApp(true, { apiErrorFilter: true });
    const routes = ['/api/auth/role-policies', '/api/auth/restrictions'];
    try {
      for (const route of routes) await request(auth.app.getHttpServer()).get(route).expect(401);
      for (const role of ['admin', 'super_admin']) {
        auth.prisma.$queryRaw.mockResolvedValue([{ ...validAccountRow, role }]);
        const headers = { ...ACCOUNT_HEADERS, Cookie: 'tnm_access_dev=valid-access' };
        const me = await request(auth.app.getHttpServer()).get('/api/auth/me').set(headers).expect(200);
        expect(me.body.user.role).toBe(role);
        for (const route of routes) {
          const denied = await request(auth.app.getHttpServer()).get(route).set(headers).expect(403);
          expect(denied.body.documents).toBeUndefined();
          expect(denied.body.restrictions).toBeUndefined();
          expect(denied.body.warnings).toBeUndefined();
        }
      }
      expect(auth.prisma.$transaction).not.toHaveBeenCalled();
    } finally { await auth.app.close(); }
  });
});
