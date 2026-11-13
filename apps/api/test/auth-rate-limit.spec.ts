import { UnauthorizedException } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createAuthTestApp, FRONTEND_ORIGIN } from './auth-test-app.js';

type Harness = Awaited<ReturnType<typeof createAuthTestApp>>;
let harness: Harness;

describe('Auth rate limiting over HTTP', () => {
  beforeAll(async () => { harness = await createAuthTestApp(); });
  afterAll(async () => { await harness?.app.close(); });

  it('limits repeated failed password attempts to 5/minute per IP', async () => {
    const login = vi.spyOn(harness.accounts,'login').mockRejectedValue(
      new UnauthorizedException('Authentication failed'),
    );

    const csrf = await request(harness.app.getHttpServer()).get('/api/auth/csrf');
    expect(csrf.status).toBe(200);
    const raw = csrf.headers['set-cookie'];
    const cookie = (Array.isArray(raw) ? raw : [raw])
      .find((s): s is string => typeof s === 'string' && s.startsWith('tnm_csrf_dev='));
    if (!cookie) throw new Error('CSRF cookie missing');

    const postLogin = () => request(harness.app.getHttpServer())
      .post('/api/auth/login')
      .set('Origin', FRONTEND_ORIGIN)
      .set('Cookie', cookie.split(';')[0])
      .set('X-CSRF-Token', csrf.body.csrfToken as string)
      .send({ email: 'learner@example.com', password: 'wrong-password' });

    for (let i = 0; i < 5; i++) {
      const response = await postLogin();
      expect(response.status).toBe(401);
    }

    const blocked = await postLogin();
    expect(blocked.status).toBe(429);
    expect(login).toHaveBeenCalledTimes(5);
    expect(harness.sessions.signInWithPassword).not.toHaveBeenCalled();
  });
});
