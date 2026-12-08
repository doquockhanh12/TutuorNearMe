import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { ConflictException, ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import type { Client, Pool } from 'pg';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
// @ts-expect-error The existing acceptance harness is published as JavaScript without declarations.
import * as testDatabase from '../../../../docs/planning/v4/acceptance/s0-infra/database.mjs';
import { AccountSessionService, type AccountSessionResult } from '../../src/auth/account-session.service.js';
import { hashAccountPassword } from '../../src/auth/account-password.js';
import { AuthModule } from '../../src/auth/auth.module.js';
import { IdentityProviderGateway } from '../../src/auth/identity-provider.gateway.js';
import { IdentitySessionGateway } from '../../src/auth/identity-session.gateway.js';
import { ApiErrorFilter } from '../../src/common/api-error.filter.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';

const origin = 'http://localhost:5173';
const password = 'S1 synthetic password only';
const methodsPath = '/api/auth/methods';
const contactsPath = '/api/auth/contacts';
const callbackPath = '/api/auth/providers/callback';
const browser = (response: Response) => (response.headers['set-cookie'] as unknown as string[])
  .map((cookie) => cookie.split(';')[0]).join('; ');

interface TestCluster {
  connect(database: string): Promise<Client>;
  createPool(database: string): Pool;
  stop(): Promise<void>;
}
const { startTestCluster, createMigrationSnapshot, resetToSnapshot }: {
  startTestCluster(options?: { connectionTimeoutMillis: number }): Promise<TestCluster>;
  createMigrationSnapshot(cluster: TestCluster): Promise<unknown>;
  resetToSnapshot(cluster: TestCluster, round: 1 | 2): Promise<{ db: Client; database: string }>;
} = testDatabase;

function sqlAdapter(client: Client) {
  return {
    $queryRaw: async (segments: TemplateStringsArray, ...args: unknown[]) => {
      const statement = segments.reduce((sql, part, index) => index ? sql + '$' + index + part : part, '');
      return (await client.query(statement, args)).rows;
    },
    $queryRawUnsafe: async (statement: string, ...args: unknown[]) => (await client.query(statement, args)).rows,
  };
}

describe('S1 METHOD HTTP with the migrated loopback DB and OAuth fixture', () => {
  let cluster: Awaited<ReturnType<typeof startTestCluster>>;
  let db: Client;
  let database: string;
  let backendPool: Pool;
  let app: INestApplication;
  let sessions: AccountSessionService;
  let record: string;
  let fixtureSequence = 100;
  let requestSequence = 0;
  const providers = {
    startFacebook: vi.fn().mockResolvedValue({
      authorizationUrl: 'https://facebook.example.invalid/fixture',
      codeVerifier: 'fixture-pkce-verifier',
    }),
    verifyFacebookCode: vi.fn(),
    startGoogle: vi.fn().mockResolvedValue({
      authorizationUrl: 'https://google.example.invalid/fixture',
      codeVerifier: 'fixture-pkce-google',
    }),
    verifyGoogleCode: vi.fn(),
  };
  const identity = {
    bridgeEmail: vi.fn(),
    signupEmail: vi.fn(),
    verifyEmail: vi.fn(),
    requestPrimaryChange: vi.fn(),
    verifyPhone: vi.fn(),
    cleanup: vi.fn().mockResolvedValue(undefined),
    sendRecoveryEmail: vi.fn().mockResolvedValue(undefined),
    sendRecoveryPhone: vi.fn().mockResolvedValue(undefined),
  };

  async function withBackend<T>(run: (client: Client) => Promise<T>) {
    const client = await backendPool.connect();
    try {
      await client.query('SET ROLE tnm_backend');
      return await run(client);
    } finally {
      client.release();
    }
  }

  beforeAll(async () => {
    cluster = await startTestCluster({ connectionTimeoutMillis: 10_000 });
    await createMigrationSnapshot(cluster);
    ({ db, database } = await resetToSnapshot(cluster, 1));
    backendPool = cluster.createPool(database);
    record = await hashAccountPassword(password);
    const config = new ConfigService({
      NODE_ENV: 'development', FRONTEND_URL: origin,
      AUTH_SESSION_REGISTRY_MODE: 'enforced', AUTH_SESSION_ADMISSION_READY: 'true',
      CSRF_HMAC_KEY: Buffer.alloc(32, 7).toString('base64url'),
      SUPABASE_URL: 'https://supabase.example.invalid', SUPABASE_PUBLISHABLE_KEY: 'synthetic-publishable',
    });
    const prisma = {
      $queryRaw: (segments: TemplateStringsArray, ...args: unknown[]) =>
        withBackend((client) => sqlAdapter(client).$queryRaw(segments, ...args)),
      $queryRawUnsafe: (statement: string, ...args: unknown[]) =>
        withBackend((client) => sqlAdapter(client).$queryRawUnsafe(statement, ...args)),
      $transaction: <T>(run: (adapter: ReturnType<typeof sqlAdapter>) => Promise<T>) =>
        withBackend(async (client) => {
          await client.query('BEGIN');
          try {
            const result = await run(sqlAdapter(client));
            await client.query('COMMIT');
            return result;
          } catch (error) {
            await client.query('ROLLBACK');
            throw error;
          }
        }),
    };
    const module = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), AuthModule],
    }).overrideProvider(ConfigService).useValue(config)
      .overrideProvider(PrismaService).useValue(prisma)
      .overrideProvider(IdentityProviderGateway).useValue(providers)
      .overrideProvider(IdentitySessionGateway).useValue(identity)
      .compile();
    app = module.createNestApplication();
    app.getHttpAdapter().getInstance().set('trust proxy', 'loopback');
    app.setGlobalPrefix('api');
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.useGlobalFilters(new ApiErrorFilter());
    await app.listen(0, '127.0.0.1');
    sessions = app.get(AccountSessionService);
  }, 120_000);

  afterAll(async () => {
    try {
      await app?.close();
      await backendPool?.end();
      await db?.end();
    } finally {
      await cluster?.stop();
    }
  }, 45_000);

  async function uidFixture() {
    const uid = randomUUID(), email = `${uid}@example.invalid`;
    const phone = '1202555' + String(++fixtureSequence).padStart(4, '0');
    await db.query(`INSERT INTO auth.users (id,email,email_confirmed_at,phone,phone_confirmed_at)
      VALUES ($1,$2,now(),$3,now())`, [uid, email, phone]);
    await db.query('INSERT INTO tnm_private.auth_uid_passwords(auth_user_id,password_record) VALUES ($1,$2)', [uid, record]);
    return { uid, email, phone };
  }

  async function actor(
    role: 'learner' | 'tutor',
    { uid, email }: Awaited<ReturnType<typeof uidFixture>>,
    method: 'email_password' | 'phone_password' | 'google' = 'email_password',
    providerIdentityId: string | null = null,
  ) {
    const id = randomUUID();
    await db.query(`INSERT INTO public.users(id, auth_user_id, role, status, username, full_name, display_name, email)
      VALUES ($1,$2,$3,'active',$4,'S1 synthetic account','S1 synthetic account',$5)`,
    [id, uid, role, 's1_' + id.replaceAll('-', '').slice(0, 16), email]);
    await db.query('INSERT INTO tnm_private.account_auth_state(account_id) VALUES ($1)', [id]);
    const { rows: [{ grant }] } = await db.query<{ grant: string }>(`INSERT INTO tnm_private.account_login_grants(account_id,method,provider_identity_id)
      VALUES ($1,$2,$3) RETURNING id AS grant`, [id, method, providerIdentityId]);
    const session = await sessions.open({
      account_id: id, auth_user_id: uid, role, password_record: record,
      grant_id: grant, credential_revision: '1', grant_revision: '1',
    });
    return session;
  }

  function accountHeaders(session: AccountSessionResult) {
    return { 'X-Account-Id': session.context.accountId, 'X-Account-Context': session.context.context };
  }

  async function cookieSession(session: AccountSessionResult) {
    const cookie = 'tnm_access_dev=' + session.tokens.accessToken;
    const client = forwardTestClient();
    const csrf = await request(app.getHttpServer()).get('/api/auth/csrf/session').set({ ...accountHeaders(session), ...client })
      .set('Cookie', cookie).expect(200);
    return { Cookie: cookie + '; ' + browser(csrf), Origin: origin, 'X-CSRF-Token': String(csrf.body.csrfToken), ...accountHeaders(session), ...client };
  }

  async function replySession(response: Response) {
    const context = { 'X-Account-Id': response.body.context.accountId, 'X-Account-Context': response.body.context.context };
    const Cookie = browser(response);
    const client = forwardTestClient();
    const csrf = await request(app.getHttpServer()).get('/api/auth/csrf/session').set({ ...context, ...client, Cookie }).expect(200);
    return { ...context, ...client, Cookie, 'X-CSRF-Token': String(csrf.body.csrfToken), Origin: origin };
  }

  function forwardTestClient() {
    const subnets = ['192.0.2', '198.51.100', '203.0.113'];
    const index = requestSequence++;
    return { 'X-Forwarded-For': `${subnets[Math.floor(index / 254) % subnets.length]}.${index % 254 + 1}` };
  }

  async function publicPost(path: string, body: object, flowCookie?: string) {
    const client = forwardTestClient();
    const csrf = await request(app.getHttpServer()).get('/api/auth/csrf').set(client).expect(200);
    return request(app.getHttpServer()).post(path).set({
      Cookie: flowCookie ? browser(csrf) + '; ' + flowCookie : browser(csrf),
      Origin: origin, 'X-CSRF-Token': String(csrf.body.csrfToken),
      ...client,
    }).send(body);
  }

  const expectInvalidDto = (response: Response) => {
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      statusCode: 400, code: 'INVALID_INPUT', message: expect.anything(), requestId: expect.any(String),
    });
  };

  it('AV-48 requires an application session and forbids raw managed Auth access to private data', async () => {
    const owner = await uidFixture();
    const learner = await actor('learner', owner);
    const response = await request(app.getHttpServer()).get('/api/auth/me')
      .set('Authorization', 'Bearer synthetic-managed-auth-identity-only').expect(401);
    expect(response.body.code).toBe('AUTH_SESSION_INVALID');
    expect(response.headers['set-cookie'] ?? []).toEqual([]);
    await request(app.getHttpServer()).get('/api/auth/me').set(await cookieSession(learner)).expect(200);

    const resources = ['public.users', 'public.notifications', 'public.tutoring_requests',
      'public.financial_accounts', 'public.app_session_bindings', 'tnm_private.account_session_contexts'];
    const result = await db.query(`SELECT resource,
      has_table_privilege('authenticated', resource, 'SELECT') AS client_read,
      has_table_privilege('authenticated', resource, 'INSERT, UPDATE, DELETE') AS client_write,
      (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid=resource::regclass) AS rls
      FROM unnest($1::text[]) resource`, [resources]);
    expect(result.rows).toEqual(resources.map(resource => ({ resource, client_read: false, client_write: false, rls: true })));
  }, 20_000);

  it('T-API-064-CONTRACT T-API-064-AUTH-RBAC issues an anonymous nonce without opening an App Session', async () => {
    const http = request(app.getHttpServer());
    const { email } = await uidFixture();
    const anonymous = await http.get('/api/auth/csrf').expect(200);
    expect(anonymous.headers['content-type']).toContain('application/json');
    expect(anonymous.headers['cache-control']).toContain('no-store');
    expect(anonymous.body.csrfToken).toEqual(expect.any(String));
    const cookies = anonymous.headers['set-cookie'] as unknown as string[];
    expect(cookies).toHaveLength(1);
    expect(cookies[0]).toMatch(/HttpOnly/i);
    expect(cookies[0]).toMatch(/SameSite=/i);
    const cookie = browser(anonymous);
    expect(cookie).not.toMatch(/tnm_(access|refresh)_dev=/);
    expect((await http.get('/api/auth/me').set('Cookie', cookie)).status).toBe(401);
    const withCookie = () => http.post('/api/auth/login').set({ Cookie: cookie, Origin: origin, ...forwardTestClient() });
    expect((await withCookie().send({ email, password })).status).toBe(403);
    expect((await withCookie().set('X-CSRF-Token', 'synthetic-invalid-csrf').send({ email, password })).status).toBe(403);
  });

  it('T-API-063/065/067 CONTRACT and AUTH-RBAC enforce pinned session reads and revoke one SID', async () => {
    const owner = await uidFixture(), stranger = await uidFixture();
    const learner = await actor('learner', owner);
    const tutor = await actor('tutor', owner);
    const other = await actor('learner', stranger);
    const header = await cookieSession(learner);
    const separate = await cookieSession(tutor);
    const http = request(app.getHttpServer());
    for (const path of ['/api/auth/accounts', '/api/auth/csrf/session', '/api/auth/me']) {
      expect((await http.get(path).set(forwardTestClient())).status).toBe(401);
    }
    const me = await http.get('/api/auth/me').set(header).expect(200);
    expect(me.headers['cache-control']).toContain('no-store');
    expect(me.body).toEqual({ user: learner.user, context: learner.context, accessScope: 'business' });
    const linked = await http.get('/api/auth/accounts').set(header).expect(200);
    expect(linked.body.accounts.map(({ id, role }: { id: string; role: string }) => ({ id, role }))).toEqual(expect.arrayContaining([
      learner.user, tutor.user,
    ]));
    expect(linked.body.accounts).toHaveLength(2);
    expect(linked.body.accounts).not.toContainEqual(expect.objectContaining({ id: other.user.id }));
    const nonce = await http.get('/api/auth/csrf/session').set(header).expect(200);
    expect(nonce.headers['cache-control']).toContain('no-store');
    expect(nonce.body.csrfToken).toEqual(expect.any(String));
    expect((await http.get('/api/auth/csrf/session').set({ ...header, ...accountHeaders(other) })).status).toBe(409);
    const { 'X-CSRF-Token': _csrf, ...noCsrf } = header;
    expect((await http.post('/api/auth/logout').set(noCsrf).send({})).status).toBe(403);
    expect((await http.get('/api/auth/me').set(header)).status).toBe(200);
    const logout = await http.post('/api/auth/logout').set(header).send({}).expect(204);
    expect(String(logout.headers['set-cookie'])).toContain('HttpOnly');
    for (const path of ['/api/auth/accounts', '/api/auth/csrf/session', '/api/auth/me']) {
      expect((await http.get(path).set(header)).status).toBe(401);
    }
    expect((await http.get('/api/auth/me').set(separate)).body.user).toEqual(tutor.user);
  }, 25_000);

  it('T-API-194/200 DTO-400, AUTH-CSRF and scope enforce browser flow proof before selecting an account', async () => {
    const owner = await uidFixture(), other = await uidFixture();
    const learner = await actor('learner', owner);
    const foreign = await actor('tutor', other);
    const loginPath = '/api/auth/login', selectPath = '/api/auth/account/select';
    const login = { email: owner.email, password };
    const post = (path: string, data: object) => request(app.getHttpServer()).post(path)
      .set({ Origin: origin, ...forwardTestClient() }).send(data);
    const { rows: [{ count: original }] } = await db.query('SELECT count(*) FROM tnm_private.account_session_contexts');
    expect((await post(loginPath, login)).status).toBe(403);
    const loginCsrf = await request(app.getHttpServer()).get('/api/auth/csrf').set(forwardTestClient()).expect(200);
    const loginWithNonce = () => request(app.getHttpServer()).post(loginPath).set({
      Cookie: browser(loginCsrf), Origin: origin, 'X-CSRF-Token': loginCsrf.body.csrfToken, ...forwardTestClient(),
    });
    expect((await loginWithNonce().set('X-CSRF-Token', 'synthetic-invalid-csrf').send(login)).status).toBe(403);
    expect((await loginWithNonce().set('Origin', 'https://unrelated.example.test').send(login)).status).toBe(403);
    const rejectedCredential = await publicPost(loginPath, { phone: '+' + other.phone, password: 'incorrect synthetic password' });
    expect(rejectedCredential.status).toBe(401);
    expect(rejectedCredential.body.code).toBe('AUTH_INVALID_CREDENTIALS');
    for (const dto of [{ password }, { email: other.email, password: 1234 }, { email: other.email, password: 'x'.repeat(1025) }, { email: other.email, password, accountId: foreign.user.id }])
      expectInvalidDto(await publicPost(loginPath, dto));

    const authenticated = await publicPost(loginPath, { username: await db.query('SELECT username FROM public.users WHERE id=$1', [learner.user.id]).then(({ rows }) => rows[0].username), password });
    expect(authenticated.status).toBe(200);
    expect(authenticated.body.state).toBe('account_selection_required');
    expect(authenticated.body.accounts).toEqual([expect.objectContaining({ id: learner.user.id, selectable: true })]);
    const flowCookie = browser(authenticated);
    expect(flowCookie).not.toMatch(/tnm_(access|refresh)_dev=[^;\s]+/);
    const unrelatedContext = await loginWithNonce().set(accountHeaders(foreign)).send(login).expect(200);
    expect(unrelatedContext.body.accounts).toEqual([expect.objectContaining({ id: learner.user.id })]);
    expect(browser(unrelatedContext)).not.toMatch(/tnm_(access|refresh)_dev=[^;\s]+/);
    expect((await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', flowCookie)).status).toBe(401);
    const selection = { flowId: authenticated.body.flowId, accountId: learner.user.id, operationId: randomUUID() };
    const concurrentLogins = await Promise.all([
      publicPost(loginPath, { phone: '+' + owner.phone, password }),
      publicPost(loginPath, { phone: '+' + owner.phone, password }),
    ]);
    for (const attempt of concurrentLogins) {
      expect(attempt.status).toBe(200);
      expect(attempt.body.state).toBe('account_selection_required');
      expect(browser(attempt)).not.toMatch(/tnm_(access|refresh)_dev=[^;\s]+/);
    }
    expect(new Set([...concurrentLogins.map(attempt => attempt.body.flowId), selection.flowId]).size).toBe(3);
    expect((await post(selectPath, selection)).status).toBe(403);
    for (const dto of [{ ...selection, accountId: undefined }, { ...selection, operationId: 1 }, { ...selection, flowId: 'x'.repeat(100) }, { ...selection, role: 'learner' }])
      expectInvalidDto(await publicPost(selectPath, dto, flowCookie));
    expect((await publicPost(selectPath, selection)).status).toBe(401);
    expect((await publicPost(selectPath, { ...selection, accountId: foreign.user.id }, flowCookie)).status).toBe(401);
    expect((await db.query('SELECT count(*) FROM tnm_private.account_session_contexts')).rows[0].count).toBe(original);

    const [first, second] = await Promise.all([publicPost(selectPath, selection, flowCookie), publicPost(selectPath, selection, flowCookie)]);
    expect([first.status, second.status].filter(status => status === 200)).not.toHaveLength(0);
    expect([200, 409]).toContain(first.status);
    expect([200, 409]).toContain(second.status);
    const replay = await publicPost(selectPath, selection, flowCookie);
    expect(replay.status).toBe(200);
    expect(replay.body.user).toEqual(learner.user);
    const sessionCookies = (replay.headers['set-cookie'] as unknown as string[])
      .filter(cookie => /^tnm_(access|refresh)_dev=/.test(cookie));
    expect(sessionCookies).toHaveLength(2);
    for (const cookie of sessionCookies) {
      expect(cookie).toMatch(/; HttpOnly/i);
      expect(cookie).toMatch(/; SameSite=/i);
      expect(cookie).not.toMatch(/; Domain=/i);
    }
    expect(Number((await db.query('SELECT count(*) FROM tnm_private.account_session_contexts')).rows[0].count)).toBe(Number(original) + 1);
    expect((await publicPost(selectPath, { ...selection, operationId: randomUUID() }, flowCookie)).status).toBe(409);
  }, 25_000);

  it('T-API-201 requires a valid scope, rejects an unexpected body and revokes only one session', async () => {
    const owner = await uidFixture(), other = await uidFixture();
    const learner = await actor('learner', owner);
    const tutor = await actor('tutor', owner);
    const stranger = await actor('learner', other);
    const session = await cookieSession(learner), peer = await cookieSession(tutor);
    const unrelated = await cookieSession(stranger);
    const http = request(app.getHttpServer());
    const path = '/api/auth/logout';
    const send = (headers: Record<string, string>) => http.post(path).set({ ...headers, ...forwardTestClient() });
    const { 'X-CSRF-Token': _nonce, ...noCsrf } = session;
    await send({ Origin: origin }).expect(401);
    await send(noCsrf).expect(403);
    await send({ ...session, ...accountHeaders(stranger) }).expect(409);
    expectInvalidDto(await send(session).send({ accountId: tutor.user.id }));
    expectInvalidDto(await send(session).send(['unexpected fixture']));
    await http.get('/api/auth/me').set(session).expect(200);
    const logout = await send(session).expect(204);
    expect(logout.text).toBe('');
    expect(String(logout.headers['set-cookie'])).toContain('tnm_access_dev=');
    await send(session).expect(401);
    await http.get('/api/auth/me').set(session).expect(401);
    expect((await http.get('/api/auth/me').set(peer).expect(200)).body.user).toEqual(tutor.user);
    expect((await http.get('/api/auth/me').set(unrelated).expect(200)).body.user).toEqual(stranger.user);
  }, 25_000);

  it('T-API-202 validates logout-all and leaves the other UID role signed in', async () => {
    const owner = await uidFixture();
    const learner = await actor('learner', owner), tutor = await actor('tutor', owner);
    const path = '/api/auth/logout-all';
    const session = await cookieSession(learner), peer = await cookieSession(tutor);
    const http = request(app.getHttpServer());
    const { 'X-CSRF-Token': _nonce, ...noCsrf } = session;
    const send = (headers: Record<string, string>, body: object) =>
      http.post(path).set({ ...headers, ...forwardTestClient() }).send(body);
    const operationId = randomUUID();
    const input = { operationId };
    await send({ Origin: origin }, input).expect(401);
    await send(noCsrf, input).expect(403);
    await send({ ...session, ...accountHeaders(tutor) }, input).expect(409);
    for (const invalid of [{}, { operationId: 7 }, { operationId: 'x'.repeat(70) }, { ...input, accountId: tutor.user.id }]) {
      expectInvalidDto(await send(session, invalid));
    }
    await http.get('/api/auth/me').set(session).expect(200);
    const signedOut = await send(session, input).expect(200);
    expect(signedOut.body).toEqual({ state: 'signed_out', operationId });
    await send(session, input).expect(401);
    await http.get('/api/auth/me').set(session).expect(401);
    expect((await http.get('/api/auth/me').set(peer).expect(200)).body.user).toEqual(tutor.user);
  }, 25_000);

  it('T-API-205 rotates the UID password once and revokes both roles without touching another UID', async () => {
    const owner = await uidFixture(), other = await uidFixture();
    const learner = await actor('learner', owner), tutor = await actor('tutor', owner);
    const foreign = await actor('learner', other);
    const session = await cookieSession(learner), peer = await cookieSession(tutor), unrelated = await cookieSession(foreign);
    const http = request(app.getHttpServer());
    const path = '/api/auth/password/change';
    const input = { currentPassword: password, newPassword: 'S1 synthetic replacement only', operationId: randomUUID() };
    const send = (headers: Record<string, string>, data: object = input) => http.post(path).set({ ...headers, ...forwardTestClient() }).send(data);
    const revisions = async () => (await db.query<{ role: string; credential_revision: number }>(`SELECT u.role,s.credential_revision::int FROM public.users u
       JOIN tnm_private.account_auth_state s ON s.account_id=u.id WHERE u.auth_user_id=$1 ORDER BY u.role`, [owner.uid])).rows;
    const initial = await revisions();
    const { 'X-CSRF-Token': _csrf, ...noCsrf } = session;
    await send({ Origin: origin }).expect(401);
    await send(noCsrf).expect(403);
    await send({ ...session, ...accountHeaders(foreign) }).expect(409);
    for (const invalid of [
      { ...input, currentPassword: undefined }, { ...input, newPassword: 7 },
      { ...input, newPassword: 'short' }, { ...input, newPassword: 'x'.repeat(129) },
      { ...input, accountId: foreign.user.id },
    ]) expectInvalidDto(await send(session, invalid));
    await send(session, { ...input, currentPassword: 'invalid synthetic password' }).expect(401);
    expect(await revisions()).toEqual(initial);
    const results = await Promise.all([send(session), send(peer)]);
    expect(results.filter(response => response.status === 204)).toHaveLength(1);
    expect(results.filter(response => [401, 409].includes(response.status))).toHaveLength(1);
    const updated = await revisions();
    expect(updated).toEqual(initial.map(row => ({ ...row, credential_revision: row.credential_revision + 1 })));
    await send(session).expect(401);
    await http.get('/api/auth/me').set(session).expect(401);
    await http.get('/api/auth/me').set(peer).expect(401);
    await http.get('/api/auth/me').set(unrelated).expect(200);
    expect((await publicPost('/api/auth/login', { email: owner.email, password })).status).toBe(401);
    const signedIn = await publicPost('/api/auth/login', { email: owner.email, password: input.newPassword });
    expect(signedIn.status).toBe(200);
    expect(signedIn.body.accounts).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: learner.user.id, selectable: true }),
      expect.objectContaining({ id: tutor.user.id, selectable: true }),
    ]));
  }, 35_000);

  it('T-API-213 refreshes a session once and pins every replay to its original role', async () => {
    const owner = await uidFixture();
    const learner = await actor('learner', owner), tutor = await actor('tutor', owner);
    const path = '/api/auth/refresh';
    const http = request(app.getHttpServer());
    const refreshCookie = 'tnm_refresh_dev=' + learner.tokens.refreshToken;
    const input = { operationId: randomUUID() };
    const send = async (data: object, headers: Record<string, string> = accountHeaders(learner), cookie = refreshCookie) => {
      const client = forwardTestClient();
      const nonce = await http.get('/api/auth/csrf').set(client).expect(200);
      return http.post(path).set({ ...headers, ...client, Origin: origin, Cookie: `${browser(nonce)}; ${cookie}`,
        'X-CSRF-Token': nonce.body.csrfToken }).send(data);
    };
    await http.post(path).set({ ...accountHeaders(learner), Origin: origin, Cookie: refreshCookie }).send(input).expect(403);
    expect((await send(input, accountHeaders(learner), '')).status).toBe(401);
    const wrongAccount = await send(input, accountHeaders(tutor));
    expect(wrongAccount.status).toBe(409);
    expect(wrongAccount.body.code).toBe('AUTH_ACCOUNT_CONTEXT_CHANGED');
    for (const invalid of [{}, { operationId: 7 }, { operationId: 'x'.repeat(70) }, { ...input, accountId: tutor.user.id }])
      expectInvalidDto(await send(invalid));
    const results = await Promise.all([send(input), send(input)]);
    for (const refreshed of results) {
      expect(refreshed.status).toBe(200);
      expect(refreshed.body).toMatchObject({ user: learner.user, context: learner.context, csrfToken: expect.any(String) });
      expect(refreshed.body).not.toHaveProperty('tokens');
    }
    const token = (response: Response) => browser(response).split('; ').find(cookie => cookie.startsWith('tnm_refresh_dev='));
    expect(token(results[0]) === refreshCookie).toBe(false);
    expect(token(results[1]) === token(results[0])).toBe(true);
    const retry = await send(input);
    expect(retry.status).toBe(200);
    expect(token(retry) === token(results[0])).toBe(true);
    expect((await send({ operationId: randomUUID() })).status).toBe(409);
    const sid = learner.tokens.refreshToken.split('.')[0];
    const { rows: [{ count }] } = await db.query<{ count: number }>(`SELECT count(*)::int FROM tnm_private.account_refresh_receipts WHERE session_id=$1`, [sid]);
    expect(count).toBe(1);
    expect((await send({ operationId: randomUUID() }, accountHeaders(learner), token(retry))).status).toBe(200);
    await http.get('/api/auth/me').set(await cookieSession(tutor)).expect(200);
  }, 35_000);

  it('T-API-066-CONTRACT T-API-066-AUTH-RBAC T-API-066-SCOPE-ID restores only the browser that started the current flow', async () => {
    const owner = await uidFixture(), other = await uidFixture();
    const learner = await actor('learner', owner);
    const tutor = await actor('tutor', other);
    const response = await publicPost('/api/auth/login', { email: owner.email, password });
    const unrelated = await publicPost('/api/auth/login', { email: other.email, password });
    expect(response.status).toBe(200);
    expect(unrelated.status).toBe(200);
    const http = request(app.getHttpServer());
    const id = response.body.flowId;
    const path = '/api/auth/flows/' + id;
    const flowCookie = browser(response);
    const restored = await http.get(path).set('Cookie', flowCookie).expect(200);
    expect(restored.headers['content-type']).toContain('application/json');
    expect(restored.body).toMatchObject({ state: 'account_selection_required', flowId: id,
      accounts: [expect.objectContaining({ id: learner.user.id, role: 'learner', selectable: true })] });
    expect(JSON.stringify(restored.body)).not.toContain(tutor.user.id);
    expect((restored.headers['set-cookie'] ?? []).join('; ')).not.toMatch(/tnm_(access|refresh)_dev=[^;\s]+/);
    await http.get('/api/auth/me').set('Cookie', flowCookie).expect(401);
    for (const cookie of ['', browser(unrelated)]) {
      const denied = await http.get(path).set('Cookie', cookie).expect(401);
      expect(denied.body.code).toBe('AUTH_FLOW_INVALID');
      expect(JSON.stringify(denied.body)).not.toContain(learner.user.id);
      expect(JSON.stringify(denied.body)).not.toContain(id);
    }
    await db.query(`UPDATE tnm_private.auth_flows SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1`, [id]);
    const expired = await http.get(path).set('Cookie', flowCookie).expect(401);
    expect(expired.body.code).toBe('AUTH_FLOW_INVALID');
  }, 25_000);

  it('T-API-307-MUTATION AUTH-CSRF DTO-400 SCOPE-OWN RACE-STATE creates one onboarding role from verified Web flow', async () => {
    const owner = await uidFixture(), other = await uidFixture();
    const learner = await actor('learner', owner);
    await actor('learner', other);
    const path = '/api/auth/account/select/create-role';
    const login = await publicPost('/api/auth/login', { email: owner.email, password });
    const unrelated = await publicPost('/api/auth/login', { email: other.email, password });
    expect(login.status).toBe(200);
    expect(unrelated.status).toBe(200);
    const flowCookie = browser(login);
    const body = { flowId: login.body.flowId, role: 'tutor', currentPassword: password, initialLoginMethod: 'phone_password' };
    expect((await request(app.getHttpServer()).post(path).set({ Cookie: flowCookie, Origin: origin, ...forwardTestClient() }).send(body)).status).toBe(403);
    for (const bad of [{ ...body, flowId: undefined }, { ...body, role: 'admin' }, { ...body, initialLoginMethod: 0 }, { ...body, accountId: learner.user.id }]) {
      expectInvalidDto(await publicPost(path, bad, flowCookie));
    }
    expect((await publicPost(path, body)).status).toBe(401);
    expect((await publicPost(path, body, browser(unrelated))).status).toBe(401);
    const reauth = await publicPost(path, { ...body, currentPassword: 'incorrect synthetic password' }, flowCookie);
    expect(reauth.status).toBe(401);
    expect(reauth.body.code).toBe('AUTH_REAUTHENTICATION_REQUIRED');

    const outcomes = await Promise.all([publicPost(path, body, flowCookie), publicPost(path, body, flowCookie)]);
    const success = outcomes.find(outcome => outcome.status === 200);
    expect(success?.body).toMatchObject({ accessScope: 'onboarding', user: { role: 'tutor' } });
    const id = success!.body.user.id;
    for (const outcome of outcomes) {
      expect([200, 401, 409]).toContain(outcome.status);
      if (outcome.status === 200) expect(outcome.body.user.id).toBe(id);
    }
    const replay = await publicPost(path, body, flowCookie);
    expect([200, 401, 409]).toContain(replay.status);
    if (replay.status === 200) expect(replay.body.user.id).toBe(id);
    const { rows } = await db.query(`SELECT u.id, u.auth_user_id, g.method, g.enabled,
       (SELECT count(*)::int FROM tnm_private.role_policy_acceptances p WHERE p.account_id=u.id) AS receipts
       FROM public.users u JOIN tnm_private.account_login_grants g ON g.account_id=u.id
       WHERE u.auth_user_id=ANY($1::uuid[]) AND u.role='tutor'`, [[owner.uid, other.uid]]);
    expect(rows).toEqual([{ id, auth_user_id: owner.uid, method: 'phone_password', enabled: false, receipts: 0 }]);
  }, 25_000);

  it('T-API-196 AV-55 creates one onboarding account and prevents a business role switch into it', async () => {
    const owner = await uidFixture(), other = await uidFixture();
    const learner = await actor('learner', owner);
    const stranger = await actor('tutor', other);
    const session = await cookieSession(learner);
    const path = '/api/auth/accounts';
    const data = { role: 'tutor', initialLoginMethod: 'email_password', currentPassword: password, operationId: randomUUID() };
    const http = (body: object, headers: Record<string, string> = session) =>
      request(app.getHttpServer()).post(path).set({ ...headers, ...forwardTestClient() }).send(body);
    const { 'X-CSRF-Token': token, ...noCsrf } = session;
    expect(token).toBeDefined();
    expect((await http(data, {})).status).toBe(401);
    expect((await http(data, noCsrf)).status).toBe(403);
    const foreignContext = await http(data, { ...session, ...accountHeaders(stranger) });
    expect(foreignContext.status).toBe(409);
    expect(foreignContext.body.code).toBe('AUTH_ACCOUNT_CONTEXT_CHANGED');
    for (const dto of [{ ...data, role: undefined }, { ...data, role: 1 }, { ...data, currentPassword: 'x'.repeat(1025) }, { ...data, authUserId: other.uid }])
      expectInvalidDto(await http(dto));
    expect((await http({ ...data, currentPassword: 'wrong synthetic password' })).status).toBe(401);
    expect((await http({ ...data, role: 'learner' })).status).toBe(400);
    const parallel = await Promise.all([http(data), http(data)]);
    for (const result of parallel) expect([201, 401, 409]).toContain(result.status);
    const successful = parallel.filter(result => result.status === 201);
    expect(new Set(successful.map(result => result.body.user.id)).size).toBe(1);
    const [created] = successful;
    expect(created.body).toMatchObject({ accessScope: 'onboarding', user: { role: 'tutor' } });
    expect((await db.query("SELECT role FROM public.users WHERE auth_user_id=$1 ORDER BY role", [owner.uid])).rows).toEqual([{ role: 'learner' }, { role: 'tutor' }]);
    expect((await db.query("SELECT role FROM public.users WHERE auth_user_id=$1", [other.uid])).rows).toEqual([{ role: 'tutor' }]);
    expect((await db.query("SELECT enabled FROM tnm_private.account_login_grants WHERE account_id=$1", [created.body.user.id])).rows).toEqual([{ enabled: false }]);
    const repeat = await http({ ...data, operationId: randomUUID() });
    expect(repeat.status).toBe(401);
    expect((await db.query('SELECT id FROM public.users WHERE auth_user_id=$1 AND role=$2', [owner.uid, 'tutor'])).rows)
      .toEqual([{ id: created.body.user.id }]);

    const onboardingHeaders = await replySession(created);
    const denied = await request(app.getHttpServer()).get(methodsPath).set(onboardingHeaders).expect(403);
    expect(denied.body.code).toBe('AUTH_ONBOARDING_SCOPE');
    const learnerFlow = await publicPost('/api/auth/login', { email: owner.email, password });
    const learnerSession = await publicPost('/api/auth/account/select', {
      flowId: learnerFlow.body.flowId, accountId: learner.user.id, operationId: randomUUID(),
    }, browser(learnerFlow));
    expect(learnerSession.status).toBe(200);
    const learnerHeaders = await replySession(learnerSession);
    await request(app.getHttpServer()).post('/api/auth/account/switch')
      .set({ ...learnerHeaders, ...forwardTestClient() })
      .send({ accountId: created.body.user.id, password, operationId: randomUUID() }).expect(403);
    await request(app.getHttpServer()).get(methodsPath).set(learnerHeaders).expect(200);
  }, 40_000);

  it('T-API-195 switches only to a role of the same UID with an allowed login method and one fresh context', async () => {
    const owner = await uidFixture(), unrelated = await uidFixture();
    const learner = await actor('learner', owner), tutor = await actor('tutor', owner);
    const stranger = await actor('tutor', unrelated);
    const source = await cookieSession(learner);
    const endpoint = '/api/auth/account/switch';
    const data = { accountId: tutor.user.id, operationId: randomUUID(), password };
    const http = request(app.getHttpServer());
    const send = (headers: Record<string, string>, payload: object = data) =>
      http.post(endpoint).set({ ...headers, ...forwardTestClient() }).send(payload);
    const { 'X-CSRF-Token': _csrf, ...noCsrf } = source;
    await send({ Origin: origin }).expect(401);
    await send(noCsrf).expect(403);
    const wrongHeaders = await send({ ...source, ...accountHeaders(tutor) }).expect(409);
    expect(wrongHeaders.body.code).toBe('AUTH_ACCOUNT_CONTEXT_CHANGED');
    for (const input of [{ ...data, accountId: undefined }, { ...data, accountId: 12 },
      { ...data, password: 'x'.repeat(1025) }, { ...data, role: 'tutor' }]) expectInvalidDto(await send(source, input));
    await send(source, { ...data, password: 'wrong synthetic password' }).expect(401);
    await send(source, { ...data, accountId: randomUUID() }).expect(403);
    const denied = await send(source, { ...data, accountId: stranger.user.id });
    expect(denied.status).toBe(403);
    await http.get('/api/auth/me').set(source).expect(200);
    const count = async () => Number((await db.query('SELECT count(*) AS count FROM tnm_private.account_session_contexts WHERE account_id=$1', [tutor.user.id])).rows[0].count);
    const previousCount = await count();
    const switched = await Promise.all([send(source), send(source)]);
    expect(switched.some(response => response.status === 200)).toBe(true);
    expect(switched.every(response => [200, 401, 409].includes(response.status))).toBe(true);
    const [accepted] = switched.filter(response => response.status === 200);
    expect(accepted.body.user).toEqual(tutor.user);
    expect(accepted.body.context).not.toEqual(learner.context);
    expect(accepted.body).not.toHaveProperty('tokens');
    const contexts = switched.filter(response => response.status === 200).map(response => response.body.context.context);
    expect(new Set(contexts).size).toBe(1);
    expect(await count()).toBe(previousCount + 1);
    await http.get('/api/auth/me').set(source).expect(401);
    const current = await replySession(accepted);
    expect((await http.get('/api/auth/me').set(current).expect(200)).body.user).toEqual(tutor.user);
    const rejectedRebind = await send(source, { ...data, operationId: randomUUID() });
    expect(rejectedRebind.status).toBe(401);
    expect(await count()).toBe(previousCount + 1);
  }, 45_000);

  it('T-API-206/207 rejects malformed, unbound and cross-UID recovery, with one reset under concurrent replay', async () => {
    const owner = await uidFixture(), other = await uidFixture();
    const learner = await actor('learner', owner);
    await actor('tutor', other);
    const forgotPath = '/api/auth/password/forgot', resetPath = '/api/auth/password/reset';
    const recovery = { email: owner.email, role: 'learner' };
    const invalidEmail = 'missing@example.invalid';
    const post = (path: string, body: object) => request(app.getHttpServer()).post(path)
      .set({ Origin: origin, ...forwardTestClient() }).send(body);
    expect((await post(forgotPath, recovery)).status).toBe(403);
    for (const dto of [{ role: 'learner' }, { email: 123, role: 'learner' }, { email: 'a'.repeat(254) + '@a.test', role: 'learner' }, { ...recovery, authUserId: other.uid }])
      expectInvalidDto(await publicPost(forgotPath, dto));
    const [registered, dummy] = await Promise.all([
      publicPost(forgotPath, recovery),
      publicPost(forgotPath, { ...recovery, email: invalidEmail }),
    ]);
    expect(registered.status).toBe(202);
    expect(dummy.status).toBe(202);
    expect({ ...dummy.body, flowId: registered.body.flowId }).toEqual(registered.body);
    expect(registered.body.flowId).not.toBe(dummy.body.flowId);
    expect(Number((await db.query('SELECT count(*) FROM tnm_private.auth_recovery_outbox WHERE flow_id IN ($1,$2)', [
      registered.body.flowId, dummy.body.flowId,
    ])).rows[0].count)).toBe(2);
    expect(browser(registered)).not.toMatch(/tnm_(access|refresh)_dev=/);
    const input = { flowId: registered.body.flowId, operationId: randomUUID(), tokenHash: 'a'.repeat(64), newPassword: 'synthetic rotated fixture password' };
    const cookie = browser(registered);
    expect((await post(resetPath, input)).status).toBe(403);
    for (const dto of [{ ...input, newPassword: undefined }, { ...input, newPassword: 1 }, { ...input, newPassword: 'x'.repeat(129) }, { ...input, password: 'unexpected fixture' }])
      expectInvalidDto(await publicPost(resetPath, dto, cookie));
    const verified = identity.verifyEmail.mock.calls.length;
    expect((await publicPost(resetPath, input)).status).toBe(401);
    expect((await publicPost(resetPath, { ...input, flowId: dummy.body.flowId }, browser(dummy))).status).toBe(401);
    expect(identity.verifyEmail.mock.calls).toHaveLength(verified);
    const before = await db.query('SELECT credential_revision FROM tnm_private.account_auth_state WHERE account_id=$1', [learner.user.id]);
    identity.verifyEmail.mockResolvedValueOnce({ user: { id: other.uid, email: other.email, emailConfirmed: true } });
    expect((await publicPost(resetPath, input, cookie)).status).toBe(401);
    identity.verifyEmail.mockResolvedValueOnce({ user: { id: owner.uid, email: owner.email, emailConfirmed: true } });
    const results = await Promise.all([publicPost(resetPath, input, cookie), publicPost(resetPath, input, cookie)]);
    expect(results.some(result => result.status === 200)).toBe(true);
    for (const result of results) expect([200, 409]).toContain(result.status);
    expect((await publicPost(resetPath, input, cookie)).body).toEqual({ state: 'password_changed' });
    const after = await db.query('SELECT credential_revision FROM tnm_private.account_auth_state WHERE account_id=$1', [learner.user.id]);
    expect(Number(after.rows[0].credential_revision)).toBe(Number(before.rows[0].credential_revision) + 1);
    expect(identity.verifyEmail.mock.calls).toHaveLength(verified + 2);
  }, 25_000);

  it('T-API-068-AUTH-RBAC requires a session before listing methods and contact details', async () => {
    await request(app.getHttpServer()).get(methodsPath).expect(401);
  });

  it('T-API-069-CONTRACT returns warning and restriction history for only the selected account', async () => {
    const uid = await uidFixture();
    const learner = await actor('learner', uid), tutor = await actor('tutor', uid);
    const day = '2026-11-06T01:00:00.000Z';
    const lifted = '2026-11-07T01:00:00.000Z';
    const warning = randomUUID(), restriction = randomUUID();
    await db.query(`INSERT INTO public.account_warnings(id,user_id,reason,issued_at,revoked_at)
      VALUES ($1,$2,'Cảnh cáo tổng hợp của học viên',$3,$4)`, [warning, learner.user.id, day, lifted]);
    await db.query(`INSERT INTO public.account_restrictions(id,user_id,restriction_type,reason,starts_at,lifted_at)
      VALUES($1,$2,'cannot_accept_classes','Hạn chế tổng hợp của gia sư',$3,$4)`, [restriction, tutor.user.id, day, lifted]);
    const path = '/api/auth/restrictions';
    const http = request(app.getHttpServer());
    await http.get(path).expect(401);
    const learnerHistory = await http.get(path).set(await cookieSession(learner)).expect(200);
    expect(learnerHistory.headers['cache-control']).toBe('private, no-store');
    expect(learnerHistory.body).toEqual({ restrictions: [], warnings: [
      { id: warning, reason: 'Cảnh cáo tổng hợp của học viên', issuedAt: '2026-11-06T01:00:00+00:00', revokedAt: '2026-11-07T01:00:00+00:00' },
    ] });
    const tutorHistory = await http.get(path).set(await cookieSession(tutor)).expect(200);
    expect(tutorHistory.body).toEqual({ warnings: [], restrictions: [
      { id: restriction, reason: 'Hạn chế tổng hợp của gia sư', type: 'cannot_accept_classes', startsAt: '2026-11-06T01:00:00+00:00',
        endsAt: null, liftedAt: '2026-11-07T01:00:00+00:00' },
    ] });
  }, 25_000);

  it('T-API-068-CONTRACT T-API-197-MUTATION T-API-197-RACE-STATE T-API-002-MUTATION T-API-002-RACE-STATE preserve role contacts and grants through create, replay and removal', async () => {
    const owner = await uidFixture(), other = await uidFixture();
    const learner = await cookieSession(await actor('learner', owner));
    const tutor = await cookieSession(await actor('tutor', owner));
    const http = () => request(app.getHttpServer());
    const empty = {
      methods: [
        { method: 'email_password', enabled: true }, { method: 'facebook', enabled: false },
        { method: 'google', enabled: false }, { method: 'phone_password', enabled: false },
      ],
      primary: { email: owner.email, emailVerified: true, phone: '+' + owner.phone, phoneVerified: true },
      secondary: [],
    };
    expect((await http().get(methodsPath).set(learner).expect(200).expect('Content-Type', /application\/json/)).body).toEqual(empty);

    const add = { kind: 'email', value: other.email, operationId: randomUUID() };
    const { 'X-CSRF-Token': _token, ...noCsrf } = learner;
    const wrongContext = { ...learner, 'X-Account-Id': tutor['X-Account-Id'], 'X-Account-Context': tutor['X-Account-Context'] };
    const addAs = (headers: Record<string, string>, payload: object) =>
      http().post(contactsPath).set({ ...headers, ...forwardTestClient() }).send(payload);
    await addAs({ Origin: origin }, add).expect(401);
    await addAs(noCsrf, add).expect(403);
    await addAs(wrongContext, add).expect(409);
    for (const bad of [{ ...add, value: undefined }, { ...add, kind: 'unknown' }, { ...add, value: 17 },
      { ...add, value: 'x'.repeat(255) }, { ...add, accountId: tutor['X-Account-Id'] }]) expectInvalidDto(await addAs(learner, bad));
    expect((await http().get(methodsPath).set(learner).expect(200)).body).toEqual(empty);
    expect((await http().get(methodsPath).set(tutor).expect(200)).body).toEqual(empty);
    const [added, replay] = await Promise.all([
      http().post(contactsPath).set(learner).send(add).expect(200),
      http().post(contactsPath).set(learner).send(add).expect(200),
    ]);
    expect(added.body).toEqual({ state: 'updated', id: expect.any(String) });
    expect(replay.body).toEqual(added.body);
    await http().post(contactsPath).set(learner).send({ ...add, value: owner.email }).expect(409);
    expect((await http().get(methodsPath).set(learner).expect(200)).body)
      .toEqual({ ...empty, secondary: [{ id: added.body.id, kind: 'email', value: other.email }] });
    expect((await http().get(methodsPath).set(tutor).expect(200)).body).toEqual(empty);
    expect(await withBackend((client) => client.query(
      "SELECT account_id FROM tnm_private.auth_v5_recovery_target('email',$1,'learner')", [other.email],
    )).then(({ rows }) => rows)).toEqual([]);

    const remove = { id: added.body.id, operationId: randomUUID() };
    const removeAs = (headers: Record<string, string>, payload: object) =>
      http().delete(contactsPath).set({ ...headers, ...forwardTestClient() }).send(payload);
    await removeAs({ Origin: origin }, remove).expect(401);
    await removeAs(noCsrf, remove).expect(403);
    await removeAs(wrongContext, remove).expect(409);
    expect([403, 404]).toContain((await removeAs(tutor, remove)).status);
    for (const bad of [{ ...remove, id: undefined }, { ...remove, id: 'x'.repeat(80) },
      { ...remove, operationId: 7 }, { ...remove, accountId: tutor['X-Account-Id'] }]) expectInvalidDto(await removeAs(learner, bad));
    expect((await http().get(methodsPath).set(learner).expect(200)).body)
      .toEqual({ ...empty, secondary: [{ id: added.body.id, kind: 'email', value: other.email }] });
    const [removed, repeated] = await Promise.all([
      http().delete(contactsPath).set(learner).send(remove).expect(200),
      http().delete(contactsPath).set(learner).send(remove).expect(200),
    ]);
    expect(removed.body).toEqual({ state: 'updated', id: added.body.id });
    expect(repeated.body).toEqual(removed.body);
    expect((await http().get(methodsPath).set(learner).expect(200)).body).toEqual(empty);
  }, 35_000);

  it('AV-21/22/26/38/40 keeps secondary contacts outside UID authentication and refuses promotion to an occupied primary', async () => {
    const owner = await uidFixture(), foreign = await uidFixture();
    await db.query('UPDATE tnm_private.auth_uid_passwords SET password_record=$1 WHERE auth_user_id=$2',
      [await hashAccountPassword('Distinct password for the synthetic secondary contact'), foreign.uid]);
    const learner = await cookieSession(await actor('learner', owner));
    const tutor = await cookieSession(await actor('tutor', foreign));
    const http = request(app.getHttpServer());
    const add = (headers: Record<string, string>, kind: string, value: string) =>
      http.post(contactsPath).set({ ...headers, ...forwardTestClient() })
        .send({ kind, value, operationId: randomUUID() }).expect(200);
    const shared = `shared-contact-${owner.uid}@example.invalid`;
    await add(learner, 'email', shared);
    await add(tutor, 'email', shared);
    const phone = '+' + foreign.phone;
    await add(learner, 'email', foreign.email);
    await add(learner, 'phone', phone);
    const contactRows = await db.query(`SELECT account_id,kind,value FROM tnm_private.account_secondary_contacts
      WHERE account_id IN ($1,$2)`, [learner['X-Account-Id'], tutor['X-Account-Id']]);
    expect(contactRows.rows).toEqual(expect.arrayContaining([
      { account_id: learner['X-Account-Id'], kind: 'email', value: shared },
      { account_id: tutor['X-Account-Id'], kind: 'email', value: shared },
      { account_id: learner['X-Account-Id'], kind: 'email', value: foreign.email },
      { account_id: learner['X-Account-Id'], kind: 'phone', value: phone },
    ]));
    const verifiedBefore = identity.requestPrimaryChange.mock.calls.length;
    identity.bridgeEmail.mockResolvedValue({ accessToken: 'synthetic-contact-bridge',
      user: { id: owner.uid, email: owner.email, emailConfirmed: true } });
    try {
      const promotions = [];
      for (const [kind, value] of [['email', foreign.email], ['phone', phone]] as const) {
        const login = await publicPost('/api/auth/login', { [kind]: value, password });
        expect(login.status).toBe(401);
        expect(login.headers['set-cookie'] ?? []).toEqual([]);
        const promotion = await http.post('/api/auth/primary/start').set({ ...learner, ...forwardTestClient() })
          .send({ kind, value, currentPassword: password, operationId: randomUUID() });
        promotions.push({ kind, status: promotion.status, code: promotion.body.code });
      }
      expect(promotions).toEqual([
        { kind: 'email', status: 409, code: 'AUTH_PRIMARY_EMAIL_EXISTS' },
        { kind: 'phone', status: 409, code: 'AUTH_PRIMARY_PHONE_EXISTS' },
      ]);
      expect(identity.requestPrimaryChange.mock.calls).toHaveLength(verifiedBefore);
    } finally {
      identity.bridgeEmail.mockReset();
    }
    const primaries = await db.query('SELECT id,email,phone FROM auth.users WHERE id IN ($1,$2)', [owner.uid, foreign.uid]);
    expect(primaries.rows).toEqual(expect.arrayContaining([
      { id: owner.uid, email: owner.email, phone: owner.phone },
      { id: foreign.uid, email: foreign.email, phone: foreign.phone },
    ]));
    await http.get('/api/auth/me').set(learner).expect(200);
    await http.get('/api/auth/me').set(tutor).expect(200);
  }, 45_000);

  it('AV-41 changes the UID primary email while preserving an unconsenting sibling role through its alternate grant', async () => {
    const owner = await uidFixture(), google = randomUUID();
    await db.query("INSERT INTO auth.identities(id,user_id,provider) VALUES ($1,$2,'google')", [google, owner.uid]);
    const learner = await actor('learner', owner), tutor = await actor('tutor', owner, 'google', google);
    await db.query("INSERT INTO tnm_private.account_login_grants(account_id,method) VALUES ($1,'email_password')", [tutor.user.id]);
    const learnerHeaders = await cookieSession(learner);
    const http = request(app.getHttpServer());
    const target = `replacement-${owner.uid}@example.invalid`;
    const bridge = { accessToken: 'synthetic-primary-bridge', user: { id: owner.uid, email: owner.email } };
    identity.bridgeEmail.mockResolvedValueOnce(bridge);
    const start = await http.post('/api/auth/primary/start').set({ ...learnerHeaders, ...forwardTestClient() })
      .send({ kind: 'email', value: target, currentPassword: password, operationId: randomUUID() }).expect(200);
    expect(start.body).toMatchObject({ nextStep: 'email_verification' });
    expect((await db.query('SELECT account_id FROM tnm_private.auth_primary_consents WHERE flow_id=$1', [start.body.flowId])).rows)
      .toEqual([{ account_id: learner.user.id }]);
    identity.verifyEmail.mockImplementationOnce(async () => {
      await db.query('UPDATE auth.users SET email=$1,email_confirmed_at=now() WHERE id=$2', [target, owner.uid]);
      return { ...bridge, user: { ...bridge.user, email: target, emailConfirmed: true } };
    });
    const verified = await publicPost('/api/auth/primary/verify',
      { flowId: start.body.flowId, operationId: randomUUID(), tokenHash: randomUUID() }, browser(start));
    expect(verified.status).toBe(200);
    expect(verified.body).toEqual({ state: 'primary_updated' });
    const grants = await db.query('SELECT account_id,method,enabled FROM tnm_private.account_login_grants WHERE account_id IN ($1,$2)',
      [learner.user.id, tutor.user.id]);
    expect(grants.rows).toEqual(expect.arrayContaining([
      { account_id: learner.user.id, method: 'email_password', enabled: true },
      { account_id: tutor.user.id, method: 'email_password', enabled: false },
      { account_id: tutor.user.id, method: 'google', enabled: true },
    ]));
    const chooser = await publicPost('/api/auth/login', { email: target, password });
    expect(chooser.body.accounts).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: tutor.user.id, selectable: false }),
      expect.objectContaining({ id: learner.user.id, selectable: true }),
    ]));
    const candidates = await withBackend(client => client.query(
      "SELECT account_id FROM tnm_private.auth_v5_oauth_candidates($1,$2,'google')", [owner.uid, google]));
    expect(candidates.rows).toEqual([{ account_id: tutor.user.id }]);
  }, 45_000);

  it('T-API-003-RACE-STATE retains the only enabled login method for each active role', async () => {
    const owner = await uidFixture(), session = await actor('learner', owner);
    const headers = await cookieSession(session);
    const attempt = () => request(app.getHttpServer()).delete(methodsPath + '/email_password')
      .set(headers).send({ operationId: randomUUID() }).expect(409);
    await Promise.all([attempt(), attempt()]);
    const state = await request(app.getHttpServer()).get(methodsPath).set(headers).expect(200);
    expect(state.body.methods.filter((method: { enabled: boolean }) => method.enabled))
      .toEqual([{ method: 'email_password', enabled: true }]);
  }, 20_000);

  it('T-API-003/203 AV-51 revokes the selected grant session without changing the UID credential', async () => {
    const owner = await uidFixture(), foreignOwner = await uidFixture();
    const googleIdentity = randomUUID();
    await db.query("INSERT INTO auth.identities(id,user_id,provider) VALUES ($1,$2,'google')", [googleIdentity, owner.uid]);
    const tutor = await actor('tutor', owner, 'phone_password');
    await db.query("INSERT INTO tnm_private.account_login_grants(account_id,method) VALUES($1,'email_password')", [tutor.user.id]);
    const learner = await actor('learner', owner, 'google', googleIdentity);
    const stranger = await actor('learner', foreignOwner);
    const session = await cookieSession(learner);
    const http = request(app.getHttpServer());
    const credentials = { email: owner.email, password };
    const selection = async (body: object) => {
      const response = await publicPost('/api/auth/login', body);
      expect(response.status).toBe(200);
      return new Map(response.body.accounts.map((account: { role: string; selectable: boolean }) => [account.role, account.selectable]));
    };
    const tutorOnly = new Map([['tutor', true], ['learner', false]]);
    expect(await selection(credentials)).toEqual(tutorOnly);
    expect(await selection({ phone: '+' + owner.phone, password })).toEqual(tutorOnly);
    const grant = async (headers: Record<string, string>, body: object, method = 'email_password') =>
      http.post(methodsPath + '/' + method + '/link').set({ ...headers, ...forwardTestClient() }).send(body);
    const mutation = { operationId: randomUUID(), currentPassword: password };
    const { 'X-CSRF-Token': _nonce, ...noCsrf } = session;
    expect((await grant({ Origin: origin }, mutation)).status).toBe(401);
    expect((await grant(noCsrf, mutation)).status).toBe(403);
    expect((await grant({ ...session, ...accountHeaders(stranger) }, mutation)).status).toBe(409);
    for (const invalid of [{}, { ...mutation, currentPassword: 2 }, { ...mutation, currentPassword: 'x'.repeat(1025) },
      { ...mutation, userId: tutor.user.id }]) expectInvalidDto(await grant(session, invalid));
    expectInvalidDto(await grant(session, mutation, 'unsupported'));
    expect((await grant(session, { ...mutation, currentPassword: 'wrong synthetic password' })).status).toBe(401);
    const outcomes = await Promise.all([grant(session, mutation), grant(session, mutation)]);
    expect(outcomes.some(reply => reply.status === 200)).toBe(true);
    expect(outcomes.every(reply => [200, 401, 409].includes(reply.status))).toBe(true);
    const linked = outcomes.find(reply => reply.status === 200)!;
    expect(linked.body.user).toEqual(learner.user);

    const linkedSession = await replySession(linked);
    expect(await selection(credentials)).toEqual(new Map([['tutor', true], ['learner', true]]));
    expect(await selection({ phone: '+' + owner.phone, password })).toEqual(tutorOnly);
    const read = async (headers: Record<string, string>) => {
      const response = await http.get(methodsPath).set(headers).expect(200);
      return response.body.methods.filter((method: { enabled: boolean }) => method.enabled).map((method: { method: string }) => method.method);
    };
    expect(await read(linkedSession)).toEqual(['email_password', 'google']);
    const renewed = await grant(linkedSession, { ...mutation, operationId: randomUUID() }, 'phone_password');
    expect(renewed.status).toBe(200);
    const renewedSession = await replySession(renewed);
    expect(await read(renewedSession)).toEqual(['email_password', 'google', 'phone_password']);
    expect(await read(await cookieSession(tutor))).toEqual(['email_password', 'phone_password']);
    expect(await selection({ phone: '+' + owner.phone, password })).toEqual(new Map([['tutor', true], ['learner', true]]));

    const emailSignIn = await publicPost('/api/auth/login', credentials);
    expect(emailSignIn.status).toBe(200);
    const emailSession = await publicPost('/api/auth/account/select', {
      flowId: emailSignIn.body.flowId, accountId: learner.user.id, operationId: randomUUID(),
    }, browser(emailSignIn));
    expect(emailSession.status).toBe(200);
    const emailHeaders = await replySession(emailSession);
    await http.get('/api/auth/me').set(emailHeaders).expect(200);

    const revoke = (headers: Record<string, string>, body: object, method = 'email_password') =>
      http.delete(methodsPath + '/' + method).set({ ...headers, ...forwardTestClient() }).send(body);
    const unlink = { operationId: randomUUID() };
    const { 'X-CSRF-Token': _linkCsrf, ...missingNonce } = renewedSession;
    await revoke({ Origin: origin }, unlink).expect(401);
    await revoke(missingNonce, unlink).expect(403);
    await revoke({ ...renewedSession, ...accountHeaders(tutor) }, unlink).expect(409);
    for (const malformed of [{}, { operationId: 2 }, { operationId: 'x'.repeat(80) }, { ...unlink, accountId: tutor.user.id }])
      expectInvalidDto(await revoke(renewedSession, malformed));
    expectInvalidDto(await revoke(renewedSession, unlink, 'unsupported'));
    const [removed, replay] = await Promise.all([revoke(renewedSession, unlink).expect(200), revoke(renewedSession, unlink).expect(200)]);
    expect(removed.body).toEqual(replay.body);
    await http.get('/api/auth/me').set(emailHeaders).expect(401);
    expect(await read(renewedSession)).toEqual(['google', 'phone_password']);
    expect(await read(await cookieSession(tutor))).toEqual(['email_password', 'phone_password']);
    expect((await db.query('SELECT count(*)::integer AS count FROM tnm_private.auth_uid_passwords WHERE auth_user_id=$1', [owner.uid])).rows)
      .toEqual([{ count: 1 }]);
  }, 50_000);

  it('T-API-198-DTO-400 rejects incomplete, oversized or unknown email verification inputs', async () => {
    const path = '/api/auth/email/verify';
    const proof = { flowId: randomUUID(), tokenHash: randomUUID() };
    const previous = identity.verifyEmail.mock.calls.length;
    for (const invalid of [
      { tokenHash: proof.tokenHash }, { flowId: proof.flowId },
      { ...proof, tokenHash: 2 }, { ...proof, tokenHash: 'x'.repeat(257) },
      { ...proof, role: 'learner' }, { ...proof, otp: '111111' },
    ]) expectInvalidDto(await publicPost(path, invalid));
    expectInvalidDto(await publicPost(path + '?role=learner', proof));
    expect(identity.verifyEmail.mock.calls).toHaveLength(previous);
  });

  it('T-API-208/209/210 requires both password roles to consent before applying one primary email change', async () => {
    const owner = await uidFixture(), unrelated = await uidFixture();
    const learner = await actor('learner', owner), tutor = await actor('tutor', owner);
    const outsider = await actor('learner', unrelated);
    const source = await cookieSession(learner), sibling = await cookieSession(tutor), foreign = await cookieSession(outsider);
    const http = request(app.getHttpServer());
    const route = '/api/auth/primary/';
    const target = `primary-${owner.uid}@example.invalid`;
    const start = { operationId: randomUUID(), kind: 'email', value: target, currentPassword: password };
    const consent = { flowId: start.operationId, operationId: randomUUID(), currentPassword: password };
    const tokenHash = randomUUID();
    const verify = { flowId: start.operationId, tokenHash, operationId: randomUUID() };
    const identityCalls = identity.requestPrimaryChange.mock.calls.length;
    const call = (step: string, payload: object, headers: Record<string, string>, flowCookie?: string) =>
      http.post(route + step).set({ ...headers, ...forwardTestClient(),
        ...(flowCookie ? { Cookie: headers.Cookie + '; ' + flowCookie } : {}) }).send(payload);
    const { 'X-CSRF-Token': _sourceNonce, ...sourceWithoutNonce } = source;
    await call('start', start, { Origin: origin }).expect(401);
    await call('start', start, sourceWithoutNonce).expect(403);
    await call('start', start, { ...source, ...accountHeaders(outsider) }).expect(409);
    for (const malformed of [{ ...start, kind: undefined }, { ...start, value: 123 }, { ...start, value: 'x'.repeat(255) },
      { ...start, authUserId: unrelated.uid }]) expectInvalidDto(await call('start', malformed, source));
    const starts = await Promise.all([call('start', start, source), call('start', start, source)]);
    expect(starts.map(response => response.status).sort()).toEqual([200, 409]);
    const opened = starts.find(response => response.status === 200)!;
    expect(opened.body).toMatchObject({ flowId: start.operationId, state: 'waiting_role_consents',
      requiredAccounts: [{ id: tutor.user.id, role: 'tutor' }] });
    const flowCookie = browser(opened);
    expect((await call('start', start, source, flowCookie).expect(200)).body).toEqual(opened.body);
    expect((await call('start', { ...start, value: unrelated.email }, source, flowCookie)).status).toBe(409);
    expect(identity.requestPrimaryChange.mock.calls).toHaveLength(identityCalls);
    expect((await publicPost(route + 'verify', verify, flowCookie)).status).toBe(401);

    await call('consent', consent, { Origin: origin }).expect(401);
    await call('consent', consent, sourceWithoutNonce, flowCookie).expect(403);
    await call('consent', consent, { ...source, ...accountHeaders(outsider) }, flowCookie).expect(409);
    await call('consent', consent, sibling).expect(401);
    await call('consent', consent, foreign, flowCookie).expect(403);
    for (const invalid of [{ ...consent, flowId: undefined }, { ...consent, operationId: 60 },
      { ...consent, currentPassword: 'x'.repeat(1025) }, { ...consent, accountId: tutor.user.id }])
      expectInvalidDto(await call('consent', invalid, sibling, flowCookie));
    const sessionProof = { accessToken: 'synthetic-primary-access', user: { id: owner.uid, email: owner.email } };
    identity.bridgeEmail.mockResolvedValueOnce(sessionProof);
    identity.requestPrimaryChange.mockImplementationOnce(async (proof, kind, value) => {
      expect(proof.user.id === owner.uid && kind === 'email' && value === target).toBe(true);
    });
    const confirm = () => call('consent', consent, sibling, flowCookie);
    const approvals = await Promise.all([confirm(), confirm()]);
    expect(approvals.find(response => response.status === 200)?.body.nextStep).toBe('email_verification');
    expect(approvals.filter(response => [401, 409].includes(response.status))).toHaveLength(1);
    expect(identity.requestPrimaryChange.mock.calls).toHaveLength(identityCalls + 1);
    const approvalsInDb = await db.query('SELECT account_id FROM tnm_private.auth_primary_consents WHERE flow_id=$1 ORDER BY account_id', [start.operationId]);
    expect(approvalsInDb.rows).toEqual([learner.user.id, tutor.user.id].sort().map(account_id => ({ account_id })));
    const primary = () => db.query('SELECT email FROM auth.users WHERE id=$1', [owner.uid]).then(({ rows }) => rows[0].email);
    expect(await primary() === owner.email).toBe(true);

    await call('verify', verify, { Origin: origin }).expect(403);
    expect((await publicPost(route + 'verify', verify)).status).toBe(401);
    for (const invalid of [{ ...verify, flowId: undefined }, { ...verify, tokenHash: 6 }, { ...verify, tokenHash: 'x'.repeat(257) },
      { ...verify, accountId: learner.user.id }]) expectInvalidDto(await publicPost(route + 'verify', invalid, flowCookie));
    const verifications = identity.verifyEmail.mock.calls.length;
    identity.verifyEmail.mockImplementationOnce(async (input: { tokenHash: string; type: string }) => {
      expect(input.tokenHash === tokenHash && input.type === 'email_change').toBe(true);
      await db.query('UPDATE auth.users SET email=$1,email_confirmed_at=now() WHERE id=$2', [target, owner.uid]);
      return { ...sessionProof, user: { ...sessionProof.user, email: target, emailConfirmed: true } };
    });
    const finish = () => publicPost(route + 'verify', verify, flowCookie);
    const submissions = await Promise.all([finish(), finish()]);
    expect(submissions.find(response => response.status === 200)?.body).toEqual({ state: 'primary_updated' });
    expect(submissions.every(response => [200, 409].includes(response.status))).toBe(true);
    expect((await finish()).body).toEqual({ state: 'primary_updated' });
    expect(identity.verifyEmail.mock.calls).toHaveLength(verifications + 1);
    expect(await primary() === target).toBe(true);
    await http.get('/api/auth/me').set(source).expect(401);
    await http.get('/api/auth/me').set(sibling).expect(401);
    await http.get('/api/auth/me').set(foreign).expect(200);
    expect((await publicPost('/api/auth/login', { email: owner.email, password })).status).toBe(401);
    expect((await publicPost('/api/auth/login', { email: target, password })).body.accounts).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: learner.user.id, selectable: true }),
      expect.objectContaining({ id: tutor.user.id, selectable: true }),
    ]));
  }, 55_000);

  it('T-API-217/218/219/220 keeps new signup browser-bound and provisions one pending role after email and phone proof', async () => {
    const uid = randomUUID();
    const email = `${uid}@example.invalid`;
    const phone = '+1202555' + String(++fixtureSequence).padStart(4, '0');
    const signup = { method: 'email_password', role: 'learner', email, password, operationId: randomUUID() };
    const signupPath = '/api/auth/signup';
    const stages = [
      { path: signupPath + '/phone', input: { flowId: signup.operationId, phone } },
      { path: signupPath + '/verify', input: { flowId: signup.operationId, otp: '654321' } },
      { path: signupPath + '/complete', input: { flowId: signup.operationId, role: 'learner' } },
    ];
    const [phoneStep, verifyStep, complete] = stages;
    const http = request(app.getHttpServer());
    const noNonce = (path: string, body: object) => http.post(path).set({ Origin: origin, ...forwardTestClient() }).send(body);
    const accounts = async () => (await db.query(`SELECT id, role FROM public.users WHERE auth_user_id=$1`, [uid])).rows;
    await noNonce(signupPath, { ...signup, email: `csrf-fixture-${uid}@example.invalid` }).expect(403);
    const invalidSignups = [
      { email: undefined }, { password: 7 }, { password: 'x'.repeat(129) }, { phone }, { activated: true },
    ];
    for (const [index, invalid] of invalidSignups.entries()) {
      const dto = { ...signup, email: `dto-fixture-${index}-${uid}@example.invalid`, ...invalid };
      expectInvalidDto(await publicPost(signupPath, dto));
    }
    const existing = await uidFixture();
    await actor('tutor', existing);
    const reusedEmail = await publicPost(signupPath, { ...signup, email: existing.email, operationId: randomUUID() });
    expect(reusedEmail.status).toBe(409);
    expect(reusedEmail.body.code).toBe('AUTH_PRIMARY_EMAIL_EXISTS');
    const reusedPhone = await publicPost(signupPath, { method: 'phone_password', role: signup.role, password,
      phone: '+' + existing.phone, operationId: randomUUID() });
    expect(reusedPhone.status).toBe(409);
    expect(reusedPhone.body.code).toBe('AUTH_PRIMARY_PHONE_EXISTS');

    const previousSignups = identity.signupEmail.mock.calls.length;
    identity.signupEmail.mockImplementationOnce(async (address: string) => {
      expect(address === email).toBe(true);
      await db.query('INSERT INTO auth.users(id,email) VALUES($1,$2)', [uid, email]);
      return { authUserId: uid };
    });
    const starts = await Promise.all([publicPost(signupPath, signup), publicPost(signupPath, signup)]);
    expect(starts.map(result => result.status).sort()).toEqual([201, 409]);
    const initial = starts.find(result => result.status === 201)!;
    const flowCookie = browser(initial);
    expect(initial.body).toMatchObject({ flowId: signup.operationId, nextStep: 'email_verification' });
    expect((await publicPost(signupPath, signup, flowCookie)).body).toEqual(initial.body);
    expect(identity.signupEmail.mock.calls).toHaveLength(previousSignups + 1);
    expect(await accounts()).toEqual([]);

    for (const { path, input } of stages) {
      await noNonce(path, input).expect(403);
      expect((await publicPost(path, input)).status).toBe(401);
      for (const dto of [{ ...input, flowId: undefined }, { ...input, flowId: 23 },
        { ...input, flowId: 'x'.repeat(80) }, { ...input, ownerId: uid }]) expectInvalidDto(await publicPost(path, dto, flowCookie));
    }
    expectInvalidDto(await publicPost(phoneStep.path, { ...phoneStep.input, phone: '123' }, flowCookie));
    expectInvalidDto(await publicPost(verifyStep.path, { ...verifyStep.input, otp: 'wrong' }, flowCookie));
    expectInvalidDto(await publicPost(complete.path, { ...complete.input, role: 'admin' }, flowCookie));
    expect((await publicPost(phoneStep.path, phoneStep.input, flowCookie)).status).toBe(401);
    expect((await publicPost(complete.path, complete.input, flowCookie)).status).toBe(401);
    expect(await accounts()).toEqual([]);

    const proof = randomUUID();
    const temporary = { accessToken: 'synthetic-signup-access', user: { id: uid, email, emailConfirmed: true } };
    identity.verifyEmail.mockImplementationOnce(async (input: { tokenHash: string }) => {
      expect(input.tokenHash === proof).toBe(true);
      await db.query('UPDATE auth.users SET email_confirmed_at=now() WHERE id=$1', [uid]);
      return temporary;
    });
    const confirmed = await publicPost('/api/auth/email/verify', { flowId: signup.operationId, tokenHash: proof }, flowCookie);
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.nextStep).toBe('phone_required');
    const priorChallenges = identity.requestPrimaryChange.mock.calls.length;
    identity.requestPrimaryChange.mockResolvedValueOnce(undefined);
    const sendPhone = () => publicPost(phoneStep.path, phoneStep.input, flowCookie);
    const challenges = await Promise.all([sendPhone(), sendPhone()]);
    const issued = challenges.find(result => result.status === 200);
    expect(issued?.body.nextStep).toBe('phone_verification');
    expect(challenges.filter(result => [401, 409].includes(result.status))).toHaveLength(1);
    expect(identity.requestPrimaryChange.mock.calls).toHaveLength(priorChallenges + 1);
    expect((await sendPhone()).status).toBe(401);
    expect((await publicPost(complete.path, complete.input, flowCookie)).status).toBe(401);

    const priorProofs = identity.verifyPhone.mock.calls.length;
    identity.verifyPhone.mockImplementationOnce(async (input: { phone: string; otp: string; type: string }) => {
      expect(input.phone === phone && input.otp === verifyStep.input.otp && input.type === 'phone_change').toBe(true);
      await db.query('UPDATE auth.users SET phone=$2,phone_confirmed_at=now() WHERE id=$1', [uid, phone.slice(1)]);
      return { ...temporary, user: { ...temporary.user, phone, phoneConfirmed: true } };
    });
    const verifyPhone = () => publicPost(verifyStep.path, verifyStep.input, flowCookie);
    const proofs = await Promise.all([verifyPhone(), verifyPhone()]);
    expect(proofs.find(result => result.status === 200)?.body.nextStep).toBe('ready_to_complete');
    expect(proofs.filter(result => [401, 409].includes(result.status))).toHaveLength(1);
    expect(identity.verifyPhone.mock.calls).toHaveLength(priorProofs + 1);
    expect((await verifyPhone()).status).toBe(401);
    expect(await accounts()).toEqual([]);

    const finish = () => publicPost(complete.path, complete.input, flowCookie);
    const finished = await Promise.all([finish(), finish()]);
    expect(finished.every(result => [200, 409].includes(result.status))).toBe(true);
    const created = await finish();
    expect(created.status).toBe(200);
    expect(created.body).toMatchObject({ accessScope: 'onboarding', user: { id: expect.any(String), role: 'learner' } });
    expect(await accounts()).toEqual([created.body.user]);
    const grants = await db.query(`SELECT method,enabled FROM tnm_private.account_login_grants WHERE account_id=$1`, [created.body.user.id]);
    expect(grants.rows).toEqual([{ method: 'email_password', enabled: false }]);
    const refreshed = await http.get('/api/auth/me').set('Cookie', browser(created)).expect(200);
    expect(refreshed.body).toMatchObject({ user: created.body.user, accessScope: 'onboarding' });
  }, 50_000);

  it('T-API-211/212 allows Facebook only for explicitly linked roles and keeps unlinking scoped', async () => {
    const priorCleanup = identity.cleanup.mock.calls.length;
    const owner = await uidFixture();
    const learner = await actor('learner', owner);
    const tutor = await actor('tutor', owner);
    const identityId = randomUUID();
    await db.query("INSERT INTO auth.identities(id,user_id,provider) VALUES ($1,$2,'facebook')", [identityId, owner.uid]);
    identity.bridgeEmail.mockResolvedValueOnce({ accessToken: 'synthetic-bridge-access', user: { id: owner.uid } });
    providers.verifyFacebookCode.mockResolvedValue({
      authUserId: owner.uid, method: 'facebook', providerIdentityId: identityId, providerSubject: 'facebook-fixture-subject',
    });
    const startPath = '/api/auth/providers/facebook/start';
    const http = request(app.getHttpServer());
    const loginIntent = { intent: 'login', operationId: randomUUID() };
    await http.post(startPath).set({ Origin: origin, ...forwardTestClient() }).send(loginIntent).expect(403);
    expect((await publicPost(startPath, { intent: 'link', operationId: randomUUID() })).status).toBe(401);
    for (const invalid of [{ intent: 'login' }, { ...loginIntent, intent: 8 }, { ...loginIntent, currentPassword: 'x'.repeat(1025) },
      { ...loginIntent, accountId: learner.user.id }]) expectInvalidDto(await publicPost(startPath, invalid));
    expectInvalidDto(await publicPost('/api/auth/providers/unsupported/start', loginIntent));
    const signup = await publicPost(startPath, { operationId: randomUUID(), intent: 'signup' });
    expect(signup.status).toBe(403);
    expect(signup.body.code).toBe('AUTH_FACEBOOK_SIGNUP_DISABLED');
    expect(providers.startFacebook).not.toHaveBeenCalled();

    const starts = await Promise.all([publicPost(startPath, loginIntent), publicPost(startPath, loginIntent)]);
    expect(starts.map(response => response.status).sort()).toEqual([200, 409]);
    const unlinked = starts.find(response => response.status === 200)!;
    expect((await publicPost(startPath, loginIntent, browser(unlinked))).body).toEqual(unlinked.body);
    expect(providers.startFacebook).toHaveBeenCalledTimes(1);
    const unlinkedProof = { flowId: loginIntent.operationId, code: 'synthetic-unlinked-provider' };
    await http.post(callbackPath).set({ Origin: origin, ...forwardTestClient() }).send(unlinkedProof).expect(403);
    expect((await publicPost(callbackPath, unlinkedProof)).status).toBe(401);
    for (const invalid of [{ ...unlinkedProof, flowId: undefined }, { ...unlinkedProof, code: 8 },
      { ...unlinkedProof, code: 'x'.repeat(2049) }, { ...unlinkedProof, accountId: learner.user.id }])
      expectInvalidDto(await publicPost(callbackPath, invalid, browser(unlinked)));
    expect(providers.verifyFacebookCode).not.toHaveBeenCalled();
    const rejected = await publicPost(callbackPath, unlinkedProof, browser(unlinked));
    expect(rejected.status).toBe(401);
    expect(rejected.body.code).toBe('AUTH_METHOD_NOT_LINKED');
    expect(String(rejected.headers['set-cookie'] ?? '')).not.toMatch(/tnm_(access|refresh)_dev=[^;\s]+/);

    const linkId = randomUUID();
    const linked = await request(app.getHttpServer()).post(startPath).set(await cookieSession(tutor))
      .send({ operationId: linkId, intent: 'link', currentPassword: password }).expect(200);
    expect(linked.body).toEqual({ flowId: linkId, authorizationUrl: 'https://facebook.example.invalid/fixture' });
    const linkedCallback = await publicPost(callbackPath, { flowId: linkId, code: 'synthetic-link-code' }, browser(linked));
    expect(linkedCallback.status).toBe(200);
    expect(linkedCallback.body.user).toEqual({ id: tutor.user.id, role: 'tutor' });

    const methods = await request(app.getHttpServer()).get(methodsPath)
      .set(await cookieSession(learner)).expect(200);
    expect(methods.body.methods.find((method: { method: string }) => method.method === 'facebook'))
      .toEqual({ method: 'facebook', enabled: false });
    const loginId = randomUUID();
    const start = await publicPost(startPath, { intent: 'login', operationId: loginId });
    expect(start.status).toBe(200);
    const signinProof = { flowId: loginId, code: 'synthetic-login-code' };
    const beforeSignin = providers.verifyFacebookCode.mock.calls.length;
    const callbacks = await Promise.all([publicPost(callbackPath, signinProof, browser(start)), publicPost(callbackPath, signinProof, browser(start))]);
    const login = callbacks.find(response => response.status === 200)!;
    expect(callbacks.filter(response => [401, 409].includes(response.status))).toHaveLength(1);
    expect(providers.verifyFacebookCode.mock.calls).toHaveLength(beforeSignin + 1);
    expect((await publicPost(callbackPath, signinProof, browser(start))).status).toBe(401);
    expect(login.status).toBe(200);
    expect(login.body.state).toBe('account_selection_required');
    expect(login.body.accounts).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: learner.user.id, role: 'learner', selectable: false }),
      expect.objectContaining({ id: tutor.user.id, role: 'tutor', selectable: true }),
    ]));
    expect(login.body.accounts).toHaveLength(2);
    expect(login.body).not.toHaveProperty('user');
    const select = (accountId: string) => publicPost('/api/auth/account/select', {
      flowId: login.body.flowId, accountId, operationId: randomUUID(),
    }, browser(start));
    expect((await select(learner.user.id)).status).toBe(401);
    const selected = await select(tutor.user.id);
    expect(selected.status).toBe(200);
    expect(selected.body.user).toEqual({ id: tutor.user.id, role: 'tutor' });
    expect(selected.body).not.toHaveProperty('tokens');
    expect(identity.cleanup).toHaveBeenCalledTimes(priorCleanup + 1);

    identity.bridgeEmail.mockResolvedValueOnce({ accessToken: 'synthetic-learner-bridge', user: { id: owner.uid } });
    const learnerLinkId = randomUUID();
    const learnerLink = await http.post(startPath).set({ ...await cookieSession(learner), ...forwardTestClient() })
      .send({ operationId: learnerLinkId, intent: 'link', currentPassword: password }).expect(200);
    const learnerLinked = await publicPost(callbackPath, { flowId: learnerLinkId, code: 'synthetic-learner-link' }, browser(learnerLink));
    expect(learnerLinked.status).toBe(200);
    expect(learnerLinked.body.user).toEqual(learner.user);
    const grants = async () => (await db.query(`SELECT u.role,g.enabled,g.provider_identity_id FROM tnm_private.account_login_grants g
      JOIN public.users u ON u.id=g.account_id WHERE u.auth_user_id=$1 AND g.method='facebook' ORDER BY u.role`, [owner.uid])).rows;
    expect(await grants()).toEqual([
      { role: 'learner', enabled: true, provider_identity_id: identityId },
      { role: 'tutor', enabled: true, provider_identity_id: identityId },
    ]);
    const learnerAfterLink = await replySession(learnerLinked);
    await http.delete(methodsPath + '/facebook').set(learnerAfterLink)
      .send({ operationId: randomUUID() }).expect(200);
    expect(await grants()).toEqual([
      { role: 'learner', enabled: false, provider_identity_id: identityId },
      { role: 'tutor', enabled: true, provider_identity_id: identityId },
    ]);
    const nextStart = await publicPost(startPath, { intent: 'login', operationId: randomUUID() });
    expect(nextStart.status).toBe(200);
    const next = await publicPost(callbackPath, { flowId: nextStart.body.flowId, code: 'synthetic-tutor-only-after-unlink' }, browser(nextStart));
    expect(next.status).toBe(200);
    expect(next.body.accounts).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: learner.user.id, selectable: false }),
      expect.objectContaining({ id: tutor.user.id, selectable: true }),
    ]));

    const secondFacebook = randomUUID();
    identity.bridgeEmail.mockResolvedValueOnce({ accessToken: 'synthetic-second-facebook-bridge', user: { id: owner.uid } });
    const attempted = await http.post(startPath).set({ ...learnerAfterLink, ...forwardTestClient() })
      .send({ operationId: randomUUID(), intent: 'link', currentPassword: password }).expect(200);
    providers.verifyFacebookCode.mockImplementationOnce(async () => {
      await expect(db.query("INSERT INTO auth.identities(id,user_id,provider) VALUES ($1,$2,'facebook')", [secondFacebook, owner.uid]))
        .rejects.toMatchObject({ code: '23505', message: 'AUTH_FACEBOOK_IDENTITY_ALREADY_LINKED' });
      throw new ConflictException('AUTH_FACEBOOK_IDENTITY_ALREADY_LINKED');
    });
    const conflict = await publicPost(callbackPath, { flowId: attempted.body.flowId, code: 'synthetic-distinct-facebook-proof' }, browser(attempted));
    expect(conflict.status).toBe(409);
    expect((await db.query("SELECT id FROM auth.identities WHERE user_id=$1 AND provider='facebook'", [owner.uid])).rows)
      .toEqual([{ id: identityId }]);
    expect(await grants()).toEqual([
      { role: 'learner', enabled: false, provider_identity_id: identityId },
      { role: 'tutor', enabled: true, provider_identity_id: identityId },
    ]);
  }, 50_000);

  it('AV-12/13/14/27/28/31 keeps Google identity and permissions separate until the selected Learner role links Google', async () => {
    const owner = await uidFixture(), other = await uidFixture();
    const googleIdentity = randomUUID(), foreignIdentity = randomUUID();
    await db.query("INSERT INTO auth.identities(id,user_id,provider) VALUES ($1,$2,'google'),($3,$4,'google')",
      [googleIdentity, owner.uid, foreignIdentity, other.uid]);
    const tutor = await actor('tutor', owner, 'google', googleIdentity);
    const learner = await actor('learner', owner);
    const foreign = await actor('tutor', other, 'google', foreignIdentity);
    const learnerHeaders = await cookieSession(learner);
    const tutorHeaders = await cookieSession(tutor);
    const http = request(app.getHttpServer());
    const endpoint = '/api/auth/providers/google/start';
    const proof = { authUserId: owner.uid, providerIdentityId: googleIdentity, method: 'google' };
    const sibling = { authUserId: other.uid, providerIdentityId: foreignIdentity, method: 'google' };
    const grants = async () => (await db.query(`SELECT g.account_id,g.provider_identity_id,g.enabled
       FROM tnm_private.account_login_grants g JOIN public.users u ON u.id=g.account_id
       WHERE u.auth_user_id=ANY($1) AND g.method='google'`, [[owner.uid, other.uid]])).rows;
    const first = [
      { account_id: tutor.user.id, provider_identity_id: googleIdentity, enabled: true },
      { account_id: foreign.user.id, provider_identity_id: foreignIdentity, enabled: true },
    ];
    const startLogin = () => publicPost(endpoint, { intent: 'login', operationId: randomUUID() });
    const confirm = (start: Response, code: string) => publicPost(callbackPath, { flowId: start.body.flowId, code }, browser(start));
    const choice = async () => {
      const start = await startLogin();
      expect(start.status).toBe(200);
      providers.verifyGoogleCode.mockResolvedValueOnce(proof);
      const callback = await confirm(start, 'synthetic-google-login');
      expect(callback.status).toBe(200);
      const providerCalls = providers.verifyGoogleCode.mock.calls.length;
      const replay = await confirm(start, 'synthetic-google-login');
      expect(replay.status).toBe(401);
      expect(replay.headers['set-cookie'] ?? []).toEqual([]);
      expect(providers.verifyGoogleCode.mock.calls).toHaveLength(providerCalls);
      return new Map(callback.body.accounts.map((account: { role: string; selectable: boolean }) => [account.role, account.selectable]));
    };
    expect(await choice()).toEqual(new Map([['learner', false], ['tutor', true]]));
    await http.post('/api/auth/account/switch').set({ ...tutorHeaders, ...forwardTestClient() })
      .send({ accountId: learner.user.id, operationId: randomUUID() }).expect(403);
    await http.get('/api/auth/me').set(tutorHeaders).expect(200);
    expect(await grants()).toEqual(expect.arrayContaining(first));
    expect(await grants()).toHaveLength(2);

    const startLink = async () => {
      identity.bridgeEmail.mockResolvedValueOnce({ accessToken: 'synthetic-google-bridge', user: { id: owner.uid } });
      return http.post(endpoint).set({ ...learnerHeaders, ...forwardTestClient() })
        .send({ intent: 'link', operationId: randomUUID(), currentPassword: password }).expect(200);
    };
    const deniedLink = await startLink();
    providers.verifyGoogleCode.mockResolvedValueOnce(sibling);
    const denied = await confirm(deniedLink, 'synthetic-foreign-google-identity');
    expect([401, 403, 409]).toContain(denied.status);
    expect(await grants()).toEqual(expect.arrayContaining(first));
    expect(await grants()).toHaveLength(2);

    const ownLink = await startLink();
    providers.verifyGoogleCode.mockResolvedValueOnce(proof);
    const linked = await confirm(ownLink, 'synthetic-owned-google-identity');
    expect(linked.status).toBe(200);
    expect(linked.body.user).toEqual(learner.user);
    expect(await grants()).toEqual(expect.arrayContaining([
      ...first, { account_id: learner.user.id, provider_identity_id: googleIdentity, enabled: true },
    ]));
    expect(await grants()).toHaveLength(3);
    expect(await choice()).toEqual(new Map([['learner', true], ['tutor', true]]));
  }, 40_000);

  it('AUTH-08 refuses expired Google proofs and callbacks from a different browser before checking the provider', async () => {
    const startPath = '/api/auth/providers/google/start';
    const login = { intent: 'login' };
    const source = await publicPost(startPath, { ...login, operationId: randomUUID() });
    const unrelated = await publicPost(startPath, { ...login, operationId: randomUUID() });
    expect(source.status).toBe(200);
    expect(unrelated.status).toBe(200);
    const proof = { flowId: source.body.flowId, code: 'synthetic-expired-google-proof' };
    const providerCalls = providers.verifyGoogleCode.mock.calls.length;
    const wrongBrowser = await publicPost(callbackPath, proof, browser(unrelated));
    expect(wrongBrowser.status).toBe(401);
    expect(wrongBrowser.headers['set-cookie'] ?? []).toEqual([]);
    await db.query("UPDATE tnm_private.auth_flows SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1", [proof.flowId]);
    const expired = await publicPost(callbackPath, proof, browser(source));
    expect(expired.status).toBe(401);
    expect(expired.headers['set-cookie'] ?? []).toEqual([]);
    expect(providers.verifyGoogleCode.mock.calls).toHaveLength(providerCalls);
  }, 20_000);

  it('AV-29/30 distinguishes a Google email matching a secondary contact from an ungranted linked identity', async () => {
    const owner = await uidFixture(), googleUid = randomUUID();
    const googleEmail = `google-${googleUid}@example.invalid`;
    const existing = await actor('learner', owner);
    const existingGoogle = randomUUID(), newGoogle = randomUUID();
    await db.query('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())', [googleUid, googleEmail]);
    await db.query("INSERT INTO auth.identities(id,user_id,provider) VALUES ($1,$2,'google'),($3,$4,'google')",
      [existingGoogle, owner.uid, newGoogle, googleUid]);
    const appRequest = request(app.getHttpServer());
    await appRequest.post(contactsPath).set(await cookieSession(existing))
      .send({ kind: 'email', value: googleEmail, operationId: randomUUID() }).expect(200);
    const endpoint = '/api/auth/providers/google/start';
    const start = async (intent: 'signup' | 'login') => {
      const response = await publicPost(endpoint, { intent, operationId: randomUUID() });
      expect(response.status).toBe(200);
      return response;
    };
    const complete = (response: Response, code: string) => publicPost(callbackPath, { flowId: response.body.flowId, code }, browser(response));
    const signup = await start('signup');
    providers.verifyGoogleCode.mockResolvedValueOnce({ authUserId: googleUid, providerIdentityId: newGoogle, method: 'google' });
    const onboarding = await complete(signup, 'synthetic-new-google-proof');
    expect(onboarding.status).toBe(200);
    expect(onboarding.body).toMatchObject({ state: 'verification_required', nextStep: 'phone_required', flowId: signup.body.flowId });
    expect(String(onboarding.headers['set-cookie'] ?? '')).not.toMatch(/tnm_(access|refresh)_dev=[^;\s]+/);
    const flowOwner = await db.query('SELECT auth_user_id FROM tnm_private.auth_flows WHERE id=$1', [signup.body.flowId]);
    expect(flowOwner.rows).toEqual([{ auth_user_id: googleUid }]);
    expect((await db.query('SELECT id FROM public.users WHERE auth_user_id=$1', [googleUid])).rows).toEqual([]);
    const oldAccount = await appRequest.get(methodsPath).set(await cookieSession(existing)).expect(200);
    expect(oldAccount.body.secondary).toEqual([expect.objectContaining({ kind: 'email', value: googleEmail })]);

    const login = await start('login');
    providers.verifyGoogleCode.mockResolvedValueOnce({ authUserId: owner.uid, providerIdentityId: existingGoogle, method: 'google' });
    const denied = await complete(login, 'synthetic-primary-auto-linked-google-proof');
    expect(denied.status).toBe(401);
    expect(denied.body.code).toBe('AUTH_METHOD_NOT_LINKED');
    const grants = await db.query("SELECT method FROM tnm_private.account_login_grants WHERE account_id=$1 AND enabled", [existing.user.id]);
    expect(grants.rows).toEqual([{ method: 'email_password' }]);
  }, 30_000);

  it('AV-43 resets a Google-only UID via verified primary email without enabling password login', async () => {
    const owner = await uidFixture();
    await db.query('DELETE FROM tnm_private.auth_uid_passwords WHERE auth_user_id=$1', [owner.uid]);
    const google = randomUUID();
    await db.query("INSERT INTO auth.identities(id,user_id,provider) VALUES ($1,$2,'google')", [google, owner.uid]);
    const tutor = await actor('tutor', owner, 'google', google);
    const session = await cookieSession(tutor);
    const registered = await publicPost('/api/auth/password/forgot', { email: owner.email, role: 'tutor' });
    expect(registered.status).toBe(202);
    const input = { flowId: registered.body.flowId, operationId: randomUUID(), tokenHash: randomUUID(),
      newPassword: 'A synthetic new UID password' };
    const recovery = await db.query('SELECT auth_user_id FROM tnm_private.auth_flows WHERE id=$1', [registered.body.flowId]);
    expect(registered.body).toMatchObject({ state: 'verification_required', purpose: 'recovery', nextStep: 'email_verification' });
    const verifyPrevious = identity.verifyEmail.mock.calls.length;
    identity.verifyEmail.mockImplementationOnce(async (proof: { tokenHash: string; type: string }) => {
      expect(proof.tokenHash === input.tokenHash && proof.type === 'recovery').toBe(true);
      return { user: { id: owner.uid, email: owner.email, emailConfirmed: true } };
    });
    const answer = await publicPost('/api/auth/password/reset', input, browser(registered));
    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({ state: 'password_changed' });
    expect(recovery.rows).toEqual([{ auth_user_id: owner.uid }]);
    expect(identity.verifyEmail.mock.calls).toHaveLength(verifyPrevious + 1);
    expect((await db.query('SELECT auth_user_id FROM tnm_private.auth_uid_passwords WHERE auth_user_id=$1', [owner.uid])).rows)
      .toEqual([{ auth_user_id: owner.uid }]);
    const methods = await db.query("SELECT method,provider_identity_id FROM tnm_private.account_login_grants WHERE account_id=$1 AND enabled",
      [tutor.user.id]);
    expect(methods.rows).toEqual([{ method: 'google', provider_identity_id: google }]);
    await request(app.getHttpServer()).get('/api/auth/me').set(session).expect(401);
    const next = await publicPost('/api/auth/login', { email: owner.email, password: input.newPassword });
    expect(next.status).toBe(200);
    expect(next.body).toMatchObject({ state: 'account_selection_required',
      accounts: [expect.objectContaining({ id: tutor.user.id, selectable: false })] });
    const denied = await publicPost('/api/auth/account/select', {
      flowId: next.body.flowId, accountId: tutor.user.id, operationId: randomUUID(),
    }, browser(next));
    expect(denied.status).toBe(401);
    expect(denied.body.code).toBe('AUTH_FLOW_INVALID');
    expect(denied.headers['set-cookie'] ?? []).toEqual([]);
  }, 30_000);

  it('AV-44/45/46 resets a phone UID with a current proof and never uses secondary contacts as recovery channels', async () => {
    const owner = await uidFixture();
    await db.query('UPDATE auth.users SET email=NULL,email_confirmed_at=NULL WHERE id=$1', [owner.uid]);
    const learner = await actor('learner', owner, 'phone_password');
    const session = await cookieSession(learner);
    const secondary = `secondary-${owner.uid}@example.invalid`;
    const http = request(app.getHttpServer());
    await http.post(contactsPath).set({ ...session, ...forwardTestClient() })
      .send({ kind: 'email', value: secondary, operationId: randomUUID() }).expect(200);
    const forgot = '/api/auth/password/forgot', reset = '/api/auth/password/reset';
    const phone = '+' + owner.phone;
    const previousEmail = identity.verifyEmail.mock.calls.length;
    const secondaryFlow = await publicPost(forgot, { email: secondary, role: 'learner' });
    expect(secondaryFlow.status).toBe(202);
    const resetInput = { flowId: secondaryFlow.body.flowId, operationId: randomUUID(), tokenHash: randomUUID(),
      newPassword: 'Another synthetic UID password' };
    expect((await publicPost(reset, resetInput, browser(secondaryFlow))).status).toBe(401);
    expect(identity.verifyEmail.mock.calls).toHaveLength(previousEmail);
    const expire = await publicPost(forgot, { phone, role: 'learner' });
    expect(expire.status).toBe(202);
    await db.query("UPDATE tnm_private.auth_flows SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1", [expire.body.flowId]);
    const verifyPrevious = identity.verifyPhone.mock.calls.length;
    const change = { flowId: expire.body.flowId, operationId: randomUUID(), otp: '654321', newPassword: resetInput.newPassword };
    expect((await publicPost(reset, change, browser(expire))).status).toBe(401);
    expect(identity.verifyPhone.mock.calls).toHaveLength(verifyPrevious);
    await http.get('/api/auth/me').set(session).expect(200);
    const fresh = await publicPost(forgot, { phone, role: 'learner' });
    expect(fresh.status).toBe(202);
    const data = { ...change, flowId: fresh.body.flowId, operationId: randomUUID() };
    identity.verifyPhone.mockImplementationOnce(async (proof: { phone: string; otp: string; type: string }) => {
      expect(proof.phone === phone && proof.otp === data.otp && proof.type === 'sms').toBe(true);
      return { user: { id: owner.uid, phone, phoneConfirmed: true } };
    });
    const completed = await publicPost(reset, data, browser(fresh));
    expect(completed.status).toBe(200);
    expect(completed.body).toEqual({ state: 'password_changed' });
    expect(identity.verifyPhone.mock.calls).toHaveLength(verifyPrevious + 1);
    const enabled = await db.query('SELECT method FROM tnm_private.account_login_grants WHERE account_id=$1 AND enabled', [learner.user.id]);
    expect(enabled.rows).toEqual([{ method: 'phone_password' }]);
    await http.get('/api/auth/me').set(session).expect(401);
    expect((await publicPost('/api/auth/login', { phone, password })).status).toBe(401);
    const chooser = await publicPost('/api/auth/login', { phone, password: data.newPassword });
    expect(chooser.status).toBe(200);
    expect(chooser.body.accounts).toEqual([expect.objectContaining({ id: learner.user.id, selectable: true })]);
  }, 40_000);

  it('T-API-207-MUTATION rotates the verified UID password across its granted roles without changing grants', async () => {
    const owner = await uidFixture();
    const learner = await actor('learner', owner);
    const tutor = await actor('tutor', owner);
    const readGrants = () => db.query(`SELECT account_id,method,enabled FROM tnm_private.account_login_grants
      WHERE account_id IN ($1,$2) ORDER BY account_id,method`, [learner.user.id, tutor.user.id]).then(({ rows }) => rows);
    const before = await readGrants();
    const replacement = 'S1 synthetic replacement password';
    identity.verifyEmail.mockResolvedValueOnce({
      user: { id: owner.uid, email: owner.email, emailConfirmed: true },
    });
    const forgot = await publicPost('/api/auth/password/forgot', { email: owner.email, role: 'learner' });
    expect(forgot.status).toBe(202);
    expect(forgot.body).toMatchObject({ state: 'verification_required', nextStep: 'email_verification' });
    const reset = await publicPost('/api/auth/password/reset', {
      flowId: forgot.body.flowId, operationId: randomUUID(), tokenHash: 's1-fixture-verification-token',
      newPassword: replacement,
    }, browser(forgot));
    expect(reset.status).toBe(200);
    expect(reset.body).toEqual({ state: 'password_changed' });
    expect(await readGrants()).toEqual(before);

    const login = (credential: string) =>
      publicPost('/api/auth/login', { email: owner.email, password: credential });
    expect((await login(password)).status).toBe(401);
    for (const account of [learner, tutor]) {
      const pending = await login(replacement);
      expect(pending.status).toBe(200);
      expect(pending.body.state).toBe('account_selection_required');
      expect(pending.body).not.toHaveProperty('user');
      expect(pending.body.accounts).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: learner.user.id, selectable: true }),
        expect.objectContaining({ id: tutor.user.id, selectable: true }),
      ]));
      const selected = await publicPost('/api/auth/account/select', {
        flowId: pending.body.flowId, accountId: account.user.id, operationId: randomUUID(),
      }, browser(pending));
      expect(selected.status).toBe(200);
      expect(selected.body.user).toEqual(account.user);
    }
  }, 20_000);
});
