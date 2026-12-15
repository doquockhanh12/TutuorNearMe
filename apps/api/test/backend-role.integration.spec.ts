import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import request, { type Response } from 'supertest';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AuthModule } from '../src/auth/auth.module.js';
import { AuthScopeMiddleware } from '../src/auth/auth-scope.js';
import { PrismaModule } from '../src/prisma/prisma.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { LearnersModule } from '../src/learners/learners.module.js';
import { TutorsModule } from '../src/tutors/tutors.module.js';
import { ClassesModule } from '../src/classes/classes.module.js';
import { RequestsModule } from '../src/requests/requests.module.js';
import { LessonsModule } from '../src/lessons/lessons.module.js';
import { WalletModule } from '../src/wallet/wallet.module.js';
import { NotificationsModule } from '../src/notifications/notifications.module.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { IdentityModule } from '../src/identity/identity.module.js';
import { MessagingModule } from '../src/messaging/messaging.module.js';
import { loginV5Fixture, verifyV5FixtureContact, v5Headers, type V5FixtureSession } from './v5-session-fixture.js';
import { acceptRoleTerms } from './v5-class-fixture.js';
import { seedV5FundingFixture } from './v5-funding-fixture.js';

const enabled = process.env.AUTH02_LOCAL_INTEGRATION === '1';
type Identity = { authUserId: string; email: string; password: string };
type Actor = Identity & V5FixtureSession & { userId: string };

