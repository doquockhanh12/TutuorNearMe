import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AUTH_USER_ID, SESSION_ID, FRONTEND_ORIGIN, createAuthTestApp } from './auth-test-app.js';

type Harness = Awaited<ReturnType<typeof createAuthTestApp>>;
let harness: Harness;
const operationId = '33333333-3333-4333-8333-333333333333';
const record = {
  auth_user_id: AUTH_USER_ID, admission_generation: 0n,
  min_generation: 0n, generation: 0n, revoked_at: null as Date | null,
};

describe('AUTH-02 admitted Web/Mobile HTTP security (database adapter mocked)', () => {
  beforeEach(async () => { harness = await createAuthTestApp(true); });
  afterEach(async () => { await harness?.app.close(); });

  function getMe(transport: 'cookie' | 'bearer') {
    return request(harness.app.getHttpServer()).get('/api/auth/me')
      .set(transport === 'cookie' ? 'Cookie' : 'Authorization', transport === 'cookie' ? 'tnm_access_dev=valid-access' : 'Bearer valid-access');
  }

  it.each(['cookie', 'bearer'] as const)('accepts admitted %s credentials without any admission write', async (transport) => {
    expect((await getMe(transport)).status).toBe(200);
    expect(harness.prisma.$queryRaw).toHaveBeenCalledOnce();
    expect(harness.prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each(['cookie', 'bearer'] as const)('rejects unknown %s session instead of enrolling it', async (transport) => {
    harness.prisma.$queryRaw.mockResolvedValue([]);
    expect((await getMe(transport)).status).toBe(401);
    expect(harness.users.findByAuthUserId).not.toHaveBeenCalled();
    expect(harness.prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    { revoked_at: new Date(0) },
    { admission_generation: null, revoked_at: new Date(0) },
    { admission_generation: 0n, min_generation: 1n, generation: 1n },
    { auth_user_id: operationId },
  ])('rejects revoked/old/wrong-owner bindings (case %#)', async (overrides) => {
    harness.prisma.$queryRaw.mockResolvedValue([{ ...record, ...overrides }]);
    expect((await getMe('bearer')).status).toBe(401);
    expect((await getMe('cookie')).status).toBe(401);
    expect(harness.users.findByAuthUserId).not.toHaveBeenCalled();
  });

  it('fails closed with 503 on registry outage without disclosing the database error', async () => {
    harness.prisma.$queryRaw.mockRejectedValue(new Error('private database connection details'));
    const response = await getMe('bearer');
    expect(response.status).toBe(503);
    expect(JSON.stringify(response.body)).not.toContain('private');
    expect(harness.users.findByAuthUserId).not.toHaveBeenCalled();
  });

  it('fails closed with 503 if application account verification is unavailable', async () => {
    harness.users.findByAuthUserId.mockRejectedValue(new Error('private database configuration'));
    const response = await getMe('bearer');
    expect(response.status).toBe(503);
    expect(JSON.stringify(response.body)).not.toContain('private');
  });

  it('revoked session cannot regain cookies after successful upstream token rotation', async () => {
    const csrf = await request(harness.app.getHttpServer()).get('/api/auth/csrf');
    const cookie = csrf.headers['set-cookie'][0].split(';')[0];
    harness.prisma.$queryRaw.mockResolvedValue([{ ...record, revoked_at: new Date(0) }]);
    const response = await request(harness.app.getHttpServer()).post('/api/auth/refresh')
      .set('Origin', FRONTEND_ORIGIN).set('X-CSRF-Token', csrf.body.csrfToken)
      .set('Cookie', `${cookie}; tnm_refresh_dev=valid-refresh`).send({});
    expect(response.status).toBe(401);
    expect(harness.sessions.refreshSession).toHaveBeenCalledWith('valid-refresh');
    const cookies = String(response.headers['set-cookie']);
    expect(cookies).toContain('tnm_refresh_dev=;');
    expect(cookies).not.toContain('new-refresh-test-token');
    expect(harness.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('refresh cannot issue credentials when revocation commits during account lookup', async () => {
    const csrf = await request(harness.app.getHttpServer()).get('/api/auth/csrf');
    harness.users.findByAuthUserId.mockImplementation(async () => {
      harness.prisma.$queryRaw.mockResolvedValue([{ ...record, revoked_at: new Date(0) }]);
      return { id: 'user-id', role: 'learner', status: 'active' };
    });
    const response = await request(harness.app.getHttpServer()).post('/api/auth/refresh')
      .set('Origin', FRONTEND_ORIGIN).set('X-CSRF-Token', csrf.body.csrfToken)
      .set('Cookie', `${csrf.headers['set-cookie'][0].split(';')[0]}; tnm_refresh_dev=valid-refresh`).send({});
    expect(response.status).toBe(401);
    expect(String(response.headers['set-cookie'])).not.toContain('new-refresh-test-token');
  });

  it.each([409,503])('preserves refresh cookies on retryable upstream/JWKS failure %s without authorizing', async status => {
    const csrf = await request(harness.app.getHttpServer()).get('/api/auth/csrf');
    if (status === 409) harness.sessions.refreshSession.mockRejectedValue(new ConflictException('Authentication request conflicted; retry'));
    else harness.verifier.verifyAccessToken.mockRejectedValue(new ServiceUnavailableException('Authentication verification unavailable'));
    const response = await request(harness.app.getHttpServer()).post('/api/auth/refresh')
      .set('Origin', FRONTEND_ORIGIN).set('X-CSRF-Token', csrf.body.csrfToken)
      .set('Cookie', `${csrf.headers['set-cookie'][0].split(';')[0]}; tnm_refresh_dev=valid-refresh`).send({});
    expect(response.status).toBe(status);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(harness.users.findByAuthUserId).not.toHaveBeenCalled();
  });

  it('login cannot auto-enroll an unknown returned JWT', async () => {
    const csrf = await request(harness.app.getHttpServer()).get('/api/auth/csrf');
    harness.prisma.$queryRaw.mockResolvedValue([]);
    const response = await request(harness.app.getHttpServer()).post('/api/auth/login')
      .set('Origin', FRONTEND_ORIGIN).set('X-CSRF-Token', csrf.body.csrfToken)
      .set('Cookie', csrf.headers['set-cookie'][0].split(';')[0])
      .send({ email: 'learner@example.com', password: 'example-password' });
    expect(response.status).toBe(401);
    const cookies=response.headers['set-cookie'];
    expect(cookies).toHaveLength(3);
    for(const cookie of cookies){
      expect(cookie).toMatch(/^tnm_(access|refresh|csrf)_dev=;/);
      expect(cookie).toContain('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
    }
    expect(harness.prisma.$transaction).not.toHaveBeenCalled();
  });

  // The service and global guards are real; only SQL execution is replaced by this test adapter.
  function revocationTransaction(onCommit?: () => void) {
    const revokedAt = new Date('2026-10-11T10:00:00Z');
    const tx = { $queryRaw: vi.fn(async (parts: TemplateStringsArray) => {
      const sql = parts.join('?');
      if (sql.includes('UNION')) return [{ auth_user_id: AUTH_USER_ID }];
      if (sql.includes('FROM public.app_session_generation')) return [{ generation: 0n }];
      if (sql.includes('SELECT min_generation')) return [{ min_generation: 0n }];
      if (sql.includes('UPDATE public.app_session_generation')) return [{ generation: 1n }];
      if (sql.includes('UPDATE public.app_session_user_barriers')) return [{ auth_user_id: AUTH_USER_ID }];
      if (sql.includes('RETURNING revoked_at')) return [{ revoked_at: revokedAt }];
      if (sql.includes('INSERT INTO public.app_session_revoke_all_operations')) return [{ operation_id: operationId }];
      return [];
    }) };
    harness.prisma.$transaction.mockImplementation(async (action: (client: typeof tx) => Promise<unknown>) => {
      const result = await action(tx);
      if (onCommit) onCommit();
      else harness.prisma.$queryRaw.mockResolvedValue([{ ...record, revoked_at: revokedAt }]);
      return result;
    });
    return tx;
  }

  it('Mobile logout commits local revocation before upstream; the same JWT is denied afterward', async () => {
    const tx = revocationTransaction();
    const response = await request(harness.app.getHttpServer()).post('/api/auth/logout')
      .set('Authorization', 'Bearer valid-access').send({});
    expect(response.status).toBe(204);
    expect(tx.$queryRaw).toHaveBeenCalled();
    expect(harness.sessions.revokeSessionWithOutcome).toHaveBeenCalledWith('valid-access');
    expect(harness.sessions.refreshSession).not.toHaveBeenCalled();
    expect((await getMe('bearer')).status).toBe(401);
  });

  it('revoke-one denies device A while admitted device B for the same owner remains valid', async () => {
    const secondSession = '44444444-4444-4444-8444-444444444444';
    let revoked = false;
    harness.verifier.verifyAccessToken.mockImplementation(async (token) => ({
      authUserId: AUTH_USER_ID, sessionId: token === 'device-b' ? secondSession : SESSION_ID,
      expiresAt: Math.floor(Date.now() / 1000) + 300,
    }));
    harness.prisma.$queryRaw.mockImplementation(async (_parts, sessionId) => [{
      ...record, revoked_at: revoked && sessionId === SESSION_ID ? new Date(0) : null,
    }]);
    revocationTransaction(() => { revoked = true; });
    const response = await request(harness.app.getHttpServer()).post('/api/auth/logout')
      .set('Authorization', 'Bearer valid-access').send({});
    expect(response.status).toBe(204);
    expect((await getMe('bearer')).status).toBe(401);
    const second = await request(harness.app.getHttpServer()).get('/api/auth/me')
      .set('Authorization', 'Bearer device-b');
    expect(second.status).toBe(200);
  });

  it('upstream failure never restores locally revoked JWT access', async () => {
    revocationTransaction();
    harness.sessions.revokeSessionWithOutcome.mockRejectedValue(new ServiceUnavailableException());
    const response = await request(harness.app.getHttpServer()).post('/api/auth/logout')
      .set('Authorization', 'Bearer valid-access').send({});
    expect(response.status).toBe(503);
    expect(response.body.localRevocation).toBe('committed');
    expect(response.body.upstreamRevocation.status).toBe('not_confirmed');
    expect((await getMe('bearer')).status).toBe(401);
  });

  it('cookie logout requires session CSRF before any local or upstream revocation', async () => {
    const response = await request(harness.app.getHttpServer()).post('/api/auth/logout')
      .set('Origin', FRONTEND_ORIGIN).set('Cookie', 'tnm_access_dev=valid-access').send({});
    expect(response.status).toBe(403);
    expect(harness.prisma.$transaction).not.toHaveBeenCalled();
    expect(harness.sessions.revokeSessionWithOutcome).not.toHaveBeenCalled();
  });

  it('cookie logout with session CSRF succeeds and clears HttpOnly cookies', async () => {
    const csrf = await request(harness.app.getHttpServer()).get('/api/auth/csrf/session').set('Cookie', 'tnm_access_dev=valid-access');
    revocationTransaction();
    const response = await request(harness.app.getHttpServer()).post('/api/auth/logout')
      .set('Origin', FRONTEND_ORIGIN).set('X-CSRF-Token', csrf.body.csrfToken)
      .set('Cookie', `tnm_access_dev=valid-access; ${csrf.headers['set-cookie'][0].split(';')[0]}`).send({});
    expect(response.status).toBe(204);
    expect(String(response.headers['set-cookie'])).toContain('HttpOnly');
    expect((await getMe('cookie')).status).toBe(401);
  });

  it('logout-all returns an explicit partial upstream outcome and rejects the older JWT', async () => {
    revocationTransaction();
    const response = await request(harness.app.getHttpServer()).post('/api/auth/logout-all')
      .set('Authorization', 'Bearer valid-access').send({ operationId });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ localRevocation: 'committed', operationId, generation: '1',
      upstreamRevocation: { status: 'not_confirmed', reason: 'bounded_revocation_unsupported' } });
    expect(harness.sessions.revokeSessionWithOutcome).not.toHaveBeenCalled();
    expect(harness.sessions.refreshSession).not.toHaveBeenCalled();
    expect((await getMe('bearer')).status).toBe(401);
  });

  it.each([{}, { operationId: 'bad' }, { operationId, userId: AUTH_USER_ID }])('validates operation ID and rejects target identity from clients (%#)', async (body) => {
    const response = await request(harness.app.getHttpServer()).post('/api/auth/logout-all')
      .set('Authorization', 'Bearer valid-access').send(body);
    expect(response.status).toBe(400);
    expect(harness.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects mixed cookie and Bearer credentials before registry lookup', async () => {
    const response = await request(harness.app.getHttpServer()).get('/api/auth/me')
      .set('Authorization', 'Bearer valid-access').set('Cookie', 'tnm_access_dev=valid-access');
    expect(response.status).toBe(401);
    expect(harness.prisma.$queryRaw).not.toHaveBeenCalled();
  });
});
