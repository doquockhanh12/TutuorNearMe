import { UnauthorizedException } from '@nestjs/common';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createAuthTestApp,
  FRONTEND_ORIGIN,
  ACCOUNT_HEADERS,
  ACCOUNT_ID,
} from './auth-test-app.js';

const flowId = '66666666-6666-4666-8666-666666666666';
const operationId = '77777777-7777-4777-8777-777777777777';
const proof = 'a'.repeat(43);
describe('Auth V5 lifecycle HTTP contract, real guards with isolated provider/DB adapters', () => {
  let h: Awaited<ReturnType<typeof createAuthTestApp>>;
  beforeEach(async () => {
    h = await createAuthTestApp();
  });
  afterEach(async () => {
    await h?.app.close();
    vi.restoreAllMocks();
  });
  async function anonymous(path: string, body: object, extraCookies = '') {
    const bootstrap = await request(h.app.getHttpServer()).get(
      '/api/auth/csrf',
    );
    const header: unknown = bootstrap.headers['set-cookie'];
    if (!Array.isArray(header) || typeof header[0] !== 'string')
      throw new Error('Missing CSRF cookie');
    return request(h.app.getHttpServer())
      .post(`/api/auth/${path}`)
      .set('Origin', FRONTEND_ORIGIN)
      .set(
        'Cookie',
        `${header[0].split(';')[0]}${extraCookies ? `; ${extraCookies}` : ''}`,
      )
      .set('X-CSRF-Token', bootstrap.body.csrfToken)
      .send(body);
  }
  it('returns the same forgot contract without exposing account existence, tokens, or the Auth UID', async () => {
    const first = await anonymous('password/forgot', {
      email: 'exists@example.test',
      role: 'learner',
    });
    const second = await anonymous('password/forgot', {
      email: 'absent@example.test',
      role: 'learner',
    });
    expect(first.status).toBe(202);
    expect(second.status).toBe(202);
    expect(first.body).toEqual(second.body);
    expect(first.headers['cache-control']).toBe('no-store');
    expect(first.body).not.toHaveProperty('tokens');
    expect(first.body).not.toHaveProperty('authUserId');
  });
  it('bootstraps an existing nonce without invalidating the token held by another tab', async () => {
    const first = await request(h.app.getHttpServer()).get('/api/auth/csrf');
    const cookie = first.headers['set-cookie'][0].split(';')[0];
    const second = await request(h.app.getHttpServer())
      .get('/api/auth/csrf')
      .set('Cookie', cookie);
    expect(second.body.csrfToken).toBe(first.body.csrfToken);
    expect(second.headers['set-cookie']).toBeUndefined();
    expect(
      (
        await request(h.app.getHttpServer())
          .post('/api/auth/password/forgot')
          .set('Origin', FRONTEND_ORIGIN)
          .set('Cookie', cookie)
          .set('X-CSRF-Token', first.body.csrfToken)
          .send({ email: 'owner@example.test', role: 'learner' })
      ).status,
    ).toBe(202);
  });
  it.each([
    'password/forgot',
    'password/reset',
    'email/verify',
    'signup',
    'providers/google/start',
  ])(
    'requires browser origin/CSRF on %s despite an unverified bearer header',
    async (path) => {
      expect(
        (
          await request(h.app.getHttpServer())
            .post(`/api/auth/${path}`)
            .set('Authorization', 'Bearer raw-provider-access')
            .send({})
        ).status,
      ).toBe(403);
    },
  );
  it.each([
    { email: 'invalid', role: 'learner' },
    { email: 'a@example.test', role: 'owner' },
    {
      email: 'a@example.test',
      role: 'learner',
      redirectTo: 'https://attacker.test',
    },
    { email: 'a@example.test', phone: '+12025550177', role: 'learner' },
  ])('rejects malformed/mass-assigned recovery input %#', async (body) => {
    expect((await anonymous('password/forgot', body)).status).toBe(400);
    expect(h.flows.forgotPassword).not.toHaveBeenCalled();
  });
  it('accepts only flow-bound recovery credentials with a strong new password and operation ID', async () => {
    const body = {
      flowId,
      operationId,
      tokenHash: 'a'.repeat(64),
      newPassword: 'new-password-strong',
    };
    expect(
      (
        await anonymous(
          'password/reset',
          body,
          `tnm_auth_flow_${flowId.replaceAll('-', '')}=${proof}`,
        )
      ).status,
    ).toBe(200);
    expect(h.flows.resetPassword).toHaveBeenCalledWith(
      body,
      expect.objectContaining({ native: false, proof }),
    );
    expect(
      (await anonymous('password/reset', { ...body, userId: ACCOUNT_ID }))
        .status,
    ).toBe(400);
    expect(
      (await anonymous('password/reset', { ...body, newPassword: 'short' }))
        .status,
    ).toBe(400);
    expect(
      (
        await anonymous('password/reset', {
          flowId,
          tokenHash: body.tokenHash,
          newPassword: body.newPassword,
        })
      ).status,
    ).toBe(400);
  });
  it('does not accept two recovery proofs or a null/missing proof', async () => {
    const base = { flowId, operationId, newPassword: 'new-password-strong' };
    expect(
      (
        await anonymous('password/reset', {
          ...base,
          tokenHash: 'a'.repeat(64),
          recoveryAccessToken: 'header.payload.signature',
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await anonymous('password/reset', {
          ...base,
          recoveryAccessToken: null,
        })
      ).status,
    ).toBe(400);
    expect((await anonymous('password/reset', base)).status).toBe(400);
    expect(h.flows.resetPassword).not.toHaveBeenCalled();
  });
  it('reset responses never clear unrelated role cookies', async () => {
    const response = await anonymous('password/reset', {
      flowId,
      operationId,
      tokenHash: 'a'.repeat(64),
      newPassword: 'new-password-strong',
    });
    expect(response.status).toBe(200);
    expect(response.headers['set-cookie']).toBeUndefined();
  });
  it('requires the authenticated account before password change and never forwards a client owner/role', async () => {
    const changePassword = vi.spyOn(h.accounts, 'changePassword');
    const body = {
      currentPassword: 'old',
      newPassword: 'new-password-strong',
      operationId,
    };
    expect(
      (
        await request(h.app.getHttpServer())
          .post('/api/auth/password/change')
          .send(body)
      ).status,
    ).toBe(401);
    const response = await request(h.app.getHttpServer())
      .post('/api/auth/password/change')
      .set('Authorization', 'Bearer valid-access')
      .set(ACCOUNT_HEADERS)
      .send(body);
    expect(response.status).toBe(204);
    expect(changePassword).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: ACCOUNT_ID }),
      body.currentPassword,
      body.newPassword,
      operationId,
    );
    expect(String(response.headers['set-cookie'])).toContain(
      'tnm_access_dev=;',
    );
    expect(
      (
        await request(h.app.getHttpServer())
          .post('/api/auth/password/change')
          .set('Authorization', 'Bearer valid-access')
          .set(ACCOUNT_HEADERS)
          .send({ ...body, role: 'admin' })
      ).status,
    ).toBe(400);
  });
  it('rejects unknown lifecycle query fields before invoking recovery', async () => {
    expect(
      (
        await anonymous('password/forgot?userId=foreign', {
          email: 'a@example.test',
          role: 'learner',
        })
      ).status,
    ).toBe(400);
    expect(h.flows.forgotPassword).not.toHaveBeenCalled();
  });
  it('native recovery receives nonce proof in the body but browsers only get an HttpOnly flow cookie', async () => {
    h.flows.forgotPassword.mockResolvedValue({
      body: { flowId, state: 'verification_required' },
      flow: { id: flowId, nonce: proof },
    });
    const native = await request(h.app.getHttpServer())
      .post('/api/auth/password/forgot')
      .set('X-TNM-Client', 'native')
      .send({ email: 'a@example.test', role: 'learner' });
    expect(native.status).toBe(202);
    expect(native.body.flowNonce).toBe(proof);
    expect(native.headers['set-cookie']).toBeUndefined();
    const web = await anonymous('password/forgot', {
      email: 'a@example.test',
      role: 'learner',
    });
    expect(web.body).not.toHaveProperty('flowNonce');
    expect(String(web.headers['set-cookie'])).toContain('HttpOnly');
  });
  it('a UUID without nonce proof cannot authorize a flow mutation', async () => {
    h.flows.resetPassword.mockImplementation(async (_input, client) => {
      if (!client.proof)
        throw new UnauthorizedException({ code: 'AUTH_FLOW_INVALID' });
      return { body: { state: 'password_changed' } };
    });
    const response = await anonymous('password/reset', {
      flowId,
      operationId,
      tokenHash: 'a'.repeat(64),
      newPassword: 'new-password-strong',
    });
    expect(response.status).toBe(401);
    expect(response.headers['set-cookie']).toBeUndefined();
  });
  it('the old raw-Supabase provisioning route is not mounted', async () => {
    expect(
      (
        await request(h.app.getHttpServer())
          .post('/api/auth/register/learner')
          .set('Authorization', 'Bearer raw-provider-access')
          .send({})
      ).status,
    ).toBe(404);
  });
});
