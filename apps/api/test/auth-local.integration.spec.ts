import { AuthScopeMiddleware } from '../src/auth/auth-scope.js';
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
import type { AppSessionClaims } from '../src/auth/app-session-token.js';
import { AccountSessionService } from '../src/auth/account-session.service.js';
import { SessionValidityService } from '../src/auth/session-validity.service.js';
import { ProvisioningModule } from '../src/auth/provisioning/provisioning.module.js';
import { PrismaModule } from '../src/prisma/prisma.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { loginV5Fixture, seedV5Fixture, v5Headers, type V5FixtureSession } from './v5-session-fixture.js';

const enabled = process.env.AUTH02_LOCAL_INTEGRATION === '1';
const origin = 'https://127.0.0.1:3000';
type Tokens = { access_token: string; refresh_token: string; account_id: string; account_context: string; role: 'learner' | 'tutor' };

describe.runIf(enabled)('AUTH-02 real GoTrue + PostgreSQL + Nest integration (disposable Docker only)', () => {
  let app: INestApplication;
  let admin: Pool;
  let runtime: Pool;
  let prisma: PrismaService;
  let sessions: AccountSessionService;
  let validity: SessionValidityService;
  let email: string;
  let password: string;
  let ownerId: string;
  let learnerId: string;
  const base = process.env.AUTH02_TEST_SUPABASE_URL!;

  async function auth(path: string, body?: unknown, access?: string) {
    return fetch(`${base}/auth/v1/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', ...(access ? { Authorization: `Bearer ${access}` } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(12000),
    });
  }

  async function login(role: 'learner' | 'tutor' = 'learner', loginPassword = password): Promise<Tokens> {
    const accountId = role === 'learner' ? learnerId : (await admin.query<{ id: string }>(
      'SELECT id FROM public.users WHERE auth_user_id=$1 AND role=$2', [ownerId, role])).rows[0]?.id;
    if (!accountId) throw new Error(`Missing ${role} V5 fixture account`);
    const fixture = await loginV5Fixture({ app, admin, authUserId: ownerId, userId: accountId, email,
      password: loginPassword, role });
    const tokens = { access_token: fixture.token, refresh_token: fixture.refreshToken,
      account_id: fixture.accountId, account_context: fixture.accountContext, role };
    return tokens;
  }

  function refreshV5(tokens: Tokens, operationId = randomUUID()) {
    return request(app.getHttpServer()).post('/api/auth/refresh').set('X-TNM-Client', 'native')
      .set('X-Account-Id', tokens.account_id).set('X-Account-Context', tokens.account_context)
      .send({ refreshToken: tokens.refresh_token, operationId });
  }

  function identity(tokens: Tokens): AppSessionClaims {
    const claims = decodeJwt(tokens.access_token);
    return { authUserId: claims.uid as string, accountId: claims.aid as string, sessionId: claims.sid as string,
      context: claims.ctx as string, grantId: claims.gid as string, loginMethod: claims.method as AppSessionClaims['loginMethod'],
      credentialRevision: claims.cr as string, grantRevision: claims.gr as string };
  }

  function me(tokens: Tokens) {
    const actor: V5FixtureSession = { token: tokens.access_token, accountId: tokens.account_id, accountContext: tokens.account_context };
    return request(app.getHttpServer()).get('/api/auth/me').set(v5Headers(actor));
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
    const scope = new AuthScopeMiddleware();
    app.use(scope.use.bind(scope));
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.init();
    prisma = app.get(PrismaService);
    sessions = app.get(AccountSessionService);
    validity = app.get(SessionValidityService);
  }, 30000);

  beforeEach(async () => {
    expect((await admin.query('SELECT run_id FROM public.auth02_test_environment')).rows)
      .toEqual([{ run_id: process.env.AUTH02_TEST_RUN_ID }]);
    // Persistent admission buckets are shared across app instances; isolate independent test cases only.
    await admin.query('DELETE FROM tnm_private.api_rate_limit_buckets');
    email = `auth02-${randomUUID()}@example.test`;
    password = randomBytes(20).toString('hex');
    const setup = await admin.connect();
    let user: { id: string };
    try {
      await setup.query('BEGIN');
      await setup.query("SELECT pg_advisory_xact_lock(hashtextextended('tnm-auth-v5-fixture-phone', 0))");
      const available = await setup.query<{ phone: string }>(`
        SELECT '1' || area || '55501' || lpad(number::text,2,'0') AS phone
        FROM unnest($1::text[]) AS area CROSS JOIN generate_series(0,99) AS number
        WHERE NOT EXISTS(SELECT 1 FROM auth.users a WHERE ltrim(a.phone,'+')='1' || area || '55501' || lpad(number::text,2,'0'))
        ORDER BY area,number LIMIT 1
      `, [['202','206','212','213','312','415','617','650']]);
      if (!available.rows[0]) throw new Error('Local Auth phone fixture is unavailable');
      const response = await auth('admin/users', { email, password, email_confirm: true,
        phone: '+' + available.rows[0].phone, phone_confirm: true }, process.env.AUTH02_TEST_ADMIN_TOKEN);
      expect(response.status).toBe(200);
      user = await response.json();
      await setup.query('COMMIT');
    } catch (error) {
      await setup.query('ROLLBACK');
      throw error;
    } finally { setup.release(); }
    ownerId = user.id;
    const account = await admin.query<{ id: string }>('INSERT INTO public.users (auth_user_id, role, full_name, display_name, email) VALUES ($1, $2, $3, $3, $4) RETURNING id',
      [ownerId, 'learner', 'Auth integration test', email]);
    learnerId = account.rows[0].id;
    await seedV5Fixture({ admin, authUserId: ownerId, userId: learnerId, email, password, role: 'learner' });
    expect(await prisma.public_users.findUnique({ where: { auth_user_id_role: { auth_user_id: ownerId, role: 'learner' } }, select: { role: true, status: true } }))
      .toEqual({ role: 'learner', status: 'active' });
  });

  afterAll(async () => {
    if (app) await app.close();
    if (prisma) await prisma.$disconnect();
    if (admin) await admin.end();
    if (runtime) await runtime.end();
  });

  it('admits a real V5 UID password login exactly once and keeps its account binding through refresh', async () => {
    const tokens = await login();
    const id = identity(tokens);
    expect(id.authUserId).toBe(ownerId);
    const first = await admin.query('SELECT * FROM public.app_session_bindings WHERE session_id = $1', [id.sessionId]);
    expect(first.rowCount).toBe(1);
    expect(first.rows[0].session_kind).toBe('account');
    expect(first.rows[0].revoked_at).toBeNull();
    const rotated = await refreshV5(tokens);
    expect(rotated.status).toBe(200);
    const refreshed: Tokens = { access_token: rotated.body.tokens.accessToken, refresh_token: rotated.body.tokens.refreshToken,
      account_id: tokens.account_id, account_context: tokens.account_context, role: tokens.role };
    expect(identity(refreshed)).toEqual(id);
    expect((await admin.query('SELECT * FROM public.app_session_bindings WHERE session_id = $1', [id.sessionId])).rows).toEqual(first.rows);
    expect((await admin.query('SELECT account_id,context_id FROM tnm_private.account_session_contexts WHERE session_id=$1', [id.sessionId])).rows)
      .toEqual([{ account_id: learnerId, context_id: tokens.account_context }]);
    expect((await me(refreshed)).status).toBe(200);
  });

  let contact = 0;
  async function provision(role: 'learner' | 'tutor') {
    const email = 'v5-provision-' + randomUUID() + '@example.test';
    const password = randomBytes(20).toString('hex');
    const created = await auth('admin/users', { email, password, email_confirm:true, phone:'+141555501'+String(contact++).padStart(2,'0'), phone_confirm:true },process.env.AUTH02_TEST_ADMIN_TOKEN);
    expect(created.status).toBe(200);
    const uid = (await created.json()).id;
    const post = (path:string) => request(app.getHttpServer()).post('/api/auth/signup'+path).set('X-TNM-Client','native');
    const start = await post('').send({operationId:randomUUID(),role,method:'email_password',email,password}).expect(201);
    expect(start.body.nextStep).toBe('email_verification');
    const flow = { flowId: start.body.flowId, flowNonce:start.body.flowNonce };
    expect((await admin.query('SELECT id FROM public.users WHERE auth_user_id=$1',[uid])).rows).toEqual([]);
    const proof = await auth('admin/generate_link',{type:'recovery',email},process.env.AUTH02_TEST_ADMIN_TOKEN);
    expect(proof.status).toBe(200);
    const verified = await post('/verify').send({...flow,tokenHash:(await proof.json()).hashed_token}).expect(200);
    expect(verified.body.nextStep).toBe('ready_to_complete');
    return {uid,complete:(extra:object={})=>post('/complete').send({...flow,...extra})};
  }

  it.each(['learner', 'tutor'] as const)('real Supabase signup followed by %s app provisioning creates only that minimal profile', async role => {
    const {uid,complete}=await provision(role);
    await complete({role:'admin',verified:true}).expect(400);
    const done=await complete().expect(200);
    expect(done.body).toMatchObject({state:'authenticated',accessScope:'onboarding',user:{role}});
    const account = await admin.query('SELECT id,role,status,identity_verification_status FROM public.users WHERE auth_user_id=$1',[uid]);
    expect(account.rows).toEqual([{id:done.body.user.id,role,status:'active',identity_verification_status:'unverified'}]);
    const learner=await admin.query('SELECT user_id FROM public.learner_profiles WHERE user_id=$1',[done.body.user.id]);
    const tutor=await admin.query('SELECT moderation_status FROM public.tutor_profiles WHERE user_id=$1',[done.body.user.id]);
    expect(learner.rows).toEqual(role==='learner'?[{user_id:done.body.user.id}]:[]);
    expect(tutor.rows).toEqual(role==='tutor'?[{moderation_status:'pending'}]:[]);
    await complete({role:role==='tutor'?'learner':'tutor'}).expect(409);
  });

  it('changes the UID password through a V5 session and revokes every role session', async () => {
    const tutorAccount = await admin.query<{ id: string }>(
      "INSERT INTO public.users(auth_user_id,role,full_name,display_name,email) VALUES($1,'tutor',$2,$2,$3) RETURNING id",
      [ownerId, 'Auth integration tutor', email]);
    await seedV5Fixture({ admin, authUserId: ownerId, userId: tutorAccount.rows[0].id, email, password, role: 'tutor' });
    const old = await login();
    const second = await login();
    const oldTutor = await login('tutor');
    const next = randomBytes(20).toString('hex');
    const endpoint = () => request(app.getHttpServer()).post('/api/auth/password/change')
      .set(v5Headers({ token:old.access_token, accountId:old.account_id, accountContext:old.account_context }));
    expect((await endpoint().send({ currentPassword: 'wrong-password', newPassword: next, operationId: randomUUID() })).status).toBe(401);
    expect((await me(old)).status).toBe(200);
    expect((await endpoint().send({ currentPassword: password, newPassword: 'x', operationId: randomUUID() })).status).toBe(400);
    expect((await endpoint().send({ currentPassword: password, newPassword: password, operationId: randomUUID() })).status).toBe(400);
    expect((await me(old)).status).toBe(200);
    expect((await me(second)).status).toBe(200);
    expect((await me(oldTutor)).status).toBe(200);
    expect((await endpoint().send({ currentPassword: password, newPassword: next, operationId: randomUUID() })).status).toBe(204);
    expect((await request(app.getHttpServer()).post('/api/auth/login').set('X-TNM-Client', 'native')
      .send({ email, password, role: 'learner' })).status).toBe(401);
    expect((await request(app.getHttpServer()).post('/api/auth/login').set('X-TNM-Client', 'native')
      .send({ email, password, role: 'tutor' })).status).toBe(401);
    expect((await me(old)).status).toBe(401);
    expect((await me(second)).status).toBe(401);
    expect((await me(oldTutor)).status).toBe(401);
    expect((await admin.query('SELECT account_id FROM tnm_private.auth_v5_session_lookup($1::uuid)', [identity(old).sessionId])).rows).toEqual([]);
    expect((await admin.query('SELECT run_id FROM public.auth02_test_environment')).rows)
      .toEqual([{ run_id: process.env.AUTH02_TEST_RUN_ID }]);
    await admin.query('DELETE FROM tnm_private.api_rate_limit_buckets');
    password = next;
    const newLearner = await login('learner', next);
    const newTutor = await login('tutor', next);
    expect(identity(newLearner).authUserId).toBe(identity(newTutor).authUserId);
    expect(identity(newLearner).accountId).not.toBe(identity(newTutor).accountId);
    expect((await me(newLearner)).status).toBe(200);
    expect((await me(newTutor)).status).toBe(200);
  });

  it('concurrent app provisioning creates one account and one minimal role profile', async () => {
    const {uid,complete}=await provision('learner');
    const results=await Promise.all(Array.from({length:4},()=>complete()));
    const success=results.filter(item=>item.status===200);
    expect(success.length).toBeGreaterThan(0);
    for(const item of results) {
      if(item.status===200) expect(item.body).toEqual(success[0].body);
      else expect(item).toMatchObject({status:409,body:{code:'AUTH_OPERATION_CONFLICT'}});
    }
    await complete().expect(200,success[0].body);
    const id=success[0].body.user.id;
    expect((await admin.query('SELECT id,role,identity_verification_status FROM public.users WHERE auth_user_id=$1',[uid])).rows)
      .toEqual([{id,role:'learner',identity_verification_status:'unverified'}]);
    expect((await admin.query('SELECT user_id FROM public.learner_profiles WHERE user_id=$1',[id])).rows).toEqual([{user_id:id}]);
    expect((await admin.query('SELECT id FROM public.tutor_profiles WHERE user_id=$1',[id])).rows).toEqual([]);
  });

  it('consumes a real recovery proof once in the V5 flow, rotates the UID password and revokes old sessions', async () => {
    const old = await login();
    const sibling = await login();
    const forgot = await request(app.getHttpServer()).post('/api/auth/password/forgot').set('X-TNM-Client', 'native')
      .send({ email, role: 'learner' });
    expect(forgot.status).toBe(202);
    expect(forgot.body).toMatchObject({ state: 'verification_required', kind: 'recovery', purpose: 'recovery' });
    expect(forgot.body.flowId).toMatch(/^[a-f0-9-]{36}$/);
    expect(forgot.body.flowNonce).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const generated = await auth('admin/generate_link', { type: 'recovery', email }, process.env.AUTH02_TEST_ADMIN_TOKEN);
    expect(generated.status).toBe(200);
    const capability = await generated.json();
    expect(typeof capability.hashed_token).toBe('string');
    const next = randomBytes(20).toString('hex');
    const reset = () => request(app.getHttpServer()).post('/api/auth/password/reset').set('X-TNM-Client', 'native')
      .send({ flowId: forgot.body.flowId, flowNonce: forgot.body.flowNonce, tokenHash: capability.hashed_token,
        newPassword: next, operationId: randomUUID() });
    const completed = await reset();
    expect(completed.status, JSON.stringify(completed.body)).toBe(200);
    expect(completed.body.state).toBe('password_changed');
    expect((await reset()).status).not.toBe(200);
    expect((await me(old)).status).toBe(401);
    expect((await me(sibling)).status).toBe(401);
    expect((await admin.query('SELECT account_id FROM tnm_private.auth_v5_session_lookup($1::uuid)', [identity(old).sessionId])).rows).toEqual([]);
    expect((await request(app.getHttpServer()).post('/api/auth/login').set('X-TNM-Client', 'native')
      .send({ email, password, role: 'learner' })).status).toBe(401);
    password = next;
    expect((await me(await login())).status).toBe(200);
  });

  it('validates a GoTrue provider token only at GoTrue and never treats it as a V5 account session', async () => {
    const signupEmail = `email-verify-${randomUUID()}@example.test`;
    const signupPassword = randomBytes(20).toString('hex');
    const generated = await auth('admin/generate_link', { type: 'signup', email: signupEmail, password: signupPassword },
      process.env.AUTH02_TEST_ADMIN_TOKEN);
    expect(generated.status).toBe(200);
    const capability = await generated.json();
    const verify = () => auth('verify', { token_hash: capability.hashed_token, type: 'signup' });
    const verified = await verify();
    expect(verified.status).toBe(200);
    const providerSession = await verified.json();
    expect(typeof providerSession.access_token).toBe('string');
    expect((await verify()).status).not.toBe(200);
    const providerUser = await auth(`admin/users/${capability.id}`, undefined, process.env.AUTH02_TEST_ADMIN_TOKEN);
    const verifiedUser = await providerUser.json();
    expect(verifiedUser.email_confirmed_at).not.toBeNull();
    expect((await admin.query("SELECT session_id FROM public.app_session_bindings WHERE auth_user_id=$1 AND session_kind='account'", [capability.id])).rows).toEqual([]);
    expect((await admin.query('SELECT role FROM public.users WHERE auth_user_id=$1', [capability.id])).rows).toEqual([]);
    expect((await request(app.getHttpServer()).get('/api/auth/me').set('Authorization', `Bearer ${providerSession.access_token}`)).status).toBe(401);
  });

  it('Web V5 role selection, refresh and logout preserve secure cookies, CSRF and the account binding', async () => {
    const csrf = await request(app.getHttpServer()).get('/api/auth/csrf');
    const csrfCookie = (csrf.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
    const selection = await request(app.getHttpServer()).post('/api/auth/login')
      .set('Origin', origin).set('X-CSRF-Token', csrf.body.csrfToken).set('Cookie', csrfCookie).send({ email, password });
    expect(selection.status).toBe(200);
    expect(selection.body.state).toBe('account_selection_required');
    expect(selection.body.accounts).toEqual([{ id: learnerId, role: 'learner', scope: 'business', selectable: true }]);
    const selectionCookies = selection.headers['set-cookie'] as unknown as string[];
    const flowCookie = selectionCookies.find(cookie => cookie.includes('tnm_auth_flow_'))?.split(';')[0];
    expect(flowCookie).toBeTruthy();
    const response = await request(app.getHttpServer()).post('/api/auth/account/select')
      .set('Origin', origin).set('X-CSRF-Token', csrf.body.csrfToken).set('Cookie', `${csrfCookie}; ${flowCookie}`)
      .send({ flowId: selection.body.flowId, accountId: learnerId, operationId: randomUUID() });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ state: 'authenticated', user: { id: learnerId, role: 'learner' } });
    const cookies = response.headers['set-cookie'] as unknown as string[];
    const authCookies = cookies.filter(cookie => cookie.startsWith('__Host-tnm_access=') || cookie.startsWith('__Secure-tnm_refresh='));
    for (const cookie of authCookies) { expect(cookie).toContain('HttpOnly'); expect(cookie).toContain('Secure'); }
    const accessCookie = cookies.find((cookie) => cookie.startsWith('__Host-tnm_access='))!.split(';')[0];
    const refreshCookie = cookies.find((cookie) => cookie.startsWith('__Secure-tnm_refresh='))!.split(';')[0];
    const token: Tokens = { access_token: accessCookie.slice(accessCookie.indexOf('=') + 1), refresh_token: '',
      account_id: learnerId, account_context: response.body.context.context, role: 'learner' };
    expect((await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', accessCookie)).status).toBe(200);
    expect((await request(app.getHttpServer()).post('/api/auth/logout').set('Origin', origin)
      .set('X-Account-Id', learnerId).set('X-Account-Context', response.body.context.context)
      .set('Cookie', accessCookie).send({})).status).toBe(403);
    expect((await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', accessCookie)).status).toBe(200);
    const csrfSession = await request(app.getHttpServer()).get('/api/auth/csrf/session')
      .set('X-Account-Id', learnerId).set('X-Account-Context', response.body.context.context).set('Cookie', accessCookie);
    expect(csrfSession.status).toBe(200);
    const csrfSessionCookie = (csrfSession.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
    const wrongCsrfRefresh = await request(app.getHttpServer()).post('/api/auth/refresh').set('Origin', origin)
      .set('X-CSRF-Token', csrfSession.body.csrfToken).set('Cookie', `${refreshCookie}; ${csrfSessionCookie}`)
      .send({ operationId: randomUUID() });
    expect(wrongCsrfRefresh.status).toBe(403);
    const anonymousCsrf = await request(app.getHttpServer()).get('/api/auth/csrf');
    const anonymousCsrfCookie = (anonymousCsrf.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
    const refresh = await request(app.getHttpServer()).post('/api/auth/refresh').set('Origin', origin)
      .set('X-CSRF-Token', anonymousCsrf.body.csrfToken).set('Cookie', `${refreshCookie}; ${anonymousCsrfCookie}`)
      .send({ operationId: randomUUID() });
    expect(refresh.status).toBe(200);
    const rotatedCookies = refresh.headers['set-cookie'] as unknown as string[];
    const rotatedRefreshCookie = rotatedCookies.find(cookie => cookie.startsWith('__Secure-tnm_refresh='))!.split(';')[0];
    const logout = await request(app.getHttpServer()).post('/api/auth/logout').set('Origin', origin)
      .set('X-Account-Id', learnerId).set('X-Account-Context', response.body.context.context)
      .set('X-CSRF-Token', refresh.body.csrfToken).set('Cookie', rotatedCookies.map((c) => c.split(';')[0]).join('; ')).send({});
    expect(logout.status).toBe(204);
    expect(String(logout.headers['set-cookie'])).toContain('__Host-tnm_access=;');
    expect((await me(token)).status).toBe(401);
    expect((await admin.query('SELECT revoked_at FROM public.app_session_bindings WHERE session_id=$1', [identity(token).sessionId]))
      .rows[0].revoked_at).not.toBeNull();
    const afterLogout = await request(app.getHttpServer()).get('/api/auth/csrf');
    const afterLogoutCookie = (afterLogout.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
    const deniedRefresh = await request(app.getHttpServer()).post('/api/auth/refresh').set('Origin', origin)
      .set('X-CSRF-Token', afterLogout.body.csrfToken)
      .set('Cookie', `${rotatedRefreshCookie}; ${afterLogoutCookie}`)
      .send({ operationId: randomUUID() });
    expect(deniedRefresh.status).toBe(401);
    expect(deniedRefresh.headers['set-cookie']).toBeUndefined();
  });

  it('revoke-one blocks one V5 session while another device and its refresh remain valid', async () => {
    const first = await login();
    const second = await login();
    const response = await request(app.getHttpServer()).post('/api/auth/logout')
      .set(v5Headers({ token:first.access_token, accountId:first.account_id, accountContext:first.account_context })).send({});
    expect(response.status).toBe(204);
    expect((await me(first)).status).toBe(401);
    expect((await me(second)).status).toBe(200);
    expect((await refreshV5(first)).status).toBe(401);
    expect((await refreshV5(second)).status).toBe(200);
    expect((await admin.query('SELECT revoked_at FROM public.app_session_bindings WHERE session_id=$1', [identity(first).sessionId])).rows[0].revoked_at).not.toBeNull();
    expect((await admin.query('SELECT revoked_at FROM public.app_session_bindings WHERE session_id=$1', [identity(second).sessionId])).rows[0].revoked_at).toBeNull();
  });

  it('V5 refresh denies a revoked account binding before issuing another access token', async () => {
    const tokens = await login();
    const logout = await request(app.getHttpServer()).post('/api/auth/logout')
      .set(v5Headers({ token:tokens.access_token, accountId:tokens.account_id, accountContext:tokens.account_context })).send({});
    expect(logout.status).toBe(204);
    const response = await refreshV5(tokens);
    expect(response.status).toBe(401);
    expect(response.body.tokens?.accessToken).toBeUndefined();
    expect((await admin.query('SELECT account_id FROM tnm_private.auth_v5_session_lookup($1::uuid)', [identity(tokens).sessionId])).rows).toEqual([]);
    expect((await me(tokens)).status).toBe(401);
  });

  it('lost V5 logout-all response leaves one account receipt and does not revoke a later session', async () => {
    const old = await login();
    const second = await login();
    const operationId = randomUUID();
    await expect(request(app.getHttpServer()).post('/api/auth/logout-all')
      .set(v5Headers({ token:old.access_token, accountId:old.account_id, accountContext:old.account_context }))
      .set('x-auth02-drop-response', '1').send({ operationId }))
      .rejects.toMatchObject({ code: 'ECONNRESET' });
    const receipt = await admin.query('SELECT action,source_session_id,result FROM tnm_private.account_auth_operations WHERE account_id=$1 AND operation_id=$2',
      [old.account_id, operationId]);
    expect(receipt.rowCount).toBe(1);
    expect(receipt.rows[0]).toMatchObject({ action: 'logout_all', source_session_id: identity(old).sessionId });
    const replay = await sessions.revoke(identity(old), true, operationId) as Array<{ result: unknown }>;
    expect(replay[0].result).toEqual(receipt.rows[0].result);
    const fresh = await login();
    expect((await me(fresh)).status).toBe(200);
    for (const tokens of [old, second]) {
      expect((await me(tokens)).status).toBe(401);
      expect((await refreshV5(tokens)).status).toBe(401);
      expect((await admin.query('SELECT revoked_at FROM public.app_session_bindings WHERE session_id=$1', [identity(tokens).sessionId])).rows[0].revoked_at).not.toBeNull();
    }
    expect((await refreshV5(fresh)).status).toBe(200);
  });

  it('concurrent same-operation V5 logout-all writes one account receipt and advances its epoch once', async () => {
    const tokens = await login();
    const before = await admin.query('SELECT session_epoch FROM tnm_private.account_auth_state WHERE account_id=$1', [tokens.account_id]);
    const operation = randomUUID();
    const results = await Promise.all([sessions.revoke(identity(tokens), true, operation), sessions.revoke(identity(tokens), true, operation)]) as Array<Array<{ result: { epoch: string } }>>;
    expect(results[0]).toEqual(results[1]);
    expect(BigInt(results[0][0].result.epoch)).toBe(BigInt(before.rows[0].session_epoch) + 1n);
    expect((await admin.query('SELECT action,source_session_id FROM tnm_private.account_auth_operations WHERE account_id=$1 AND operation_id=$2',
      [tokens.account_id, operation])).rows).toEqual([{ action: 'logout_all', source_session_id: identity(tokens).sessionId }]);
  });

  it('V5 login racing logout-all remains valid only when admitted at the new account epoch', async () => {
    const old = await login();
    const [fresh] = await Promise.all([login(), sessions.revoke(identity(old), true, randomUUID())]);
    const state = await admin.query(`SELECT c.session_epoch,s.session_epoch AS current_epoch,b.revoked_at
      FROM tnm_private.account_session_contexts c JOIN tnm_private.account_auth_state s ON s.account_id=c.account_id
      JOIN public.app_session_bindings b ON b.session_id=c.session_id WHERE c.session_id=$1`, [identity(fresh).sessionId]);
    const admittedAfter = state.rows[0].revoked_at === null && BigInt(state.rows[0].session_epoch) === BigInt(state.rows[0].current_epoch);
    expect((await me(fresh)).status).toBe(admittedAfter ? 200 : 401);
    expect((await me(old)).status).toBe(401);
    expect((await me(await login())).status).toBe(200);
  });

  it('V5 refresh racing logout-one cannot resurrect the committed account binding', async () => {
    const old = await login();
    const [refresh, logout] = await Promise.all([
      refreshV5(old),
      request(app.getHttpServer()).post('/api/auth/logout')
        .set(v5Headers({ token:old.access_token, accountId:old.account_id, accountContext:old.account_context })).send({}),
    ]);
    expect(logout.status).toBe(204);
    expect([200, 401]).toContain(refresh.status);
    if (refresh.status === 200) {
      const rotated: Tokens = { access_token: refresh.body.tokens.accessToken, refresh_token: refresh.body.tokens.refreshToken,
        account_id: old.account_id, account_context: old.account_context, role: old.role };
      expect((await me(rotated)).status).toBe(401);
    }
    expect((await me(old)).status).toBe(401);
    expect((await refreshV5(old)).status).toBe(401);
  });

  it('runtime role enforces V5 account ownership and immutable session bindings without managed-table writes', async () => {
    const tokens = await login();
    const id = identity(tokens);
    await expect(validity.assertSession({ authUserId: id.authUserId, accountId: randomUUID(), sessionId: id.sessionId }))
      .rejects.toMatchObject({ status: 401 });
    await validity.assertSession({ authUserId: id.authUserId, accountId: id.accountId, sessionId: id.sessionId });
    await sessions.revoke(id);
    await expect(runtime.query('UPDATE public.app_session_bindings SET revoked_at = NULL WHERE session_id = $1', [id.sessionId])).rejects.toMatchObject({ code: '23514' });
    await expect(runtime.query('UPDATE public.app_session_bindings SET admission_generation = admission_generation + 1 WHERE session_id = $1', [id.sessionId])).rejects.toMatchObject({ code: '42501' });
    await expect(runtime.query('DELETE FROM public.app_session_bindings WHERE session_id = $1', [id.sessionId])).rejects.toMatchObject({ code: '42501' });
    await expect(runtime.query('DELETE FROM auth.sessions WHERE id = $1', [id.sessionId])).rejects.toMatchObject({ code: '42501' });
    await expect(validity.assertSession({ authUserId: id.authUserId, accountId: id.accountId, sessionId: id.sessionId }))
      .rejects.toMatchObject({ status: 401 });
  });

  it('V5 API uses its restricted session lookup after backend loses direct binding-table reads', async () => {
    const tokens = await login();
    await admin.query('REVOKE SELECT ON public.app_session_bindings FROM tnm_backend');
    try {
      await expect(runtime.query('SELECT session_id FROM public.app_session_bindings WHERE session_id=$1', [identity(tokens).sessionId]))
        .rejects.toMatchObject({ code: '42501' });
      await validity.assertSession({ authUserId: identity(tokens).authUserId, accountId: tokens.account_id, sessionId: identity(tokens).sessionId });
      expect((await me(tokens)).status).toBe(200);
      await sessions.revoke(identity(tokens));
      expect((await me(tokens)).status).toBe(401);
    } finally {
      await admin.query('GRANT SELECT ON public.app_session_bindings TO tnm_backend');
    }
  });

  it('V5 session lookup exposes only the exact account binding across Auth ownership boundaries', async () => {
    const tokens = await login();
    const id = identity(tokens);
    expect((await admin.query(`SELECT relowner::regrole::text AS owner FROM pg_class
      WHERE oid='auth.sessions'::regclass`)).rows).toEqual([{ owner: 'supabase_auth_admin' }]);
    expect((await admin.query("SELECT current_setting('supautils.policy_grants') AS policies")).rows)
      .toEqual([{ policies: '{}' }]);
    const migrationOperator = (await admin.query<{ name: string; rolsuper: boolean; rolbypassrls: boolean }>(
      'SELECT current_user AS name,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user')).rows[0];
    expect(migrationOperator).toBeDefined();
    expect((await admin.query("SELECT rolsuper FROM pg_roles WHERE rolname='postgres'")).rows).toEqual([{ rolsuper: false }]);
    expect((await admin.query(`SELECT r.rolname AS owner, r.rolsuper, r.rolbypassrls, p.prosecdef, p.provolatile, p.proconfig
      FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner
      WHERE p.oid='tnm_private.auth_v5_session_lookup(uuid)'::regprocedure`)).rows).toEqual([
      { owner: migrationOperator.name, rolsuper: migrationOperator.rolsuper, rolbypassrls: migrationOperator.rolbypassrls,
        prosecdef: true, provolatile: 'v', proconfig: ['search_path=pg_catalog'] },
    ]);
    const operator = await admin.connect();
    try {
      await operator.query('BEGIN');
      await operator.query('SET LOCAL ROLE postgres');
      // Cloud postgres can read Auth, but cannot install policies on Auth-owned tables.
      await expect(operator.query('CREATE POLICY auth_lookup_owner_probe ON auth.sessions FOR SELECT USING (true)'))
        .rejects.toMatchObject({ code: '42501' });
    } finally { await operator.query('ROLLBACK'); operator.release(); }
    await expect(runtime.query('ALTER FUNCTION tnm_private.auth_v5_session_lookup(uuid) OWNER TO tnm_backend'))
      .rejects.toMatchObject({ code: '42501' });
    const result = await runtime.query('SELECT account_id,auth_user_id,role,context_id FROM tnm_private.auth_v5_session_lookup($1::uuid)', [id.sessionId]);
    expect(result.rows).toEqual([{ account_id: id.accountId, auth_user_id: ownerId, role: 'learner', context_id: id.context }]);
    expect((await runtime.query('SELECT * FROM tnm_private.auth_v5_session_lookup($1::uuid)', [randomUUID()])).rows).toEqual([]);
    for (const role of ['anon', 'authenticated', 'service_role']) {
      expect((await admin.query(`SELECT has_function_privilege($1,'tnm_private.auth_v5_session_lookup(uuid)','EXECUTE') AS allowed`, [role])).rows)
        .toEqual([{ allowed: false }]);
      const client = await admin.connect();
      try {
        await client.query('BEGIN');
        await client.query(`SET LOCAL ROLE ${role}`);
        await expect(client.query('SELECT * FROM tnm_private.auth_v5_session_lookup($1::uuid)', [id.sessionId]))
          .rejects.toMatchObject({ code: '42501' });
      } finally { await client.query('ROLLBACK'); client.release(); }
    }
    await admin.query('REVOKE SELECT (id,user_id,not_after) ON auth.sessions FROM tnm_backend');
    try {
      await expect(runtime.query('SELECT id FROM auth.sessions LIMIT 1')).rejects.toMatchObject({ code: '42501' });
      await validity.assertSession({ authUserId: id.authUserId, accountId: id.accountId, sessionId: id.sessionId });
      expect((await me(tokens)).status).toBe(200);
      await sessions.revoke(id);
      expect((await me(tokens)).status).toBe(401);
    } finally {
      await admin.query('REVOKE SELECT (id,user_id,not_after) ON auth.sessions FROM tnm_backend');
    }
  });

  it('V5 session lookup permission failure denies the API with 503 and recovers after privilege return', async () => {
    const tokens = await login();
    await admin.query('REVOKE EXECUTE ON FUNCTION tnm_private.auth_v5_session_lookup(uuid) FROM tnm_backend');
    try {
      const response = await me(tokens);
      expect(response.status).toBe(503);
      expect(response.body.message).toBe('Account session service unavailable');
      expect(JSON.stringify(response.body)).not.toContain('permission denied');
      await expect(runtime.query('SELECT * FROM tnm_private.auth_v5_session_lookup($1::uuid)', [identity(tokens).sessionId]))
        .rejects.toMatchObject({ code: '42501' });
    } finally { await admin.query('GRANT EXECUTE ON FUNCTION tnm_private.auth_v5_session_lookup(uuid) TO tnm_backend'); }
    expect((await me(tokens)).status).toBe(200);
  });
});
