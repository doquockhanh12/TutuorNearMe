import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import type { Client } from 'pg';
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
  stop(): Promise<void>;
}
const { startTestCluster, createMigrationSnapshot, resetToSnapshot }: {
  startTestCluster(): Promise<TestCluster>;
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
  let app: INestApplication;
  let sessions: AccountSessionService;
  let record: string;
  let fixtureSequence = 100;
  const facebook = {
    startFacebook: vi.fn().mockResolvedValue({
      authorizationUrl: 'https://facebook.example.invalid/fixture',
      codeVerifier: 'fixture-pkce-verifier',
    }),
    verifyFacebookCode: vi.fn(),
  };
  const identity = {
    bridgeEmail: vi.fn(),
    verifyEmail: vi.fn(),
    cleanup: vi.fn().mockResolvedValue(undefined),
    sendRecoveryEmail: vi.fn().mockResolvedValue(undefined),
  };

  async function withBackend<T>(run: (client: Client) => Promise<T>) {
    const client: Client = await cluster.connect(database);
    try {
      await client.query('SET ROLE tnm_backend');
      return await run(client);
    } finally {
      await client.end();
    }
  }

  beforeAll(async () => {
    cluster = await startTestCluster();
    await createMigrationSnapshot(cluster);
    ({ db, database } = await resetToSnapshot(cluster, 1));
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
      .overrideProvider(IdentityProviderGateway).useValue(facebook)
      .overrideProvider(IdentitySessionGateway).useValue(identity)
      .compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.useGlobalFilters(new ApiErrorFilter());
    await app.listen(0, '127.0.0.1');
    sessions = app.get(AccountSessionService);
  }, 60_000);

  afterAll(async () => {
    try {
      await app?.close();
      await db?.end();
    } finally {
      await cluster?.stop();
    }
  }, 20_000);

  async function uidFixture() {
    const uid = randomUUID(), email = `${uid}@example.invalid`;
    const phone = '1202555' + String(++fixtureSequence).padStart(4, '0');
    await db.query(`INSERT INTO auth.users (id,email,email_confirmed_at,phone,phone_confirmed_at)
      VALUES ($1,$2,now(),$3,now())`, [uid, email, phone]);
    await db.query('INSERT INTO tnm_private.auth_uid_passwords(auth_user_id,password_record) VALUES ($1,$2)', [uid, record]);
    return { uid, email, phone };
  }

  async function actor(role: 'learner' | 'tutor', { uid, email }: Awaited<ReturnType<typeof uidFixture>>) {
    const id = randomUUID();
    await db.query(`INSERT INTO public.users(id, auth_user_id, role, status, username, full_name, display_name, email)
      VALUES ($1,$2,$3,'active',$4,'S1 synthetic account','S1 synthetic account',$5)`,
    [id, uid, role, 's1_' + id.replaceAll('-', '').slice(0, 16), email]);
    await db.query('INSERT INTO tnm_private.account_auth_state(account_id) VALUES ($1)', [id]);
    const { rows: [{ grant }] } = await db.query<{ grant: string }>(`INSERT INTO tnm_private.account_login_grants(account_id,method)
      VALUES ($1,'email_password') RETURNING id AS grant`, [id]);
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
    const csrf = await request(app.getHttpServer()).get('/api/auth/csrf/session').set(accountHeaders(session))
      .set('Cookie', cookie).expect(200);
    return { Cookie: cookie + '; ' + browser(csrf), Origin: origin, 'X-CSRF-Token': String(csrf.body.csrfToken), ...accountHeaders(session) };
  }

  async function publicPost(path: string, body: object, flowCookie?: string) {
    const csrf = await request(app.getHttpServer()).get('/api/auth/csrf').expect(200);
    return request(app.getHttpServer()).post(path).set({
      Cookie: flowCookie ? browser(csrf) + '; ' + flowCookie : browser(csrf),
      Origin: origin, 'X-CSRF-Token': String(csrf.body.csrfToken),
    }).send(body);
  }

  it('T-API-068-AUTH-RBAC requires a session before listing methods and contact details', async () => {
    await request(app.getHttpServer()).get(methodsPath).expect(401);
  });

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
    const [removed, repeated] = await Promise.all([
      http().delete(contactsPath).set(learner).send(remove).expect(200),
      http().delete(contactsPath).set(learner).send(remove).expect(200),
    ]);
    expect(removed.body).toEqual({ state: 'updated', id: added.body.id });
    expect(repeated.body).toEqual(removed.body);
    expect((await http().get(methodsPath).set(learner).expect(200)).body).toEqual(empty);
  }, 20_000);

  it('T-API-003-RACE-STATE retains the only enabled login method for each active role', async () => {
    const owner = await uidFixture(), session = await actor('learner', owner);
    const headers = await cookieSession(session);
    const attempt = () => request(app.getHttpServer()).delete(methodsPath + '/email_password')
      .set(headers).send({ operationId: randomUUID() }).expect(409);
    await Promise.all([attempt(), attempt()]);
    const state = await request(app.getHttpServer()).get(methodsPath).set(headers).expect(200);
    expect(state.body.methods.filter((method: { enabled: boolean }) => method.enabled))
      .toEqual([{ method: 'email_password', enabled: true }]);
  });

  it('T-API-211-MUTATION T-API-212-MUTATION uses a Facebook fixture only for an explicitly linked role', async () => {
    const owner = await uidFixture();
    const learner = await actor('learner', owner);
    const tutor = await actor('tutor', owner);
    const identityId = randomUUID();
    await db.query("INSERT INTO auth.identities(id,user_id,provider) VALUES ($1,$2,'facebook')", [identityId, owner.uid]);
    identity.bridgeEmail.mockResolvedValueOnce({ accessToken: 'synthetic-bridge-access', user: { id: owner.uid } });
    facebook.verifyFacebookCode.mockResolvedValue({
      authUserId: owner.uid, method: 'facebook', providerIdentityId: identityId, providerSubject: 'facebook-fixture-subject',
    });
    const startPath = '/api/auth/providers/facebook/start';
    const signup = await publicPost(startPath, { operationId: randomUUID(), intent: 'signup' });
    expect(signup.status).toBe(403);
    expect(signup.body.code).toBe('AUTH_FACEBOOK_SIGNUP_DISABLED');
    expect(facebook.startFacebook).not.toHaveBeenCalled();

    const linkId = randomUUID();
    const linked = await request(app.getHttpServer()).post(startPath).set(await cookieSession(learner))
      .send({ operationId: linkId, intent: 'link', currentPassword: password }).expect(200);
    expect(linked.body).toEqual({ flowId: linkId, authorizationUrl: 'https://facebook.example.invalid/fixture' });
    const linkedCallback = await publicPost(callbackPath, { flowId: linkId, code: 'synthetic-link-code' }, browser(linked));
    expect(linkedCallback.status).toBe(200);
    expect(linkedCallback.body.user).toEqual({ id: learner.user.id, role: 'learner' });

    const methods = await request(app.getHttpServer()).get(methodsPath)
      .set(await cookieSession(tutor)).expect(200);
    expect(methods.body.methods.find((method: { method: string }) => method.method === 'facebook'))
      .toEqual({ method: 'facebook', enabled: false });
    const loginId = randomUUID();
    const start = await publicPost(startPath, { intent: 'login', operationId: loginId });
    expect(start.status).toBe(200);
    const login = await publicPost(callbackPath, { flowId: loginId, code: 'synthetic-login-code' }, browser(start));
    expect(login.status).toBe(200);
    expect(login.body.state).toBe('account_selection_required');
    expect(login.body.accounts).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: learner.user.id, role: 'learner', selectable: true }),
      expect.objectContaining({ id: tutor.user.id, role: 'tutor', selectable: false }),
    ]));
    expect(login.body.accounts).toHaveLength(2);
    expect(login.body).not.toHaveProperty('user');
    const select = (accountId: string) => publicPost('/api/auth/account/select', {
      flowId: login.body.flowId, accountId, operationId: randomUUID(),
    }, browser(start));
    expect((await select(tutor.user.id)).status).toBe(401);
    const selected = await select(learner.user.id);
    expect(selected.status).toBe(200);
    expect(selected.body.user).toEqual({ id: learner.user.id, role: 'learner' });
    expect(selected.body).not.toHaveProperty('tokens');
    expect(identity.cleanup).toHaveBeenCalledOnce();
  }, 20_000);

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
