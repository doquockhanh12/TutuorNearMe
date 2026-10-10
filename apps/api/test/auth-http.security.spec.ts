import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createAuthTestApp, FRONTEND_ORIGIN } from './auth-test-app.js';

type Harness = Awaited<ReturnType<typeof createAuthTestApp>>;
let harness: Harness;

async function csrfPair() {
  const response = await request(harness.app.getHttpServer())
    .get('/api/auth/csrf');
  expect(response.status).toBe(200);
  const raw = response.headers['set-cookie'];
  const cookie = (Array.isArray(raw) ? raw : [raw])
    .find((value): value is string => typeof value === 'string' && value.startsWith('tnm_csrf_dev='));
  if (!cookie) throw new Error('CSRF cookie missing');
  return { cookie: cookie.split(';')[0], token: response.body.csrfToken as string };
}

function authPost(path: string, cookie: string, token: string) {
  return request(harness.app.getHttpServer())
    .post(path)
    .set('Origin', FRONTEND_ORIGIN)
    .set('Cookie', cookie)
    .set('X-CSRF-Token', token);
}

describe('AuthModule HTTP security (external services mocked)', () => {
  // Each test receives fresh in-memory throttling state.
  beforeEach(async () => { harness = await createAuthTestApp(); });
  afterEach(async () => { await harness?.app.close(); });

  it('issues an HttpOnly CSRF cookie and a token without caching', async () => {
    const response = await request(harness.app.getHttpServer()).get('/api/auth/csrf');
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(JSON.stringify(response.headers['set-cookie'])).toContain('HttpOnly');
    expect(typeof response.body.csrfToken).toBe('string');
  });

  it('protects /me by default', async () => {
    const denied = await request(harness.app.getHttpServer()).get('/api/auth/me');
    expect(denied.status).toBe(401);

    const allowed = await request(harness.app.getHttpServer())
      .get('/api/auth/me').set('Cookie', 'tnm_access_dev=valid-access');
    expect(allowed.status).toBe(200);
    expect(allowed.body).toEqual({ user: { id: 'user-id', role: 'learner' } });
  });

  it('rejects login without Origin, even with a valid CSRF token', async () => {
    const { cookie, token } = await csrfPair();
    const response = await request(harness.app.getHttpServer())
      .post('/api/auth/login').set('Cookie', cookie)
      .set('X-CSRF-Token', token)
      .send({ email: 'learner@example.com', password: 'example-password' });
    expect(response.status).toBe(403);
  });

  it('rejects foreign Origin, missing token, and cross-site requests', async () => {
    const { cookie, token } = await csrfPair();
    const payload = { email: 'learner@example.com', password: 'example-password' };

    const foreign = await request(harness.app.getHttpServer())
      .post('/api/auth/login').set('Origin', 'https://evil.example')
      .set('Cookie', cookie).set('X-CSRF-Token', token).send(payload);
    expect(foreign.status).toBe(403);

    const missing = await request(harness.app.getHttpServer())
      .post('/api/auth/login').set('Origin', FRONTEND_ORIGIN)
      .set('Cookie', cookie).send(payload);
    expect(missing.status).toBe(403);

    const crossSite = await authPost('/api/auth/login', cookie, token)
      .set('Sec-Fetch-Site', 'cross-site').send(payload);
    expect(crossSite.status).toBe(403);
  });

  it('logs in with a valid CSRF pair, issuing only HttpOnly session cookies', async () => {
    const { cookie, token } = await csrfPair();
    const response = await authPost('/api/auth/login', cookie, token)
      .send({ email: 'learner@example.com', password: 'example-password' });
    expect(response.status).toBe(200);
    expect(response.body.user).toEqual({ id: 'user-id', role: 'learner' });
    expect(response.body.accessToken).toBeUndefined();
    expect(response.body.refreshToken).toBeUndefined();
    const setCookies = (response.headers['set-cookie'] as string[]).join('\n');
    expect(setCookies).toContain('tnm_access_dev=');
    expect(setCookies).toContain('tnm_refresh_dev=');
    expect(setCookies).toContain('HttpOnly');
  });

  it('applies whitelist validation to login DTO', async () => {
    const { cookie, token } = await csrfPair();
    const response = await authPost('/api/auth/login', cookie, token)
      .send({ email: 'learner@example.com', password: 'secret', role: 'admin' });
    expect(response.status).toBe(400);
  });

  it('refreshes without a valid access JWT, but only with CSRF and refresh cookie', async () => {
    const { cookie, token } = await csrfPair();
    const denied = await authPost('/api/auth/refresh', cookie, token).send({});
    expect(denied.status).toBe(401);

    const allowed = await authPost('/api/auth/refresh',
      `${cookie}; tnm_access_dev=expired-access; tnm_refresh_dev=valid-refresh`, token)
      .send({});
    expect(allowed.status).toBe(200);
    expect(harness.sessions.refreshSession).toHaveBeenCalledWith('valid-refresh');
    expect(allowed.body.csrfToken).toBeTruthy();
  });

  it('logs out with an expired access JWT and clears cookies', async () => {
    const { cookie, token } = await csrfPair();
    const response = await authPost('/api/auth/logout',
      `${cookie}; tnm_access_dev=expired-access; tnm_refresh_dev=valid-refresh`, token)
      .send({});
    expect(response.status).toBe(204);
    expect(harness.sessions.revokeSession)
      .toHaveBeenCalledWith('expired-access', 'valid-refresh');
    const setCookies = (response.headers['set-cookie'] as string[]).join('\n');
    expect(setCookies).toContain('tnm_access_dev=');
    expect(setCookies).toContain('tnm_refresh_dev=');
    expect(setCookies).toContain('tnm_csrf_dev=');
  });
});
