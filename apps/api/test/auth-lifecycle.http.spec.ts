import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { AuthLifecycleService } from '../src/auth/auth-lifecycle.service.js';
import { createAuthTestApp, FRONTEND_ORIGIN } from './auth-test-app.js';

describe('Auth lifecycle HTTP contract, real guards with isolated upstream', () => {
  let harness: Awaited<ReturnType<typeof createAuthTestApp>>;
  let lifecycle: AuthLifecycleService;
  beforeEach(async () => {
    harness = await createAuthTestApp(); lifecycle = harness.app.get(AuthLifecycleService);
    vi.spyOn(lifecycle, 'forgotPassword').mockResolvedValue();
    vi.spyOn(lifecycle, 'resetPassword').mockResolvedValue();
    vi.spyOn(lifecycle, 'verifyEmail').mockResolvedValue();
    vi.spyOn(lifecycle, 'changePassword').mockResolvedValue();
  });
  afterEach(async () => { await harness?.app.close(); vi.restoreAllMocks(); });
  async function anonymous(path: string, body: object) {
    const bootstrap = await request(harness.app.getHttpServer()).get('/api/auth/csrf');
    const header: unknown = bootstrap.headers['set-cookie'];
    if (!Array.isArray(header) || typeof header[0] !== 'string') throw new Error('Missing CSRF cookie');
    return request(harness.app.getHttpServer()).post(`/api/auth/${path}`).set('Origin', FRONTEND_ORIGIN)
      .set('Cookie', header[0].split(';')[0]).set('X-CSRF-Token', bootstrap.body.csrfToken).send(body);
  }
  it('returns identical forgot responses without raw tokens or account existence', async () => {
    const first = await anonymous('password/forgot', { email: 'exists@example.test' });
    const second = await anonymous('password/forgot', { email: 'absent@example.test' });
    expect(first.status).toBe(202); expect(second.status).toBe(202); expect(first.body).toEqual(second.body);
    expect(first.headers['cache-control']).toBe('no-store'); expect(first.headers['set-cookie']).toBeUndefined();
  });
  it('bootstraps an existing nonce without invalidating the token held by another tab', async () => {
    const first = await request(harness.app.getHttpServer()).get('/api/auth/csrf');
    const headers: unknown = first.headers['set-cookie'];
    if (!Array.isArray(headers) || typeof headers[0] !== 'string') throw new Error('Missing CSRF cookie');
    const cookie = headers[0].split(';')[0];
    const second = await request(harness.app.getHttpServer()).get('/api/auth/csrf').set('Cookie', cookie);
    expect(second.body.csrfToken).toBe(first.body.csrfToken);
    expect(second.headers['set-cookie']).toBeUndefined();
    expect((await request(harness.app.getHttpServer()).post('/api/auth/password/forgot').set('Origin', FRONTEND_ORIGIN)
      .set('Cookie', cookie).set('X-CSRF-Token', first.body.csrfToken).send({ email: 'owner@example.test' })).status).toBe(202);
  });
  it.each(['password/forgot', 'password/reset', 'email/verify'])('requires origin and CSRF on %s even with an unverified Authorization header', async path => {
    const response = await request(harness.app.getHttpServer()).post(`/api/auth/${path}`)
      .set('Authorization', 'Bearer valid-access').send({});
    expect(response.status).toBe(403);
  });
  it.each([{ email: 'invalid' }, { email: 'a@example.test', role: 'admin' }, { email: 'a@example.test', redirectTo: 'https://attacker.test' }])(
    'rejects malformed/privileged forgot input %j', async body => { expect((await anonymous('password/forgot', body)).status).toBe(400); });
  it('accepts recovery credentials and bounded passwords, never client identities', async () => {
    expect((await anonymous('password/reset', { tokenHash: 'a'.repeat(64), newPassword: 'new-password' })).status).toBe(204);
    expect((await anonymous('password/reset', { tokenHash: 'a'.repeat(64), newPassword: '', userId: 'foreign' })).status).toBe(400);
    expect((await anonymous('password/reset', { recoveryAccessToken: 'header.payload.signature', newPassword: 'new-password' })).status).toBe(204);
    expect((await anonymous('password/reset', { newPassword: 'new-password' })).status).toBe(400);
    expect((await anonymous('password/reset', { recoveryAccessToken: null, newPassword: 'new-password' })).status).toBe(400);
    expect((await anonymous('email/verify', { tokenHash: 'b'.repeat(64) })).status).toBe(204);
    expect((await anonymous('email/verify', { tokenHash: 'bad', verified: true })).status).toBe(400);
  });
  it('requires authenticated owner before password change and passes only verified principal', async () => {
    const endpoint = '/api/auth/password/change';
    expect((await request(harness.app.getHttpServer()).post(endpoint).send({ currentPassword: 'old', newPassword: 'new' })).status).toBe(401);
    const response = await request(harness.app.getHttpServer()).post(endpoint).set('Authorization', 'Bearer valid-access')
      .send({ currentPassword: 'old', newPassword: 'new' });
    expect(response.status).toBe(204);
    expect(vi.spyOn(lifecycle,'changePassword')).toHaveBeenCalledWith(expect.objectContaining({ role: 'learner', userId: 'user-id' }), 'valid-access', 'old', 'new');
    expect(String(response.headers['set-cookie'])).toContain('tnm_access_dev=;');
    expect((await request(harness.app.getHttpServer()).post(endpoint).set('Authorization', 'Bearer valid-access')
      .send({ currentPassword: 'old', newPassword: 'new', role: 'admin' })).status).toBe(400);
  });
  it('rejects unknown query fields for lifecycle endpoints', async () => {
    const response = await anonymous('password/forgot?userId=foreign', { email: 'a@example.test' });
    expect(response.status).toBe(400); expect(vi.spyOn(lifecycle,'forgotPassword')).not.toHaveBeenCalled();
  });
});
