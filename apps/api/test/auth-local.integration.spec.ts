import { randomBytes, randomUUID } from 'node:crypto';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { Pool } from 'pg';
import { decodeJwt } from 'jose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { AuthModule } from '../src/auth/auth.module.js';
import { SessionRevocationService } from '../src/auth/session-revocation.service.js';
import { SessionValidityService } from '../src/auth/session-validity.service.js';
import { ProvisioningModule } from '../src/auth/provisioning/provisioning.module.js';
import { PrismaModule } from '../src/prisma/prisma.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

const enabled = process.env.AUTH02_LOCAL_INTEGRATION === '1';
const origin = 'https://127.0.0.1:3000';
type Tokens = { access_token: string; refresh_token: string };

describe.runIf(enabled)('AUTH-02 real GoTrue + PostgreSQL + Nest integration (disposable Docker only)', () => {
  let app: INestApplication;
  let admin: Pool;
  let runtime: Pool;
  let prisma: PrismaService;
  let revocations: SessionRevocationService;
  let validity: SessionValidityService;
  let email: string;
  let password: string;
  let ownerId: string;
  const base = process.env.AUTH02_TEST_SUPABASE_URL!;

  async function auth(path: string, body?: unknown, access?: string) {
    return fetch(`${base}/auth/v1/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', ...(access ? { Authorization: `Bearer ${access}` } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(12000),
    });
  }

  async function login(): Promise<Tokens> {
    const result = await auth('token?grant_type=password', { email, password });
    const body = await result.json();
    expect(result.status, String(body.msg ?? body.message ?? 'real GoTrue password grant')).toBe(200);
    return body;
  }

  function identity(tokens: Tokens) {
    const claims = decodeJwt(tokens.access_token);
    return { authUserId: claims.sub!, sessionId: claims.session_id as string };
  }

  function me(tokens: Tokens) {
    return request(app.getHttpServer()).get('/api/auth/me').set('Authorization', `Bearer ${tokens.access_token}`);
  }

  beforeAll(async () => {
    const dbUrl = new URL(process.env.AUTH02_TEST_DATABASE_URL!);
    const runtimeUrl = new URL(process.env.AUTH02_TEST_RUNTIME_DATABASE_URL!);
    const apiUrl = new URL(base);
    if (dbUrl.hostname !== '127.0.0.1' || dbUrl.pathname !== '/auth02_test' ||
      runtimeUrl.hostname !== dbUrl.hostname || runtimeUrl.port !== dbUrl.port || runtimeUrl.pathname !== dbUrl.pathname ||
      runtimeUrl.username !== 'tnm_backend' || apiUrl.hostname !== '127.0.0.1' || apiUrl.protocol !== 'https:' ||
      !process.env.AUTH02_TEST_RUN_ID?.startsWith('auth02-disposable-')) {
      throw new Error('Only the labelled disposable local runner is permitted');
    }
    admin = new Pool({ connectionString: dbUrl.href });
    runtime = new Pool({ connectionString: runtimeUrl.href });
    const marker = await admin.query('SELECT run_id FROM public.auth02_test_environment');
    expect(marker.rows).toEqual([{ run_id: process.env.AUTH02_TEST_RUN_ID }]);
    const role = await runtime.query('SELECT current_user AS name, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user');
    expect(role.rows).toEqual([{ name: 'tnm_backend', rolsuper: false, rolbypassrls: false }]);
    const config = new ConfigService({
      NODE_ENV: 'production', SUPABASE_URL: base, SUPABASE_PUBLISHABLE_KEY: 'local-test-public-key',
      DATABASE_URL: runtimeUrl.href, AUTH_SESSION_REGISTRY_MODE: 'enforced', AUTH_SESSION_ADMISSION_READY: 'true',
      FRONTEND_URL: origin, APP_ORIGIN: origin, CSRF_HMAC_KEY: randomBytes(32).toString('base64url'),
    });
    const module = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), PrismaModule, AuthModule, ProvisioningModule],
    }).overrideProvider(ConfigService).useValue(config).compile();
    app = module.createNestApplication();
    // Simulate a lost response only AFTER the real logout-all transaction has returned.
    app.use((req: import('express').Request, res: import('express').Response, next: () => void) => {
      if (req.path === '/api/auth/logout-all' && req.get('x-auth02-drop-response') === '1') {
        res.json = () => { req.socket.destroy(); return res; };
      }
      next();
    });
    app.use(cookieParser());
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.init();
    prisma = app.get(PrismaService);
    revocations = app.get(SessionRevocationService);
    validity = app.get(SessionValidityService);
  }, 30000);

  beforeEach(async () => {
    expect((await admin.query('SELECT run_id FROM public.auth02_test_environment')).rows)
      .toEqual([{ run_id: process.env.AUTH02_TEST_RUN_ID }]);
    // Persistent admission buckets are shared across app instances; isolate independent test cases only.
    await admin.query('DELETE FROM tnm_private.api_rate_limit_buckets');
    email = `auth02-${randomUUID()}@example.test`;
    password = randomBytes(20).toString('hex');
    const response = await auth('admin/users', { email, password, email_confirm: true }, process.env.AUTH02_TEST_ADMIN_TOKEN);
    expect(response.status).toBe(200);
    const user = await response.json();
    ownerId = user.id;
    await admin.query('INSERT INTO public.users (auth_user_id, role, full_name, display_name, email) VALUES ($1, $2, $3, $3, $4)',
      [ownerId, 'learner', 'Auth integration test', email]);
    expect(await prisma.public_users.findUnique({ where: { auth_user_id_role: { auth_user_id: ownerId, role: 'learner' } }, select: { role: true, status: true } }))
      .toEqual({ role: 'learner', status: 'active' });
  });

  afterAll(async () => {
    if (app) await app.close();
    if (prisma) await prisma.$disconnect();
    if (admin) await admin.end();
    if (runtime) await runtime.end();
  });

  it('admits a real GoTrue password session exactly once and keeps its immutable binding through refresh', async () => {
    const tokens = await login();
    const id = identity(tokens);
    expect(id.authUserId).toBe(ownerId);
    const first = await admin.query('SELECT * FROM public.app_session_bindings WHERE session_id = $1', [id.sessionId]);
    expect(first.rowCount).toBe(1);
    expect(first.rows[0].revoked_at).toBeNull();
    const rotated = await auth('token?grant_type=refresh_token', { refresh_token: tokens.refresh_token });
    expect(rotated.status).toBe(200);
    const refreshed = await rotated.json();
    expect(identity(refreshed)).toEqual(id);
    expect((await admin.query('SELECT * FROM public.app_session_bindings WHERE session_id = $1', [id.sessionId])).rows).toEqual(first.rows);
    expect((await me(refreshed)).status).toBe(200);
  });

  it.each(['learner', 'tutor'])('real Supabase signup followed by %s app provisioning creates only that minimal profile', async role => {
    const signup = await auth('signup', { email: `signup-${randomUUID()}@example.test`, password: randomBytes(20).toString('hex') });
    expect(signup.status).toBe(200);
    const session = await signup.json();
    expect(typeof session.access_token).toBe('string');
    const created = await request(app.getHttpServer()).post(`/api/auth/register/${role}`)
      .set('Authorization', `Bearer ${session.access_token}`).send({ displayName: 'Real signup integration' });
    expect(created.status).toBe(200); expect(created.body.user.role).toBe(role);
    const account = await admin.query('SELECT role, status, identity_verification_status FROM public.users WHERE auth_user_id=$1', [session.user.id]);
    expect(account.rows).toEqual([{ role, status: 'active', identity_verification_status: 'unverified' }]);
    if (role === 'tutor') {
      const tutor = await admin.query('SELECT moderation_status FROM public.tutor_profiles WHERE user_id=$1', [created.body.user.id]);
      expect(tutor.rows).toEqual([{ moderation_status: 'pending' }]);
    }
    expect((await request(app.getHttpServer()).post(`/api/auth/register/${role}`)
      .set('Authorization', `Bearer ${session.access_token}`).send({ displayName: 'Injected', role: 'admin', verified: true })).status).toBe(400);
    expect((await request(app.getHttpServer()).post(`/api/auth/register/${role === 'learner' ? 'tutor' : 'learner'}`)
      .set('Authorization', `Bearer ${session.access_token}`).send({ displayName: 'Role escalation' })).status).toBe(409);
  });

  it('changes the password through real reauthentication, rejects wrong password, and closes all temporary/older sessions', async () => {
    const old = await login();
    const next = randomBytes(20).toString('hex');
    const endpoint = () => request(app.getHttpServer()).post('/api/auth/password/change')
      .set('Authorization', `Bearer ${old.access_token}`);
    expect((await endpoint().send({ currentPassword: 'wrong-password', newPassword: next })).status).toBe(401);
    expect((await me(old)).status).toBe(200);
    for (const newPassword of ['x', password]) {
      expect((await endpoint().send({ currentPassword: password, newPassword })).status).toBe(400);
      expect((await me(old)).status).toBe(200);
    }
    expect((await endpoint().send({ currentPassword: password, newPassword: next })).status).toBe(204);
    expect((await auth('token?grant_type=password', { email, password })).status).toBe(400);
    expect((await me(old)).status).toBe(401);
    expect((await admin.query('SELECT id FROM auth.sessions WHERE user_id=$1', [ownerId])).rowCount).toBe(0);
    password = next;
    expect((await me(await login())).status).toBe(200);
  });

  it('concurrent app provisioning creates one account and one minimal role profile', async () => {
    const signup = await auth('signup', { email: `duplicate-${randomUUID()}@example.test`, password: randomBytes(20).toString('hex') });
    expect(signup.status).toBe(200);
    const session = await signup.json();
    const results = await Promise.all(Array.from({ length: 4 }, () => request(app.getHttpServer())
      .post('/api/auth/register/learner').set('Authorization', `Bearer ${session.access_token}`)
      .send({ displayName: 'Concurrent provisioning' })));
    expect(results.map(result => result.status)).toEqual([200,200,200,200]);
    expect(new Set(results.map(result => result.body.user.id)).size).toBe(1);
    const account = await admin.query('SELECT id, role, identity_verification_status FROM public.users WHERE auth_user_id=$1', [session.user.id]);
    expect(account.rowCount).toBe(1);
    expect(account.rows[0]).toMatchObject({ role: 'learner', identity_verification_status: 'unverified' });
    expect((await admin.query('SELECT user_id FROM public.learner_profiles WHERE user_id=$1', [account.rows[0].id])).rowCount).toBe(1);
    expect((await admin.query('SELECT id FROM public.tutor_profiles WHERE user_id=$1', [account.rows[0].id])).rowCount).toBe(0);
  });

  it('consumes a real provider recovery token exactly once, updates password, and revokes recovery and older sessions', async () => {
    const old = await login();
    const generated = await auth('admin/generate_link', { type: 'recovery', email }, process.env.AUTH02_TEST_ADMIN_TOKEN);
    expect(generated.status).toBe(200);
    const capability = await generated.json();
    expect(typeof capability.hashed_token).toBe('string');
    const bootstrap = await request(app.getHttpServer()).get('/api/auth/csrf');
    const headers: unknown = bootstrap.headers['set-cookie'];
    if (!Array.isArray(headers) || typeof headers[0] !== 'string') throw new Error('Missing CSRF cookie');
    const next = randomBytes(20).toString('hex');
    const reset = () => request(app.getHttpServer()).post('/api/auth/password/reset').set('Origin', origin)
      .set('Cookie', headers[0].split(';')[0]).set('X-CSRF-Token', bootstrap.body.csrfToken)
      .send({ tokenHash: capability.hashed_token, newPassword: next });
    expect((await reset()).status).toBe(204);
    expect((await reset()).status).toBe(401);
    expect((await me(old)).status).toBe(401);
    expect((await admin.query('SELECT id FROM auth.sessions WHERE user_id=$1', [ownerId])).rowCount).toBe(0);
    password = next;
    expect((await me(await login())).status).toBe(200);
  });

  it('verifies a real provider-generated email token without establishing an API session or granting role', async () => {
    const signupEmail = `email-verify-${randomUUID()}@example.test`;
    const signupPassword = randomBytes(20).toString('hex');
    const generated = await auth('admin/generate_link', { type: 'signup', email: signupEmail, password: signupPassword },
      process.env.AUTH02_TEST_ADMIN_TOKEN);
    expect(generated.status).toBe(200);
    const capability = await generated.json();
    const bootstrap = await request(app.getHttpServer()).get('/api/auth/csrf');
    const headers: unknown = bootstrap.headers['set-cookie'];
    if (!Array.isArray(headers) || typeof headers[0] !== 'string') throw new Error('Missing CSRF cookie');
    const verify = () => request(app.getHttpServer()).post('/api/auth/email/verify').set('Origin', origin)
      .set('Cookie', headers[0].split(';')[0]).set('X-CSRF-Token', bootstrap.body.csrfToken)
      .send({ tokenHash: capability.hashed_token });
    expect((await verify()).status).toBe(204);
    expect((await verify()).status).toBe(401);
    const providerUser = await auth(`admin/users/${capability.id}`, undefined, process.env.AUTH02_TEST_ADMIN_TOKEN);
    const verifiedUser = await providerUser.json();
    expect(verifiedUser.email_confirmed_at).not.toBeNull();
    expect((await admin.query('SELECT id FROM auth.sessions WHERE user_id=$1', [capability.id])).rowCount).toBe(0);
    expect((await admin.query('SELECT role FROM public.users WHERE auth_user_id=$1', [capability.id])).rows).toEqual([]);
  });

  it('Web login/refresh/logout preserves secure cookies and CSRF and physically removes only that upstream session', async () => {
    const csrf = await request(app.getHttpServer()).get('/api/auth/csrf');
    const csrfCookie = (csrf.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
    const response = await request(app.getHttpServer()).post('/api/auth/login')
      .set('Origin', origin).set('X-CSRF-Token', csrf.body.csrfToken).set('Cookie', csrfCookie).send({ email, password });
    expect(response.status).toBe(200);
    const cookies = response.headers['set-cookie'] as unknown as string[];
    for (const cookie of cookies) { expect(cookie).toContain('HttpOnly'); expect(cookie).toContain('Secure'); }
    const accessCookie = cookies.find((cookie) => cookie.startsWith('__Host-tnm_access='))!.split(';')[0];
    const token = { access_token: accessCookie.slice(accessCookie.indexOf('=') + 1), refresh_token: '' };
    expect((await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', accessCookie)).status).toBe(200);
    expect((await request(app.getHttpServer()).post('/api/auth/logout').set('Origin', origin).set('Cookie', accessCookie).send({})).status).toBe(403);
    const anonymous = await request(app.getHttpServer()).get('/api/auth/csrf');
    const refreshCookie = cookies.find((cookie) => cookie.startsWith('__Secure-tnm_refresh='))!.split(';')[0];
    const refresh = await request(app.getHttpServer()).post('/api/auth/refresh').set('Origin', origin)
      .set('X-CSRF-Token', anonymous.body.csrfToken)
      .set('Cookie', `${refreshCookie}; ${(anonymous.headers['set-cookie'] as unknown as string[])[0].split(';')[0]}`).send({});
    expect(refresh.status).toBe(200);
    const rotatedCookies = refresh.headers['set-cookie'] as unknown as string[];
    const logout = await request(app.getHttpServer()).post('/api/auth/logout').set('Origin', origin)
      .set('X-CSRF-Token', refresh.body.csrfToken).set('Cookie', rotatedCookies.map((c) => c.split(';')[0]).join('; ')).send({});
    expect(logout.status).toBe(204);
    expect(String(logout.headers['set-cookie'])).toContain('__Host-tnm_access=;');
    expect((await me(token)).status).toBe(401);
    expect((await admin.query('SELECT id FROM auth.sessions WHERE id = $1', [identity(token).sessionId])).rowCount).toBe(0);
    const afterLogout = await request(app.getHttpServer()).get('/api/auth/csrf');
    const deniedRefresh = await request(app.getHttpServer()).post('/api/auth/refresh').set('Origin', origin)
      .set('X-CSRF-Token', afterLogout.body.csrfToken)
      .set('Cookie', `${refreshCookie}; ${(afterLogout.headers['set-cookie'] as unknown as string[])[0].split(';')[0]}`).send({});
    expect(deniedRefresh.status).toBe(401);
    expect(String(deniedRefresh.headers['set-cookie'])).toContain('__Secure-tnm_refresh=;');
  });

  it('revoke-one blocks old access/refresh while another device remains valid; upstream logout is genuinely confirmed', async () => {
    const first = await login();
    const second = await login();
    const response = await request(app.getHttpServer()).post('/api/auth/logout').set('Authorization', `Bearer ${first.access_token}`).send({});
    expect(response.status).toBe(204);
    expect((await me(first)).status).toBe(401);
    expect((await me(second)).status).toBe(200);
    expect((await auth('token?grant_type=refresh_token', { refresh_token: first.refresh_token })).status).toBe(400);
    expect((await auth('token?grant_type=refresh_token', { refresh_token: second.refresh_token })).status).toBe(200);
    expect((await admin.query('SELECT id FROM auth.sessions WHERE id = $1', [identity(first).sessionId])).rowCount).toBe(0);
  });

  it('Hook denies revoked refresh before token issuance without pretending local-only revocation deleted upstream tokens', async () => {
    const tokens = await login();
    await revocations.revokeSession(identity(tokens));
    const response = await auth('token?grant_type=refresh_token', { refresh_token: tokens.refresh_token });
    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body.access_token).toBeUndefined();
    expect((await admin.query('SELECT id FROM auth.sessions WHERE id = $1', [identity(tokens).sessionId])).rowCount).toBe(1);
    expect((await me(tokens)).status).toBe(401);
  });

  it('lost logout-all HTTP response is safely retried using the same receipt without revoking fresh login', async () => {
    const old = await login();
    const second = await login();
    const operationId = randomUUID();
    await expect(request(app.getHttpServer()).post('/api/auth/logout-all')
      .set('Authorization', `Bearer ${old.access_token}`).set('x-auth02-drop-response', '1').send({ operationId }))
      .rejects.toMatchObject({ code: 'ECONNRESET' });
    const receipt = await admin.query('SELECT resulting_generation FROM public.app_session_revoke_all_operations WHERE auth_user_id = $1 AND operation_id = $2', [ownerId, operationId]);
    expect(receipt.rowCount).toBe(1);
    expect((await request(app.getHttpServer()).post('/api/auth/logout-all')
      .set('Authorization', `Bearer ${old.access_token}`).send({ operationId })).status).toBe(401);
    const fresh = await login();
    const retry = await request(app.getHttpServer()).post('/api/auth/logout-all')
      .set('Authorization', `Bearer ${fresh.access_token}`).send({ operationId });
    expect(retry.status).toBe(200);
    expect(retry.body.generation).toBe(receipt.rows[0].resulting_generation);
    expect(retry.body.upstreamRevocation.status).toBe('not_confirmed');
    expect((await me(fresh)).status).toBe(200);
    for (const tokens of [old, second]) {
      expect((await me(tokens)).status).toBe(401);
      expect((await auth('token?grant_type=refresh_token', { refresh_token: tokens.refresh_token })).status).toBe(401);
      expect((await admin.query('SELECT id FROM auth.sessions WHERE id = $1', [identity(tokens).sessionId])).rowCount).toBe(1);
    }
    expect((await auth('token?grant_type=refresh_token', { refresh_token: fresh.refresh_token })).status).toBe(200);
    const csrf = await request(app.getHttpServer()).get('/api/auth/csrf/session')
      .set('Cookie', `__Host-tnm_access=${fresh.access_token}`);
    expect(csrf.status).toBe(200);
    const webRetry = await request(app.getHttpServer()).post('/api/auth/logout-all').set('Origin', origin)
      .set('X-CSRF-Token', csrf.body.csrfToken)
      .set('Cookie', `__Host-tnm_access=${fresh.access_token}; ${(csrf.headers['set-cookie'] as unknown as string[])[0].split(';')[0]}`)
      .send({ operationId });
    expect(webRetry.status).toBe(200);
    expect(webRetry.headers['cache-control']).toBe('no-store');
    expect(webRetry.body.generation).toBe(receipt.rows[0].resulting_generation);
    expect(webRetry.headers['set-cookie'], 'retry must not clear the new Web session cookies').toBeUndefined();
    expect((await me(fresh)).status).toBe(200);
  });

  it('concurrent same-operation revoke-all writes one receipt and advances generation exactly once', async () => {
    const tokens = await login();
    const before = await admin.query('SELECT generation FROM public.app_session_generation WHERE id = 1');
    const operation = randomUUID();
    const results = await Promise.all([revocations.revokeAllSessions(identity(tokens), operation), revocations.revokeAllSessions(identity(tokens), operation)]);
    expect(results[0]).toEqual(results[1]);
    expect(results[0].generation).toBe(BigInt(before.rows[0].generation) + 1n);
    expect((await admin.query('SELECT * FROM public.app_session_revoke_all_operations WHERE auth_user_id = $1 AND operation_id = $2', [ownerId, operation])).rowCount).toBe(1);
  });

  it('real login racing revoke-all obeys generation ordering; only admission at/after the barrier remains valid', async () => {
    const old = await login();
    const [fresh] = await Promise.all([login(), revocations.revokeAllSessions(identity(old), randomUUID())]);
    const state = await admin.query('SELECT b.admission_generation, u.min_generation FROM public.app_session_bindings b JOIN public.app_session_user_barriers u USING (auth_user_id) WHERE session_id = $1', [identity(fresh).sessionId]);
    const admittedAfter = BigInt(state.rows[0].admission_generation) >= BigInt(state.rows[0].min_generation);
    expect((await me(fresh)).status).toBe(admittedAfter ? 200 : 401);
    expect((await me(old)).status).toBe(401);
    expect((await me(await login())).status).toBe(200);
  });

  it('real refresh racing revoke-one cannot resurrect the committed binding', async () => {
    const old = await login();
    const [refresh] = await Promise.all([auth('token?grant_type=refresh_token', { refresh_token: old.refresh_token }), revocations.revokeSession(identity(old))]);
    expect([200, 401]).toContain(refresh.status);
    if (refresh.status === 200) expect((await me(await refresh.json())).status).toBe(401);
    expect((await me(old)).status).toBe(401);
    expect((await auth('token?grant_type=refresh_token', { refresh_token: old.refresh_token })).status).toBe(401);
  });

  it('runtime role enforces RLS, ownership and immutable bindings without superuser/managed-table writes', async () => {
    const tokens = await login();
    const id = identity(tokens);
    await expect(revocations.revokeSession({ ...id, authUserId: randomUUID() })).rejects.toMatchObject({ status: 401 });
    await validity.assertRegisteredSession(id);
    await revocations.revokeSession(id);
    await expect(runtime.query('UPDATE public.app_session_bindings SET revoked_at = NULL WHERE session_id = $1', [id.sessionId])).rejects.toMatchObject({ code: '23514' });
    await expect(runtime.query('UPDATE public.app_session_bindings SET admission_generation = admission_generation + 1 WHERE session_id = $1', [id.sessionId])).rejects.toMatchObject({ code: '42501' });
    await expect(runtime.query('DELETE FROM public.app_session_bindings WHERE session_id = $1', [id.sessionId])).rejects.toMatchObject({ code: '42501' });
    await expect(runtime.query('SELECT public.auth02_session_admission($1::jsonb)', ['{}'])).rejects.toMatchObject({ code: '42501' });
    await expect(runtime.query('DELETE FROM auth.sessions WHERE id = $1', [id.sessionId])).rejects.toMatchObject({ code: '42501' });
    await expect(validity.assertRegisteredSession(id)).rejects.toMatchObject({ status: 401 });
  });

  it('actual registry permission failure fails closed with 503 and recovers after privileges return', async () => {
    const tokens = await login();
    await admin.query('REVOKE SELECT ON public.app_session_bindings FROM tnm_backend');
    try {
      const response = await me(tokens);
      expect(response.status).toBe(503);
      expect(response.body.message).toBe('Session revocation verification unavailable');
      expect(JSON.stringify(response.body)).not.toContain('permission denied');
    } finally {
      await admin.query('GRANT SELECT ON public.app_session_bindings TO tnm_backend');
    }
    expect((await me(tokens)).status).toBe(200);
  });

  it('AUTH-LOOKUP-001 reads only session ownership/expiry across the Auth owner boundary', async () => {
    const tokens = await login();
    const id = identity(tokens);
    expect((await admin.query(`SELECT relowner::regrole::text AS owner FROM pg_class
      WHERE oid='auth.sessions'::regclass`)).rows).toEqual([{ owner: 'supabase_auth_admin' }]);
    expect((await admin.query("SELECT current_setting('supautils.policy_grants') AS policies")).rows)
      .toEqual([{ policies: '{}' }]);
    expect((await admin.query(`SELECT r.rolname AS owner, r.rolsuper, r.rolbypassrls, p.prosecdef, p.provolatile, p.proconfig
      FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner
      WHERE p.oid='public.auth02_session_lookup(uuid)'::regprocedure`)).rows).toEqual([
      { owner: 'postgres', rolsuper: false, rolbypassrls: true, prosecdef: true, provolatile: 's', proconfig: ['search_path=pg_catalog'] },
    ]);
    const operator = await admin.connect();
    try {
      await operator.query('BEGIN');
      await operator.query('SET LOCAL ROLE postgres');
      // Cloud postgres can read Auth, but cannot install policies on Auth-owned tables.
      await expect(operator.query('CREATE POLICY auth_lookup_owner_probe ON auth.sessions FOR SELECT USING (true)'))
        .rejects.toMatchObject({ code: '42501' });
    } finally { await operator.query('ROLLBACK'); operator.release(); }
    await expect(runtime.query('ALTER FUNCTION public.auth02_session_lookup(uuid) OWNER TO tnm_backend'))
      .rejects.toMatchObject({ code: '42501' });
    const result = await runtime.query('SELECT * FROM public.auth02_session_lookup($1::uuid)', [id.sessionId]);
    expect(result.rows).toEqual([{ auth_user_id: ownerId, not_after: null }]);
    expect((await runtime.query('SELECT * FROM public.auth02_session_lookup($1::uuid)', [randomUUID()])).rows).toEqual([]);
    for (const role of ['anon', 'authenticated', 'service_role', 'supabase_auth_admin']) {
      expect((await admin.query(`SELECT has_function_privilege($1,'public.auth02_session_lookup(uuid)','EXECUTE') AS allowed`, [role])).rows)
        .toEqual([{ allowed: false }]);
      const client = await admin.connect();
      try {
        await client.query('BEGIN');
        await client.query(`SET LOCAL ROLE ${role}`);
        await expect(client.query('SELECT * FROM public.auth02_session_lookup($1::uuid)', [id.sessionId]))
          .rejects.toMatchObject({ code: '42501' });
      } finally { await client.query('ROLLBACK'); client.release(); }
    }
    // Prove the API does not depend on backend access to the managed table.
    await admin.query('REVOKE SELECT (id,user_id,not_after) ON auth.sessions FROM tnm_backend');
    try {
      await expect(runtime.query('SELECT id FROM auth.sessions LIMIT 1')).rejects.toMatchObject({ code: '42501' });
      await validity.assertRegisteredSession(id);
      expect((await me(tokens)).status).toBe(200);
      await revocations.revokeSession(id);
      expect((await me(tokens)).status).toBe(401);
    } finally {
      // The complete production migrations grant accessor EXECUTE, never direct Auth reads.
      // Preserve that baseline rather than granting permissions that did not exist before this test.
      await admin.query('REVOKE SELECT (id,user_id,not_after) ON auth.sessions FROM tnm_backend');
    }
  });

  it('AUTH-LOOKUP-001 accessor permission failure denies API and revocation with 503', async () => {
    const tokens = await login();
    const id = identity(tokens);
    await admin.query('REVOKE EXECUTE ON FUNCTION public.auth02_session_lookup(uuid) FROM tnm_backend');
    try {
      const response = await me(tokens);
      expect(response.status).toBe(503);
      expect(response.body.message).toBe('Session validation unavailable');
      expect(JSON.stringify(response.body)).not.toContain('permission denied');
      await expect(revocations.revokeSession(id)).rejects.toMatchObject({ status: 503 });
      expect((await admin.query('SELECT revoked_at FROM public.app_session_bindings WHERE session_id=$1', [id.sessionId])).rows)
        .toEqual([{ revoked_at: null }]);
    } finally { await admin.query('GRANT EXECUTE ON FUNCTION public.auth02_session_lookup(uuid) TO tnm_backend'); }
    expect((await me(tokens)).status).toBe(200);
  });
});