describe.runIf(enabled)('AUTH-02 tnm_backend on complete migrated disposable PostgreSQL', () => {
  let app: INestApplication;
  let admin: Pool;
  let backend: Pool;
  let learner: Actor;
  let otherLearner: Actor;
  let tutor: Actor;
  let tutorId: string;
  let disciplineId: string;
  let gradeId: string;
  let subjectId: string;
  let start: string;
  let end: string;
  const base = process.env.AUTH02_TEST_SUPABASE_URL!;
  const origin = 'https://127.0.0.1:3000';
  const csrfHmacKey = randomBytes(32).toString('base64url');

  let phoneSequence = 0;
  async function createIdentity(): Promise<Identity> {
    const email = `backend-role-${randomUUID()}@example.test`;
    const password = randomBytes(20).toString('hex');
    const created = await fetch(`${base}/auth/v1/admin/users`, {
      method: 'POST', headers: { Authorization: `Bearer ${process.env.AUTH02_TEST_ADMIN_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, email_confirm: true,
        phone: '+165055501' + String(phoneSequence++).padStart(2, '0'), phone_confirm: true }),
    });
    expect(created.status).toBe(200);
    const owner = await created.json();
    return { authUserId: owner.id, email, password };
  }

  async function actor(role: 'learner' | 'tutor' | 'admin'): Promise<Actor> {
    const identity = await createIdentity();
    const row = await admin.query(`INSERT INTO public.users(auth_user_id,role,full_name,display_name,email)
      VALUES ($1,$2,'Backend role test','Backend role test',$3) RETURNING id`, [identity.authUserId, role, identity.email]);
    const registration = { ...identity, userId: row.rows[0].id, role };
    return { ...registration, ...await loginV5Fixture({ app, admin, ...registration }) };
  }

  async function prepareProvisioning(identity: Identity, role: 'learner' | 'tutor', browser = false) {
    await verifyV5FixtureContact({ admin, ...identity });
    const csrf = browser ? await request(app.getHttpServer()).get('/api/auth/csrf').expect(200) : undefined;
    const headers: Record<string, string> = csrf ? {
      Origin: origin, Cookie: (csrf.headers['set-cookie'] as unknown as string[])[0].split(';')[0],
      'X-CSRF-Token': csrf.body.csrfToken,
    } : { 'X-TNM-Client': 'native' };
    const start = await request(app.getHttpServer()).post('/api/auth/signup').set(headers).send({
      operationId: randomUUID(), method: 'email_password', role, email: identity.email, password: identity.password,
    }).expect(201);
    expect(start.body.nextStep).toBe('email_verification');
    if (browser) {
      const flowCookies = start.headers['set-cookie'] as unknown as string[];
      headers.Cookie = [headers.Cookie, ...flowCookies.map(cookie => cookie.split(';')[0])].join('; ');
    }
    const flow = { flowId: start.body.flowId, ...(browser ? {} : { flowNonce: start.body.flowNonce }) };
    const link = await fetch(`${base}/auth/v1/admin/generate_link`, {
      method: 'POST', headers: { Authorization: `Bearer ${process.env.AUTH02_TEST_ADMIN_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'recovery', email: identity.email }),
    });
    expect(link.status).toBe(200);
    const proof = await link.json();
    expect(proof.hashed_token).toMatch(/^[a-zA-Z0-9_-]{20,256}$/);
    const verified = await request(app.getHttpServer()).post('/api/auth/signup/verify').set(headers)
      .send({ ...flow, tokenHash: proof.hashed_token }).expect(200);
    expect(verified.body.nextStep).toBe('ready_to_complete');
    return { complete: () => request(app.getHttpServer()).post('/api/auth/signup/complete').set(headers), flow, csrf };
  }

  function provisionedActor(identity: Identity, result: Response): Actor {
    expect(result.body).toMatchObject({ state: 'authenticated', accessScope: 'onboarding' });
    return { ...identity, userId: result.body.user.id, token: result.body.tokens.accessToken,
      accountId: result.body.context.accountId, accountContext: result.body.context.context };
  }

  function api(who: Actor, method: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string, body?: Record<string, unknown>) {
    const req = request(app.getHttpServer())[method](`/api/${path}`).set(v5Headers(who));
    return body === undefined ? req : req.send(method === 'post' && (['classes', 'tutors/me/offerings', 'requests', 'commercial-offers'].includes(path) || /^classes\/[^/]+\/applications$/.test(path))
      ? { operationId: randomUUID(), ...body } : body);
  }

  const weekly = (weekday: number) => ({ timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday, startsAt: '11:00' }] });

  let sharedOfferingId: string | undefined;

  async function offeringFor(weekday: number) {
    const slots = [2, 5, 6].map(day => ({ weekday: day, startsAt: '11:00' }));
    if (!sharedOfferingId) {
      const created = await api(tutor, 'post', 'tutors/me/offerings', {
        disciplineId, title: 'Security fixed-price class', feePerSessionMinor: '230000', sessionMinutes: 45, formats: ['online'],
        educationLevelIds: [gradeId], schedule: { timezone: 'Asia/Ho_Chi_Minh', slots },
      }).expect(201);
      expect(created.body).toMatchObject({ status: 'active', feePerSessionMinor: '230000', currency: 'VND' });
      sharedOfferingId = created.body.id as string;
    }
    const id = sharedOfferingId;
    const detail = await api(tutor, 'get', `tutors/me/offerings/${id}`).expect(200);
    expect(detail.body.schedule.timezone).toBe('Asia/Ho_Chi_Minh');
    expect(detail.body.schedule.weeklySlots).toHaveLength(slots.length);
    const slot = detail.body.schedule.weeklySlots.find((entry: { weekday: number }) => entry.weekday === weekday);
    expect(slot).toMatchObject({ weekday, startsAt: '11:00', sessionMinutes: 45 });
    return { id, slotId: slot.id as string };
  }

  async function bookFour(requestId: string, fee: string) {
    const read = async () => (await admin.query<{ id: string; starts_at: Date; ends_at: Date; fee: string; currency: string; status: string }>(
      'SELECT id,starts_at,ends_at,fee_per_session_minor::text AS fee,currency,status FROM public.lessons WHERE request_id=$1 ORDER BY starts_at',
      [requestId])).rows;
    await expect.poll(async () => (await read()).length, { timeout: 25000, interval: 500 }).toBe(4);
    const lessons = await read();
    expect(lessons.map(lesson => lesson.fee)).toEqual(Array(4).fill(fee));
    expect(lessons.map(lesson => lesson.currency)).toEqual(Array(4).fill('VND'));
    expect(lessons.map(lesson => lesson.status)).toEqual(Array(4).fill('scheduled'));
    expect(lessons.map(lesson => lesson.ends_at.getTime() - lesson.starts_at.getTime())).toEqual(Array(4).fill(45 * 60_000));
    expect(lessons.slice(1).map((lesson, index) => lesson.starts_at.getTime() - lessons[index].starts_at.getTime()))
      .toEqual(Array(3).fill(7 * 86400_000));
    const receipt = await api(learner, 'get', `requests/${requestId}/scheduling`).expect(200);
    expect(receipt.body).toMatchObject({ requestId, status: 'completed', winnerIds: expect.arrayContaining([requestId]) });
    return lessons;
  }

  async function createApplication(databaseUrl: string) {
    const config = new ConfigService({ DATABASE_URL: databaseUrl, NODE_ENV: 'production', SUPABASE_URL: base, CHAT_V2_ENABLED: 'true',
      HERE_API_KEY: '', SUPABASE_PUBLISHABLE_KEY: 'local-test-public-key', AUTH_SESSION_REGISTRY_MODE: 'enforced',
      AUTH_SESSION_ADMISSION_READY: 'true', APP_ORIGIN: 'https://127.0.0.1:3000', FRONTEND_URL: 'https://127.0.0.1:3000',
      CSRF_HMAC_KEY: csrfHmacKey });
    const module = await Test.createTestingModule({ imports: [
      ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), PrismaModule, AuthModule,
      LearnersModule, ClassesModule, TutorsModule, RequestsModule, LessonsModule, WalletModule, NotificationsModule, CatalogModule,
      IdentityModule, MessagingModule,
    ] }).overrideProvider(ConfigService).useValue(config).compile();
    const nest = module.createNestApplication();
    nest.use(cookieParser());
    const scope = new AuthScopeMiddleware();
    nest.use(scope.use.bind(scope));
    nest.setGlobalPrefix('api');
    nest.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await nest.init();
    return nest;
  }

  beforeAll(async () => {
    const url = new URL(process.env.AUTH02_TEST_RUNTIME_DATABASE_URL!);
    const adminUrl = new URL(process.env.AUTH02_TEST_DATABASE_URL!);
    if (url.hostname !== '127.0.0.1' || url.pathname !== '/auth02_test' || url.username !== 'tnm_backend' ||
      url.hostname !== adminUrl.hostname || url.port !== adminUrl.port || url.pathname !== adminUrl.pathname ||
      new URL(base).hostname !== '127.0.0.1' || !process.env.AUTH02_TEST_RUN_ID?.startsWith('auth02-disposable-')) {
      throw new Error('Only the labelled disposable Docker test database is authorized');
    }
    admin = new Pool({ connectionString: adminUrl.href });
    backend = new Pool({ connectionString: url.href });
    expect((await admin.query('SELECT run_id FROM public.auth02_test_environment')).rows)
      .toEqual([{ run_id: process.env.AUTH02_TEST_RUN_ID }]);
    app = await createApplication(url.href);
    await admin.query('DELETE FROM tnm_private.api_rate_limit_buckets');
    learner = await actor('learner'); otherLearner = await actor('learner'); tutor = await actor('tutor');
    // Synthetic KYC evidence belongs exclusively to this labelled test DB; use real constraints/triggers.
    for (const verifiedActor of [learner, otherLearner, tutor]) await admin.query(`INSERT INTO public.user_identity_documents
      (user_id,document_type,storage_key,document_number_ciphertext,document_number_hash,encryption_key_version,
       extracted_legal_name,extracted_date_of_birth,mime_type,size_bytes,sha256,verification_status,verification_method,verified_at)
      VALUES ($1,'identity_card','test-only/evidence',$2,$3,1,'Backend role test','1995-01-01','image/png',1,$4,'verified','provider',now())`,
    [verifiedActor.userId, Buffer.from('synthetic-test-ciphertext'), randomBytes(32), '0'.repeat(64)]);
    tutorId = (await admin.query(`INSERT INTO public.tutor_profiles(user_id,public_slug,moderation_status,session_minutes)
      VALUES ($1,$2,'approved',45) RETURNING id`, [tutor.userId, `backend-${randomUUID()}`])).rows[0].id;
    await acceptRoleTerms(admin, learner.userId);
    await acceptRoleTerms(admin, otherLearner.userId);
    await acceptRoleTerms(admin, tutor.userId, tutorId);
    await seedV5FundingFixture(admin, learner.userId, 'learner');
    await seedV5FundingFixture(admin, tutor.userId, 'tutor');
    gradeId = (await admin.query("SELECT id FROM public.education_levels WHERE is_selectable AND code='GRADE_6'")).rows[0].id;
    disciplineId = (await admin.query("SELECT id FROM public.disciplines WHERE is_active AND level_scheme='academic' ORDER BY id LIMIT 1")).rows[0].id;
    subjectId = (await admin.query('SELECT id FROM public.subjects WHERE is_active ORDER BY id LIMIT 1')).rows[0].id;
    const next = new Date(); next.setUTCDate(next.getUTCDate() + 7); next.setUTCHours(3, 0, 0, 0);
    start = next.toISOString(); end = new Date(next.getTime() + 45 * 60000).toISOString();
  }, 60000);

  afterAll(async () => { if (app) await app.close(); if (admin) await admin.end(); if (backend) await backend.end(); });
  // Persistent production buckets belong to the isolated case; never weaken admission limits.
  beforeEach(async () => { await admin.query('DELETE FROM tnm_private.api_rate_limit_buckets'); });

  it('runs every current migration verbatim and connects Prisma as a role without bypass, ownership or membership', async () => {
    const dir = new URL('../../../supabase/migrations/', import.meta.url);
    const expected = readdirSync(dir).filter((name) => /^\d+_.*\.sql$/.test(name)).sort().map((name) => ({
      name, sha256: createHash('sha256').update(readFileSync(new URL(name, dir), 'utf8').replaceAll('\r\n', '\n')).digest('hex'),
    }));
    expect((await admin.query('SELECT name,sha256 FROM public.auth02_test_migrations')).rows.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)).toEqual(expected);
    expect(await app.get(PrismaService).$queryRaw`SELECT current_user AS name`).toEqual([{ name: 'tnm_backend' }]);
    expect((await backend.query(`SELECT rolcanlogin,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,rolinherit,rolreplication
      FROM pg_roles WHERE rolname=current_user`)).rows).toEqual([{ rolcanlogin: true, rolsuper: false, rolbypassrls: false,
      rolcreatedb: false, rolcreaterole: false, rolinherit: false, rolreplication: false }]);
    expect((await admin.query(`SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname='tnm_backend'`)).rowCount).toBe(0);
    expect((await admin.query(`SELECT 1 FROM pg_class c JOIN pg_roles r ON r.oid=c.relowner WHERE r.rolname='tnm_backend'`)).rowCount).toBe(0);
    expect((await admin.query(`SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class
      WHERE relname LIKE 'app_session_%' AND relkind='r'`)).rows).toHaveLength(4);
    for (const row of (await admin.query(`SELECT relrowsecurity,relforcerowsecurity FROM pg_class
      WHERE relname LIKE 'app_session_%' AND relkind='r'`)).rows) expect(row).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
  });

  it('provisions concurrent Learner retries through real JWT, session, runtime grants and RLS exactly once', async () => {
    const identity = await createIdentity();
    const { complete, flow } = await prepareProvisioning(identity, 'learner');
    const results = await Promise.all([complete().send(flow), complete().send(flow)]);
    const completed = results.filter(result => result.status === 200);
    expect(completed.length).toBeGreaterThanOrEqual(1);
    for (const result of results) {
      if (result.status === 200) expect(result.body).toEqual(completed[0].body);
      else expect(result).toMatchObject({ status: 409, body: { code: 'AUTH_OPERATION_CONFLICT' } });
    }
    const fresh = provisionedActor(identity, completed[0]);
    expect(fresh.accountId).toBe(fresh.userId);
    await complete().send(flow).expect(200, completed[0].body);
    await complete().send({ ...flow, role: 'tutor' }).expect(409);
    const users = await admin.query('SELECT id,role,status,identity_verification_status,email,email_verified_at FROM public.users WHERE auth_user_id=$1', [fresh.authUserId]);
    expect(users.rows).toHaveLength(1);
    expect(users.rows[0]).toMatchObject({ id: fresh.userId, role: 'learner', status: 'active', identity_verification_status: 'unverified', email: fresh.email });
    expect(users.rows[0].email_verified_at).not.toBeNull();
    expect((await admin.query('SELECT user_id FROM public.learner_profiles WHERE user_id=$1', [fresh.userId])).rows).toEqual([{ user_id: fresh.userId }]);
    expect((await admin.query('SELECT account_id FROM tnm_private.auth_provision_receipts WHERE auth_user_id=$1', [fresh.authUserId])).rows)
      .toEqual([{ account_id: fresh.userId }]);
    await api(fresh, 'patch', 'learners/me/profile', { accountType: 'parent' }).expect(200);
    expect((await admin.query('SELECT account_type FROM public.learner_profiles WHERE user_id=$1', [fresh.userId])).rows).toEqual([{ account_type: 'parent' }]);
    await api(fresh, 'get', 'tutors').expect(403);
    expect((await api(fresh, 'get', `tutors/${tutorId}`).expect(403)).body.code).toBe('AUTH_ONBOARDING_SCOPE');
    await api(fresh, 'post', 'classes', { disciplineId, title: 'Forbidden class' }).expect(403);
  }, 30000);

  it('issues preprofile cookie CSRF and requires its session binding and trusted origin for provisioning', async () => {
    const identity = await createIdentity();
    const { complete, flow, csrf } = await prepareProvisioning(identity, 'learner', true);
    expect(csrf?.headers['cache-control']).toBe('no-store');
    await complete().unset('X-CSRF-Token').send(flow).expect(403);
    await complete().set('Origin', 'https://untrusted.invalid').send(flow).expect(403);
    expect((await admin.query('SELECT id FROM public.users WHERE auth_user_id=$1', [identity.authUserId])).rows).toHaveLength(0);
    const registered = await complete().send(flow).expect(200);
    expect(registered.body).toMatchObject({ state: 'authenticated', accessScope: 'onboarding', user: { role: 'learner' } });
    const cookies = (registered.headers['set-cookie'] as unknown as string[]).filter(cookie => /^[^=]+=[^;]/.test(cookie));
    const cookieHeader = cookies.map(cookie => cookie.split(';')[0]).join('; ');
    const headers = { Cookie: cookieHeader, Origin: origin, 'X-Account-Id': registered.body.context.accountId,
      'X-Account-Context': registered.body.context.context };
    const me = await request(app.getHttpServer()).get('/api/auth/me').set(headers).expect(200);
    expect(me.body.user).toEqual(registered.body.user);
    const patch = () => request(app.getHttpServer()).patch('/api/learners/me/profile').set(headers).send({ accountType: 'parent' });
    await patch().set('X-CSRF-Token', csrf!.body.csrfToken).expect(403);
    await patch().set('X-CSRF-Token', registered.body.csrfToken).expect(200);
  }, 30000);

  it('provisions an unverified Tutor with pending moderation and permits setup while blocking teaching mutations', async () => {
    const identity = await createIdentity();
    const { complete, flow } = await prepareProvisioning(identity, 'tutor');
    await complete().send({ ...flow, role: 'admin' }).expect(400);
    const fresh = provisionedActor(identity, await complete().send(flow).expect(200));
    expect((await admin.query('SELECT moderation_status FROM public.tutor_profiles WHERE user_id=$1', [fresh.userId])).rows)
      .toEqual([{ moderation_status: 'pending' }]);
    await api(fresh, 'get', 'tutors/me/profile').expect(200);
    await api(fresh, 'patch', 'tutors/me/profile', { bio: 'Synthetic tutor introduction' }).expect(200);
    await api(fresh, 'post', 'tutors/me/subjects', { subjectId }).expect(403);
    const listOfferings = await api(fresh, 'get', 'tutors/me/offerings').expect(403);
    expect(listOfferings.body.code).toBe('AUTH_ONBOARDING_SCOPE');
    const editSchedule = await api(fresh, 'patch', `tutors/me/offerings/${randomUUID()}`, { schedule: weekly(7) }).expect(403);
    expect(editSchedule.body.code).toBe('AUTH_ONBOARDING_SCOPE');
    await api(fresh, 'get', 'classes').expect(403);
    const denied = await api(fresh, 'post', 'tutors/me/offerings', { disciplineId, title: 'Forbidden offering', feePerSessionMinor: '100000', sessionMinutes: 45, formats: ['online'], educationLevelIds: [gradeId], schedule: weekly(7) }).expect(403);
    expect(denied.body.code).toBe('AUTH_ONBOARDING_SCOPE');
    expect((await admin.query('SELECT role,identity_verification_status FROM public.users WHERE id=$1', [fresh.userId])).rows)
      .toEqual([{ role: 'tutor', identity_verification_status: 'unverified' }]);
  }, 30000);

  it('uses immutable creator tuition and one receipt for concurrent offering creation and rejects changed replay payload', async () => {
    const operationId = randomUUID();
    const body = { operationId, disciplineId, title: 'Idempotent tutor offering', feePerSessionMinor: '240000', sessionMinutes: 45,
      formats: ['online'], educationLevelIds: [gradeId], schedule: weekly(1) };
    const results = await Promise.all([api(tutor, 'post', 'tutors/me/offerings', body), api(tutor, 'post', 'tutors/me/offerings', body)]);
    for (const result of results) expect(result.status).toBe(201);
    expect(results[0].body).toEqual(results[1].body);
    const id = results[0].body.id;
    expect((await admin.query('SELECT fee_per_session_minor::text AS price FROM public.class_listing_prices WHERE tutor_offering_id=$1', [id])).rows)
      .toEqual([{ price: '240000' }]);
    expect((await admin.query('SELECT response FROM public.core_api_mutation_receipts WHERE actor_user_id=$1 AND operation_id=$2', [tutor.userId, operationId])).rows)
      .toEqual([{ response: results[0].body }]);
    await api(tutor, 'post', 'tutors/me/offerings', { ...body, feePerSessionMinor: '250000' }).expect(409);
    await expect(backend.query('UPDATE public.core_api_mutation_receipts SET response=$1::jsonb WHERE actor_user_id=$2', ['{}', tutor.userId])).rejects.toMatchObject({ code: '42501' });
    const listed = await api(learner, 'get', 'tutors').expect(200);
    const card = listed.body.data.find((item: { id: string }) => item.id === tutorId);
    expect(card).toBeDefined();
    for (const key of ['bio', 'teaching_approach', 'email', 'phone_e164', 'legal_name', 'date_of_birth', 'user_addresses']) expect(card).not.toHaveProperty(key);
    const detail = await api(learner, 'get', `tutors/${tutorId}`).expect(200);
    expect(detail.body.tutor_offerings.find((item: { id: string }) => item.id === id).class_listing_prices)
      .toEqual({ fee_per_session_minor: '240000', currency: 'VND' });
  });

  it('rejects missing creation keys before writes and denies privileged provisioning fields at the runtime role', async () => {
    const invalid = await request(app.getHttpServer()).post('/api/tutors/me/offerings').set(v5Headers(tutor))
      .send({ disciplineId, title: 'Missing creation key', feePerSessionMinor: '200000', sessionMinutes: 45,
        formats: ['online'], educationLevelIds: [gradeId], schedule: weekly(1) }).expect(400);
    expect(JSON.stringify(invalid.body)).toContain('operationId');
    expect((await admin.query("SELECT id FROM public.tutor_offerings WHERE tutor_id=$1 AND title='Missing creation key'", [tutorId])).rows).toEqual([]);
    const fresh = await createIdentity();
    await expect(backend.query(`INSERT INTO public.users(auth_user_id,role,full_name,display_name)
      VALUES ($1,'admin','Synthetic','Synthetic')`, [fresh.authUserId])).rejects.toMatchObject({ code: '42501' });
    await expect(backend.query(`INSERT INTO public.users(auth_user_id,role,full_name,display_name,identity_verification_status)
      VALUES ($1,'learner','Synthetic','Synthetic','verified')`, [fresh.authUserId])).rejects.toMatchObject({ code: '42501' });
    await expect(backend.query('SELECT email FROM auth.users WHERE id=$1', [fresh.authUserId])).rejects.toMatchObject({ code: '42501' });
    expect((await admin.query('SELECT id FROM public.users WHERE auth_user_id=$1', [fresh.authUserId])).rows).toHaveLength(0);
  });

  it('rolls back the application user if role-profile creation fails under real PostgreSQL', async () => {
    const fresh = await createIdentity();
    const first = await prepareProvisioning(fresh, 'learner');
    // This test-only trigger exists solely in the validated disposable database.
    await admin.query(`CREATE FUNCTION public.core_test_profile_failure() RETURNS trigger LANGUAGE plpgsql AS $test$
      BEGIN
        IF EXISTS (SELECT 1 FROM public.users WHERE id=NEW.user_id AND auth_user_id='${fresh.authUserId}'::uuid) THEN
          RAISE EXCEPTION 'Synthetic provisioning failure';
        END IF;
        RETURN NEW;
      END; $test$;
      CREATE TRIGGER core_test_profile_failure BEFORE INSERT ON public.learner_profiles
      FOR EACH ROW EXECUTE FUNCTION public.core_test_profile_failure()`);
    try {
      await first.complete().send(first.flow).expect(503);
      expect((await admin.query('SELECT account_id FROM tnm_private.auth_provision_receipts WHERE auth_user_id=$1', [fresh.authUserId])).rows).toHaveLength(0);
      expect((await admin.query('SELECT id FROM public.users WHERE auth_user_id=$1', [fresh.authUserId])).rows).toHaveLength(0);
    } finally {
      await admin.query('DROP TRIGGER core_test_profile_failure ON public.learner_profiles; DROP FUNCTION public.core_test_profile_failure()');
    }
    await first.complete().send(first.flow).expect(409);
    const retry = await prepareProvisioning(fresh, 'learner');
    const recovered = provisionedActor(fresh, await retry.complete().send(retry.flow).expect(200));
    expect((await admin.query('SELECT user_id FROM public.learner_profiles WHERE user_id=$1', [recovered.userId])).rows).toEqual([{ user_id: recovered.userId }]);
  }, 30000);

  it('allows Learner read/edit APIs and preserves role checks and private ownership', async () => {
    await api(learner, 'get', 'auth/me').expect(200);
    await request(app.getHttpServer()).get('/api/learners/me/profile')
      .set('Authorization', 'Bearer ' + learner.token).expect(401);
    await api(learner, 'get', 'learners/me/profile').set('X-Account-Context', otherLearner.accountContext).expect(409);
    await api(learner, 'get', 'users/me/profile').expect(200);
    await api(learner, 'get', 'learners/me/profile').expect(200);
    const addressLine = 'Test-only resolved learner address';
    const address = (await admin.query("INSERT INTO public.user_addresses(user_id,label,address_line,latitude,longitude) VALUES($1,'Home',$2,10.77,106.69) RETURNING id", [learner.userId, addressLine])).rows[0];
    await admin.query('UPDATE public.users SET default_address_id=$2 WHERE id=$1', [learner.userId, address.id]);
    const unresolved = await api(learner, 'patch', 'learners/me/profile', { displayName: 'Must not be written', addressLine: 'Unresolved synthetic address' }).expect(400);
    expect(unresolved.body.code).toBe('LEARNER_ADDRESS_UNRESOLVED');
    const afterRejection = await api(learner, 'get', 'learners/me/profile').expect(200);
    expect(afterRejection.body.display_name).not.toBe('Must not be written');
    expect(afterRejection.body.user_addresses).toEqual([expect.objectContaining({ id: address.id, address_line: addressLine })]);
    const edited = await api(learner, 'patch', 'learners/me/profile', { displayName: 'Edited test learner' }).expect(200);
    expect(edited.body.display_name).toBe('Edited test learner');
    expect(edited.body.user_addresses).toEqual(afterRejection.body.user_addresses);
    expect((await api(otherLearner, 'get', 'learners/me/profile').expect(200)).body.user_addresses).toHaveLength(0);
    await api(tutor, 'patch', 'learners/me/profile', { displayName: 'Wrong role' }).expect(403);
    await request(app.getHttpServer()).get('/api/learners/me/profile').expect(401);
  });

  it('allows Tutor profile, identity-correction and subject APIs without granting KYC/approval writes', async () => {
    await api(tutor, 'get', 'tutors/me/profile').expect(200);
    const addressed = await api(tutor, 'patch', 'tutors/me/profile', { addressLine: 'Test-only tutor address' }).expect(200);
    expect(addressed.body.geocodingStatus).toBe('unresolved');
    const correction = await api(tutor, 'patch', 'tutors/me/profile', {
      requestedLegalName: 'Corrected test identity', correctionReason: 'Synthetic test correction evidence',
    }).expect(200);
    expect(correction.body.identityCorrection.status).toBe('pending');
    await api(tutor, 'post', 'tutors/me/subjects', { subjectId }).expect(201);
    const noOp = await api(tutor, 'patch', `tutors/me/subjects/${subjectId}`, {}).expect(400);
    expect(noOp.body.code).toBe('EMPTY_TUTOR_SUBJECT_UPDATE');
    await api(tutor, 'delete', `tutors/me/subjects/${subjectId}`).expect(204);
    await api(learner, 'get', 'tutors/me/profile').expect(403);
    expect((await admin.query('SELECT identity_verification_status FROM public.users WHERE id=$1', [tutor.userId])).rows[0].identity_verification_status).toBe('verified');
  });

  it('publishes an offering weekly schedule and verifies funded direct-request snapshots with real triggers', async () => {
    const publicRetired = await api(learner, 'get', `tutors/${tutorId}/availability?from=${start}&to=${end}`).expect(410);
    expect(publicRetired.body.code).toBe('SHARED_AVAILABILITY_RETIRED');
    expect((await api(tutor, 'get', `tutors/me/availability?from=${start}&to=${end}`).expect(410)).body.code)
      .toBe('GLOBAL_AVAILABILITY_REMOVED');
    const offering = await offeringFor(2);
    const publicDetail = await api(learner, 'get', `tutors/${tutorId}/offerings/${offering.id}`).expect(200);
    expect(publicDetail.body).toMatchObject({ feePerSessionMinor: '230000', schedule: { timezone: 'Asia/Ho_Chi_Minh' } });
    expect(publicDetail.body.schedule.weeklySlots.map((slot: { weekday: number }) => slot.weekday)).toEqual([2, 5, 6]);
    const selectedSlot = publicDetail.body.schedule.weeklySlots.find((slot: { id: string }) => slot.id === offering.slotId);
    expect(selectedSlot).toEqual({ id: offering.slotId, weekday: 2, startsAt: '11:00', sessionMinutes: 45 });
    expect((await api(learner, 'post', 'requests', { offeringId: offering.id, scheduleSlotIds: [randomUUID()], format: 'online' }).expect(409)).body.code)
      .toBe('OFFERING_SCHEDULE_REQUIRED');
    const proposal = await api(learner, 'post', 'requests', { offeringId: offering.id, scheduleSlotIds: [offering.slotId], format: 'online', goal: 'Test fixed request' }).expect(201);
    const requestId = proposal.body.id as string;
    expect(proposal.body).toMatchObject({ status: 'pending', feePerSessionMinor: '230000' });
    const proposed = (await admin.query('SELECT starts_at,ends_at FROM public.request_schedule_slots WHERE request_id=$1 ORDER BY starts_at', [requestId])).rows;
    expect(proposed).toHaveLength(4);
    await api(tutor, 'post', `requests/${requestId}/accept`, { operationId: randomUUID() }).expect(200);
    expect((await admin.query('SELECT id FROM public.lessons WHERE request_id=$1', [requestId])).rows).toEqual([]);
    await api(otherLearner, 'post', `requests/${requestId}/fund`, { operationId: randomUUID() }).expect(404);
    await api(learner, 'post', `requests/${requestId}/fund`, { operationId: randomUUID() }).expect(200);
    const lessons = await bookFour(requestId, '230000');
    expect(lessons.map(({ starts_at, ends_at }) => ({ starts_at, ends_at }))).toEqual(proposed);
    const accepted = await api(learner, 'get', `requests/${requestId}`).expect(200);
    expect(accepted.body.status).toBe('accepted');
    expect(accepted.body.fee_per_session_minor).toBe('230000');
    const ownedLessons = await api(tutor, 'get', 'lessons').expect(200);
    expect(ownedLessons.body.data.filter((lesson: { id: string }) => lessons.some(row => row.id === lesson.id)).map((lesson: { fee_per_session_minor: string }) => lesson.fee_per_session_minor)).toEqual(Array(4).fill('230000'));
    for (const lesson of lessons) {
      await api(learner, 'get', `lessons/${lesson.id}`).expect(200);
      await api(otherLearner, 'get', `lessons/${lesson.id}`).expect(404);
    }
    await api(otherLearner, 'get', `requests/${requestId}`).expect(404);
    await api(otherLearner, 'get', `requests/${requestId}/scheduling`).expect(404);
  }, 35000);

  it('allows Learner class creation/cancellation without granting physical deletion or price modification', async () => {
    const listing = await api(learner, 'post', 'classes', {
      disciplineId, title: 'Test learner class', learningGoal: 'Test class creation', feePerSessionMinor: '200000',
      sessionMinutes: 45, format: 'online', educationLevelIds: [gradeId], schedule: weekly(3),
    }).expect(201);
    const id = listing.body.id as string;
    expect(listing.body.feePerSessionMinor).toBe('200000');
    await admin.query("UPDATE public.class_posts SET moderation_status='pending' WHERE id=$1", [id]);
    const ownDetail = await api(learner, 'get', `classes/${id}`).expect(200);
    expect(ownDetail.body.feePerSessionMinor).toBe('200000');
    for (const key of ['learner_id', 'user_addresses', 'email', 'phone_e164']) expect(ownDetail.body).not.toHaveProperty(key);
    await api(otherLearner, 'get', `classes/${id}`).expect(404);
    await api(tutor, 'get', `classes/${id}`).expect(404);
    await api(otherLearner, 'delete', `classes/${id}`).expect(404);
    const cancelled = await api(learner, 'delete', `classes/${id}`).expect(200);
    await api(learner, 'delete', `classes/${id}`).expect(200, cancelled.body);
    expect((await admin.query('SELECT status FROM public.class_posts WHERE id=$1', [id])).rows).toEqual([{ status: 'cancelled' }]);
    await expect(backend.query('DELETE FROM public.class_posts WHERE id=$1', [id])).rejects.toMatchObject({ code: '42501' });
    await expect(backend.query('UPDATE public.class_listing_prices SET fee_per_session_minor=1 WHERE class_post_id=$1', [id])).rejects.toMatchObject({ code: '42501' });
  });

  it('allows class application selection and preserves fixed-price Lesson snapshots through invoker scheduling triggers', async () => {
    const expertise = await offeringFor(6);
    const listing = await api(learner, 'post', 'classes', {
      disciplineId, title: 'Test class application', learningGoal: 'Test selection', feePerSessionMinor: '210000',
      sessionMinutes: 45, format: 'online', educationLevelIds: [gradeId], schedule: weekly(4),
    }).expect(201);
    const id = listing.body.id as string;
    await admin.query("UPDATE public.class_posts SET moderation_status='approved' WHERE id=$1", [id]);
    expect((await api(tutor, 'get', `classes/${id}`).expect(200)).body.feePerSessionMinor).toBe('210000');
    const publicClasses = await api(tutor, 'get', 'classes').expect(200);
    expect(publicClasses.body.data.map((item: { id: string }) => item.id)).toContain(id);
    const application = await api(tutor, 'post', `classes/${id}/applications`, { offeringId: expertise.id }).expect(201);
    expect(application.body.feePerSessionMinor).toBe('210000');
    const selection = `classes/${id}/applications/${application.body.id}/accept`;
    const consent = { operationId: randomUUID(), paymentConsent: true };
    await api(otherLearner, 'post', selection, consent).expect(404);
    await api(learner, 'post', selection, { ...consent, paymentConsent: false }).expect(400);
    expect((await admin.query('SELECT id FROM public.tutoring_requests WHERE class_application_id=$1', [application.body.id])).rows).toEqual([]);
    const accepted = await api(learner, 'post', selection, consent).expect(200);
    const requestId = accepted.body.requestId as string;
    const lessons = await bookFour(requestId, '210000');
    const resolved = await api(learner, 'get', `requests/${requestId}`).expect(200);
    expect(resolved.body).toMatchObject({ status: 'accepted', fee_per_session_minor: '210000' });
    await api(learner, 'post', selection, consent).expect(200, accepted.body);
    expect((await admin.query('SELECT id FROM public.lessons WHERE request_id=$1 ORDER BY starts_at', [requestId])).rows.map(row => row.id)).toEqual(lessons.map(row => row.id));
  }, 35000);

  it('allows funded commercial invitations without direct message writes or independent price permissions', async () => {
    const offering = await offeringFor(5);
    const conversation = await api(learner, 'post', 'conversations', { operationId: randomUUID(), counterpartyUserId: tutor.userId }).expect(201);
    const conversationId = conversation.body.id as string;
    const invitation = { operationId: randomUUID(), offeringId: offering.id, scheduleSlotIds: [offering.slotId], format: 'online' };
    await api(tutor, 'post', `conversations/${conversationId}/invitations`, { ...invitation, feePerSessionMinor: '1' }).expect(400);
    const created = await api(tutor, 'post', `conversations/${conversationId}/invitations`, invitation).expect(201);
    expect(created.body.feePerSessionMinor).toBe('230000');
    expect((await admin.query('SELECT type,body FROM public.messages WHERE id=$1', [created.body.messageId])).rows).toEqual([{ type: 'custom_offer', body: null }]);
    expect((await admin.query('SELECT count(*)::int AS n FROM public.commercial_offers WHERE source_message_id=$1', [created.body.messageId])).rows).toEqual([{ n: 1 }]);
    const acceptPath = `commercial-offers/${created.body.offerId}/accept`;
    const consent = { operationId: randomUUID(), paymentConsent: true };
    await api(otherLearner, 'post', acceptPath, consent).expect(404);
    await api(learner, 'post', acceptPath, { ...consent, paymentConsent: false }).expect(400);
    const accepted = await api(learner, 'post', acceptPath, consent).expect(200);
    const requestId = accepted.body.requestId as string;
    const proposed = (await admin.query('SELECT starts_at,ends_at FROM public.offer_session_slots WHERE offer_id=$1 ORDER BY starts_at', [created.body.offerId])).rows;
    expect(proposed).toHaveLength(4);
    expect((await bookFour(requestId, '230000')).map(({ starts_at, ends_at }) => ({ starts_at, ends_at }))).toEqual(proposed);
    await expect(backend.query('DELETE FROM public.messages WHERE id=$1', [created.body.messageId])).rejects.toMatchObject({ code: '42501' });
    await expect(backend.query('UPDATE public.class_listing_prices SET fee_per_session_minor=1 WHERE tutor_offering_id=$1', [offering.id])).rejects.toMatchObject({ code: '42501' });
    expect((await api(tutor, 'get', 'tutors/me/profile').expect(200)).body.id).toBe(tutorId);
  }, 35000);

  it('allows existing Catalog/Wallet/Notification read APIs while financial state remains read-only', async () => {
    for (const path of ['catalog/disciplines', 'catalog/education-levels', 'catalog/skill-levels', 'wallet/me', 'wallet/me/transactions', 'notifications', 'requests']) {
      await api(learner, 'get', path).expect(200);
    }
    for (const table of ['ledger_transactions', 'ledger_entries', 'financial_accounts', 'platform_settings', 'escrows']) {
      await expect(backend.query(`DELETE FROM public.${table}`)).rejects.toMatchObject({ code: '42501' });
    }
  });

  it('denies admission, Auth secrets, role escalation, immutable identity changes and all tombstone/receipt deletion', async () => {
    const owner = (await admin.query('SELECT auth_user_id FROM public.users WHERE id=$1', [tutor.userId])).rows[0].auth_user_id;
    await expect(backend.query(`INSERT INTO public.app_session_bindings(session_id,auth_user_id,admission_generation,revoked_at)
      VALUES ($1,$2,0,now())`, [randomUUID(), owner])).rejects.toMatchObject({ code: '42501' });
    await expect(backend.query('SELECT public.auth02_session_admission($1::jsonb)', ['{}'])).rejects.toMatchObject({ code: '42501' });
    await expect(backend.query('SELECT encrypted_password FROM auth.users')).rejects.toMatchObject({ code: '42501' });
    await expect(backend.query('SELECT token FROM auth.refresh_tokens')).rejects.toMatchObject({ code: '42501' });
    // Provider secrets and app-managed V5 credentials are both private to their owners.
    expect((await admin.query("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='password_hash'")).rowCount).toBe(0);
    await expect(backend.query('SELECT password_record FROM tnm_private.auth_uid_passwords')).rejects.toMatchObject({ code: '42501' });
    await expect(backend.query('SELECT password_record FROM tnm_private.account_auth_state')).rejects.toMatchObject({ code: '42501' });
    await expect(backend.query('SELECT metadata FROM public.users')).rejects.toMatchObject({ code: '42501' });
    await expect(backend.query('SELECT document_number_ciphertext FROM public.user_identity_documents')).rejects.toMatchObject({ code: '42501' });
    for (const query of [
      "UPDATE public.users SET role='admin'", "UPDATE public.users SET identity_verification_status='verified'",
      "UPDATE public.tutor_profiles SET moderation_status='approved'", 'DELETE FROM auth.sessions', 'DELETE FROM auth.users',
      'UPDATE public.app_session_bindings SET admission_generation=0', 'UPDATE public.app_session_bindings SET auth_user_id=gen_random_uuid()',
      'DELETE FROM public.app_session_bindings', 'TRUNCATE public.app_session_bindings',
      'DELETE FROM public.app_session_revoke_all_operations', 'UPDATE public.app_session_revoke_all_operations SET resulting_generation=1',
      'SET ROLE service_role', 'SET ROLE supabase_auth_admin', 'CREATE TABLE public.backend_escape(id integer)',
      'ALTER TABLE public.app_session_bindings DISABLE TRIGGER ALL',
      'ALTER TABLE public.app_session_bindings DISABLE ROW LEVEL SECURITY',
    ]) await expect(backend.query(query)).rejects.toMatchObject({ code: '42501' });
    await expect(backend.query('UPDATE public.app_session_generation SET generation=generation-1')).rejects.toMatchObject({ code: '23514' });
    await expect(backend.query('UPDATE public.app_session_user_barriers SET min_generation=-1 WHERE auth_user_id=$1', [owner])).rejects.toMatchObject({ code: '23514' });
    expect((await admin.query(`SELECT has_schema_privilege('tnm_backend','public','CREATE') AS can_create`)).rows[0].can_create).toBe(false);
  });

  describe('IDV-01 through the real backend role and Auth pipeline', () => {
    const path = 'identity/verification';
    const origin = 'https://127.0.0.1:3000';
    const tables = ['identity_verification_sessions', 'identity_verification_start_operations', 'identity_verification_evidence_receipts'];

    beforeEach(async () => {
      // Fresh applications isolate throttling counters without disabling the real guards.
      await app.close();
      app = await createApplication(process.env.AUTH02_TEST_RUNTIME_DATABASE_URL!);
    });

    async function assertUnverified(who: Actor) {
      expect((await admin.query('SELECT identity_verification_status,identity_verified_at FROM public.users WHERE id=$1', [who.userId])).rows)
        .toEqual([{ identity_verification_status: 'unverified', identity_verified_at: null }]);
    }

    it('starts and resumes Learner/Tutor Bearer sessions without verification or exposing challenges', async () => {
      const operationId = randomUUID(); const sessionIds = new Set<string>();
      for (const role of ['learner', 'tutor'] as const) {
        const who = await actor(role);
        expect((await api(who, 'get', `${path}/status`).expect(200)).body).toEqual({ status: 'unverified', verifiedAt: null, verificationStatus: 'not_started', session: null });
        const first = await api(who, 'post', `${path}/start`, { operationId }).expect(201);
        sessionIds.add(first.body.verificationId);
        expect(first.headers['cache-control']).toBe('no-store');
        expect(first.body).toMatchObject({ provider: 'regula', status: 'in_progress', currentStep: 'front', resumed: false });
        expect(Object.keys(first.body).sort()).toEqual(['chipChecks', 'currentStep', 'docTransactionId', 'documentCompleted', 'expiresAt', 'faceCompleted', 'faceTransactionId', 'nfcCompleted', 'provider', 'resumed', 'status', 'verificationId']);
        const resumed = await api(who, 'post', `${path}/start`, { operationId: randomUUID() }).expect(201);
        expect(resumed.body).toEqual({ ...first.body, resumed: true });
        const status = await api(who, 'get', `${path}/status`).expect(200);
        expect(status.headers['cache-control']).toBe('no-store');
        expect(status.body.session.verificationId).toBe(first.body.verificationId);
        await assertUnverified(who);
      }
      expect(sessionIds.size).toBe(2);
      expect((await api(tutor, 'get', `${path}/status`).expect(200)).body).toMatchObject({ status: 'verified', session: null });
      expect((await api(tutor, 'post', `${path}/start`, { operationId: randomUUID() }).expect(409)).body.code).toBe('KYC_STATE_CONFLICT');
    });

    it('uses real Web login cookies and session-bound CSRF for Identity mutations', async () => {
      const who = await actor('learner');
      const csrf = await request(app.getHttpServer()).get('/api/auth/csrf').expect(200);
      const anonymousCookie = (csrf.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
      const login = await request(app.getHttpServer()).post('/api/auth/login').set('Origin', origin)
        .set('Cookie', anonymousCookie).set('X-CSRF-Token', csrf.body.csrfToken)
        .send({ email: who.email, password: who.password }).expect(200);
      expect(login.body.state).toBe('account_selection_required');
      expect(login.body.accounts).toEqual(expect.arrayContaining([expect.objectContaining({ id: who.userId, role: 'learner' })]));
      const flowCookies = login.headers['set-cookie'] as unknown as string[];
      const selected = await request(app.getHttpServer()).post('/api/auth/account/select').set('Origin', origin)
        .set('Cookie', [anonymousCookie, ...flowCookies.map(cookie => cookie.split(';')[0])].join('; '))
        .set('X-CSRF-Token', csrf.body.csrfToken)
        .send({ flowId: login.body.flowId, accountId: who.userId, operationId: randomUUID() }).expect(200);
      expect(selected.body.state).toBe('authenticated');
      const context = { 'X-Account-Id': selected.body.context.accountId, 'X-Account-Context': selected.body.context.context };
      const cookies = (selected.headers['set-cookie'] as unknown as string[]).filter(cookie => /^[^=]+=[^;]/.test(cookie));
      expect(cookies.length).toBeGreaterThanOrEqual(2);
      for (const cookie of cookies) { expect(cookie).toContain('HttpOnly'); expect(cookie).toContain('Secure'); }
      const cookieHeader = cookies.map(cookie => cookie.split(';')[0]).join('; ');
      const operationId = randomUUID();
      await request(app.getHttpServer()).post(`/api/${path}/start`).set('Origin', origin).set('Cookie', cookieHeader).set(context)
        .send({ operationId }).expect(403);
      await request(app.getHttpServer()).post(`/api/${path}/start`).set('Origin', origin).set('Cookie', cookieHeader).set(context)
        .set('X-CSRF-Token', csrf.body.csrfToken).send({ operationId }).expect(403);
      const started = await request(app.getHttpServer()).post(`/api/${path}/start`).set('Origin', origin).set('Cookie', cookieHeader).set(context)
        .set('X-CSRF-Token', selected.body.csrfToken).send({ operationId }).expect(201);
      const status = await request(app.getHttpServer()).get(`/api/${path}/status`).set('Cookie', cookieHeader).set(context).expect(200);
      expect(status.body.session.verificationId).toBe(started.body.verificationId);
      await request(app.getHttpServer()).post(`/api/${path}/start`).set('Origin', 'https://untrusted.invalid')
        .set('Cookie', cookieHeader).set(context).set('X-CSRF-Token', selected.body.csrfToken).send({ operationId }).expect(403);
      await api(who, 'post', `${path}/start`, { operationId }).set('Cookie', cookieHeader).set(context).expect(401);
      expect((await admin.query("SELECT operation_id FROM tnm_private.ekyc_operations WHERE actor_id=$1 AND kind='start'", [who.userId])).rows)
        .toEqual([{ operation_id: operationId }]);
      await assertUnverified(who);
    });

    it('enforces owner scoping, RBAC, account status and strict input without trusting client identity', async () => {
      const who = await actor('learner'); const other = await actor('learner'); const administrator = await actor('admin');
      const first = await api(who, 'post', `${path}/start`, { operationId: randomUUID() }).expect(201);
      expect((await api(other, 'get', `${path}/status`).expect(200)).body.session).toBeNull();
      await api(other, 'get', `${path}/status?userId=${who.userId}`).expect(400);
      await api(other, 'post', `${path}/start`, { operationId: randomUUID(), userId: who.userId }).expect(400);
      await api(other, 'post', `${path}/start`, { operationId: randomUUID(), verified: true }).expect(400);
      await api(administrator, 'get', `${path}/status`).expect(403);
      await api(administrator, 'post', `${path}/start`, { operationId: randomUUID() }).expect(403);
      await admin.query("UPDATE public.users SET status='suspended' WHERE id=$1", [other.userId]);
      await api(other, 'get', `${path}/status`).expect(401);
      await api(other, 'post', `${path}/start`, { operationId: randomUUID() }).expect(401);
      await request(app.getHttpServer()).get(`/api/${path}/status`).expect(401);
      expect((await api(who, 'get', `${path}/status`).expect(200)).body.session.verificationId).toBe(first.body.verificationId);
      await assertUnverified(who);
    });

    it('serializes concurrent retries of one start into one session and immutable operation', async () => {
      const who = await actor('learner'); const operationId = randomUUID();
      const responses = await Promise.all(Array.from({ length: 4 }, () => api(who, 'post', `${path}/start`, { operationId }).expect(201)));
      expect(new Set(responses.map(response => response.body.verificationId)).size).toBe(1);
      expect(responses.filter(response => !response.body.resumed)).toHaveLength(1);
      const alias = await api(who, 'post', `${path}/start`, { operationId: randomUUID() }).expect(201);
      expect(alias.body).toEqual({ ...responses[0].body, resumed: true });
      expect((await admin.query('SELECT id FROM public.identity_verification_sessions WHERE user_id=$1', [who.userId])).rowCount).toBe(1);
      expect((await admin.query("SELECT operation_id FROM tnm_private.ekyc_operations WHERE actor_id=$1 AND kind='start'", [who.userId])).rowCount).toBe(2);
      await assertUnverified(who);
    });

    it('serializes distinct concurrent operations into aliases of the same open session', async () => {
      const who = await actor('tutor'); const operations = Array.from({ length: 4 }, () => randomUUID());
      const responses = await Promise.all(operations.map(operationId => api(who, 'post', `${path}/start`, { operationId }).expect(201)));
      expect(new Set(responses.map(response => response.body.verificationId)).size).toBe(1);
      expect(responses.filter(response => !response.body.resumed)).toHaveLength(1);
      const replay = await api(who, 'post', `${path}/start`, { operationId: operations[0] }).expect(201);
      expect(replay.body).toEqual({ ...responses[0].body, resumed: true });
      expect((await admin.query("SELECT session_id FROM tnm_private.ekyc_operations WHERE actor_id=$1 AND kind='start'", [who.userId])).rows)
        .toEqual(Array.from({ length: 4 }, () => ({ session_id: replay.body.verificationId })));
    });

    it('expires by database time, preserves old aliases and rejects replay after a new session starts', async () => {
      const who = await actor('learner'); const operationId = randomUUID(); const alias = randomUUID();
      const first = await api(who, 'post', `${path}/start`, { operationId }).expect(201);
      await api(who, 'post', `${path}/start`, { operationId: alias }).expect(201);
      await admin.query(`UPDATE public.identity_verification_sessions SET created_at=clock_timestamp()-interval '25 hours',
        expires_at=clock_timestamp()-interval '1 hour' WHERE id=$1`, [first.body.verificationId]);
      expect((await api(who, 'get', `${path}/status`).expect(200)).body.session.status).toBe('expired');
      expect((await api(who, 'post', `${path}/start`, { operationId }).expect(409)).body.code).toBe('KYC_STATE_CONFLICT');
      const next = await api(who, 'post', `${path}/start`, { operationId: randomUUID() }).expect(201);
      expect(next.body.verificationId).not.toBe(first.body.verificationId);
      expect((await api(who, 'post', `${path}/start`, { operationId: alias }).expect(409)).body.code).toBe('KYC_STATE_CONFLICT');
      await expect(backend.query("UPDATE public.identity_verification_sessions SET status='in_progress' WHERE id=$1 RETURNING id",
        [first.body.verificationId])).rejects.toMatchObject({ code: '42501' });
      expect((await admin.query('SELECT status FROM public.identity_verification_sessions WHERE id=$1', [first.body.verificationId])).rows)
        .toEqual([{ status: 'expired' }]);
      expect((await admin.query("SELECT session_id FROM tnm_private.ekyc_operations WHERE actor_id=$1 AND kind='start'", [who.userId])).rowCount).toBe(3);
      await assertUnverified(who);
    });

    it('uses expiry after account lock waits and never extends the previous session', async () => {
      const who = await actor('learner');
      const first = await api(who, 'post', `${path}/start`, { operationId: randomUUID() }).expect(201);
      await admin.query("UPDATE public.identity_verification_sessions SET expires_at=clock_timestamp()+interval '1 second' WHERE id=$1", [first.body.verificationId]);
      const client = await admin.connect();
      let pending: Promise<request.Response>;
      try {
        await client.query('BEGIN');
        await client.query('SELECT id FROM public.users WHERE id=$1 FOR UPDATE', [who.userId]);
        pending = api(who, 'post', `${path}/start`, { operationId: randomUUID() }).expect(201).then(response => response);
        await client.query('SELECT pg_sleep(1.2)');
        await client.query('COMMIT');
      } finally { await client.query('ROLLBACK'); client.release(); }
      expect((await pending!).body.verificationId).not.toBe(first.body.verificationId);
      expect((await admin.query('SELECT status FROM public.identity_verification_sessions WHERE id=$1', [first.body.verificationId])).rows)
        .toEqual([{ status: 'expired' }]);
    });

    it('reads submitted sessions but blocks new starts and replay without granting verified', async () => {
      const who = await actor('learner'); const operationId = randomUUID();
      const first = await api(who, 'post', `${path}/start`, { operationId }).expect(201);
      await admin.query("UPDATE public.identity_verification_sessions SET status='submitted',current_step='finish' WHERE id=$1", [first.body.verificationId]);
      await admin.query("UPDATE tnm_private.ekyc_cases SET status='processing',processing_token=gen_random_uuid(),processing_until=clock_timestamp()+interval '1 minute' WHERE session_id=$1", [first.body.verificationId]);
      expect((await api(who, 'get', `${path}/status`).expect(200)).body.session.status).toBe('processing');
      expect((await api(who, 'post', `${path}/start`, { operationId: randomUUID() }).expect(201)).body)
        .toMatchObject({ verificationId: first.body.verificationId, status: 'processing', resumed: true });
      for (const candidate of [randomUUID(), operationId]) {
        expect((await api(who, 'post', `${path}/start`, { operationId: candidate, restart: true }).expect(409)).body.code).toBe('KYC_STATE_CONFLICT');
      }
      expect((await admin.query('SELECT id FROM public.identity_verification_sessions WHERE user_id=$1', [who.userId])).rowCount).toBe(1);
      await assertUnverified(who);
    });

    it('denies backend verification, evidence access, replay deletion, admission edits and premature expiry through ACL/RLS', async () => {
      const who = await actor('learner'); const operationId = randomUUID();
      const first = await api(who, 'post', `${path}/start`, { operationId }).expect(201);
      const id = first.body.verificationId;
      await admin.query(`INSERT INTO public.identity_verification_evidence_receipts
        (provider,provider_event_id,session_id,user_id,evidence_sha256) VALUES ('regula',$1,$2,$3,$4)`, [randomUUID(), id, who.userId, 'b'.repeat(64)]);
      expect((await admin.query(`SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relname=ANY($1)`, [tables])).rows)
        .toEqual(expect.arrayContaining(tables.map(relname => ({ relname, relrowsecurity: true, relforcerowsecurity: true }))));
      for (const query of [
        "UPDATE public.users SET identity_verification_status='verified'", 'UPDATE public.users SET identity_verified_at=now()',
        'UPDATE public.identity_verification_sessions SET challenge_nonce=gen_random_uuid()',
        'UPDATE public.identity_verification_sessions SET user_id=gen_random_uuid()',
        'UPDATE public.identity_verification_sessions SET expires_at=now()',
        "UPDATE public.identity_verification_sessions SET current_step='finish'",
        'DELETE FROM public.identity_verification_sessions', 'TRUNCATE public.identity_verification_sessions',
        'UPDATE public.identity_verification_start_operations SET operation_id=gen_random_uuid()',
        'DELETE FROM public.identity_verification_start_operations', 'TRUNCATE public.identity_verification_start_operations',
        'SELECT challenge_nonce FROM public.identity_verification_sessions',
        'SELECT * FROM public.identity_verification_evidence_receipts',
        "INSERT INTO public.identity_verification_evidence_receipts(provider,provider_event_id,session_id,user_id,evidence_sha256) VALUES ('regula','forbidden',gen_random_uuid(),gen_random_uuid(),repeat('a',64))",
        "UPDATE public.identity_verification_evidence_receipts SET evidence_sha256=repeat('a',64)",
        'DELETE FROM public.identity_verification_evidence_receipts', 'TRUNCATE public.identity_verification_evidence_receipts',
      ]) await expect(backend.query(query)).rejects.toMatchObject({ code: '42501' });
      await expect(backend.query("UPDATE public.identity_verification_sessions SET status='expired' WHERE id=$1 RETURNING id", [id])).rejects.toMatchObject({ code: '42501' });
      await expect(backend.query(`INSERT INTO public.identity_verification_sessions(id,user_id,provider,status,current_step,expires_at)
        VALUES ($1,$2,'regula','submitted','finish',clock_timestamp()+interval '1 hour')`, [randomUUID(), who.userId]))
        .rejects.toMatchObject({ code: '42501' });
      const other = await actor('learner');
      await expect(backend.query('INSERT INTO public.identity_verification_start_operations(user_id,operation_id,session_id) VALUES ($1,$2,$3)',
        [other.userId, randomUUID(), id])).rejects.toMatchObject({ code: '42501' });
      for (const role of ['anon', 'authenticated', 'service_role']) {
        for (const table of tables) {
          const client = await admin.connect();
          try {
            await client.query('BEGIN'); await client.query(`SET LOCAL ROLE ${role}`);
            await expect(client.query(`SELECT * FROM public.${table}`)).rejects.toMatchObject({ code: '42501' });
          } finally { await client.query('ROLLBACK'); client.release(); }
          const allowed = (await admin.query(`SELECT has_table_privilege($1,$2,'INSERT,UPDATE,DELETE,TRUNCATE') AS allowed`, [role, `public.${table}`])).rows[0].allowed;
          expect(allowed).toBe(false);
        }
      }
      expect((await admin.query('SELECT evidence_sha256 FROM public.identity_verification_evidence_receipts WHERE session_id=$1', [id])).rows)
        .toEqual([{ evidence_sha256: 'b'.repeat(64) }]);
      await assertUnverified(who);
    });
  });
});
