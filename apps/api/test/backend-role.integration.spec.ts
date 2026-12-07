import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AuthModule } from '../src/auth/auth.module.js';
import { getAuthCookieName } from '../src/auth/session-cookie.config.js';
import { ProvisioningModule } from '../src/auth/provisioning/provisioning.module.js';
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

const enabled = process.env.AUTH02_LOCAL_INTEGRATION === '1';
type Actor = { userId: string; authUserId: string; token: string; email: string; password: string };

describe.runIf(enabled)('AUTH-02 tnm_backend on complete migrated disposable PostgreSQL', () => {
  let app: INestApplication;
  let admin: Pool;
  let backend: Pool;
  let learner: Actor;
  let otherLearner: Actor;
  let tutor: Actor;
  let tutorId: string;
  let disciplineId: string;
  let subjectId: string;
  let start: string;
  let end: string;
  const base = process.env.AUTH02_TEST_SUPABASE_URL!;

  async function actor(role: 'learner' | 'tutor' | 'admin', createProfile = true): Promise<Actor> {
    const email = `backend-role-${randomUUID()}@example.test`;
    const password = randomBytes(20).toString('hex');
    const created = await fetch(`${base}/auth/v1/admin/users`, {
      method: 'POST', headers: { Authorization: `Bearer ${process.env.AUTH02_TEST_ADMIN_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, email_confirm: true }),
    });
    expect(created.status).toBe(200);
    const owner = await created.json();
    const row = createProfile ? await admin.query(`INSERT INTO public.users(auth_user_id,role,full_name,display_name,email)
      VALUES ($1,$2,'Backend role test','Backend role test',$3) RETURNING id`, [owner.id, role, email]) : null;
    const login = await fetch(`${base}/auth/v1/token?grant_type=password`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
    });
    expect(login.status).toBe(200);
    return { userId: row?.rows[0].id ?? '', authUserId: owner.id, token: (await login.json()).access_token, email, password };
  }

  function api(who: Actor, method: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string, body?: Record<string, unknown>) {
    const req = request(app.getHttpServer())[method](`/api/${path}`).set('Authorization', `Bearer ${who.token}`);
    return body === undefined ? req : req.send(method === 'post' && (['classes', 'tutors/me/offerings', 'requests', 'commercial-offers'].includes(path) || /^classes\/[^/]+\/applications$/.test(path))
      ? { operationId: randomUUID(), ...body } : body);
  }

  async function createApplication(databaseUrl: string) {
    const config = new ConfigService({ DATABASE_URL: databaseUrl, NODE_ENV: 'production', SUPABASE_URL: base, CHAT_V2_ENABLED: 'true',
      SUPABASE_PUBLISHABLE_KEY: 'local-test-public-key', AUTH_SESSION_REGISTRY_MODE: 'enforced',
      AUTH_SESSION_ADMISSION_READY: 'true', APP_ORIGIN: 'https://127.0.0.1:3000', FRONTEND_URL: 'https://127.0.0.1:3000',
      CSRF_HMAC_KEY: randomBytes(32).toString('base64url') });
    const module = await Test.createTestingModule({ imports: [
      ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), PrismaModule, AuthModule,
      ProvisioningModule,
      LearnersModule, TutorsModule, ClassesModule, RequestsModule, LessonsModule, WalletModule, NotificationsModule, CatalogModule,
      IdentityModule,
    ] }).overrideProvider(ConfigService).useValue(config).compile();
    const nest = module.createNestApplication();
    nest.use(cookieParser());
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
    learner = await actor('learner'); otherLearner = await actor('learner'); tutor = await actor('tutor');
    // Synthetic KYC evidence belongs exclusively to this labelled test DB; use real constraints/triggers.
    for (const verifiedActor of [learner, otherLearner, tutor]) await admin.query(`INSERT INTO public.user_identity_documents
      (user_id,document_type,storage_key,document_number_ciphertext,document_number_hash,encryption_key_version,
       extracted_legal_name,extracted_date_of_birth,mime_type,size_bytes,sha256,verification_status,verification_method,verified_at)
      VALUES ($1,'identity_card','test-only/evidence',$2,$3,1,'Backend role test','1995-01-01','image/png',1,$4,'verified','provider',now())`,
    [verifiedActor.userId, Buffer.from('synthetic-test-ciphertext'), randomBytes(32), '0'.repeat(64)]);
    tutorId = (await admin.query(`INSERT INTO public.tutor_profiles(user_id,public_slug,moderation_status,session_minutes)
      VALUES ($1,$2,'approved',45) RETURNING id`, [tutor.userId, `backend-${randomUUID()}`])).rows[0].id;
    disciplineId = (await admin.query('SELECT id FROM public.disciplines WHERE is_active ORDER BY id LIMIT 1')).rows[0].id;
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
      name, sha256: createHash('sha256').update(readFileSync(new URL(name, dir), 'utf8')).digest('hex'),
    }));
    expect((await admin.query('SELECT name,sha256 FROM public.auth02_test_migrations ORDER BY name')).rows).toEqual(expected);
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
    const fresh = await actor('learner', false);
    await api(fresh, 'get', 'auth/me').expect(401);
    const results = await Promise.all([
      api(fresh, 'post', 'auth/register/learner', { displayName: 'Synthetic learner' }),
      api(fresh, 'post', 'auth/register/learner', { displayName: 'Synthetic learner' }),
    ]);
    for (const result of results) expect(result.status).toBe(200);
    expect(results[0].body).toEqual(results[1].body);
    fresh.userId = results[0].body.user.id;
    const users = await admin.query('SELECT id,role,status,identity_verification_status,email,email_verified_at FROM public.users WHERE auth_user_id=$1', [fresh.authUserId]);
    expect(users.rows).toHaveLength(1);
    expect(users.rows[0]).toMatchObject({ id: fresh.userId, role: 'learner', status: 'active', identity_verification_status: 'unverified', email: fresh.email });
    expect(users.rows[0].email_verified_at).not.toBeNull();
    expect((await admin.query('SELECT user_id FROM public.learner_profiles WHERE user_id=$1', [fresh.userId])).rows).toHaveLength(1);
    await api(fresh, 'post', 'auth/register/learner', { displayName: 'Retry replacement' }).expect(200);
    expect((await admin.query('SELECT display_name FROM public.users WHERE id=$1', [fresh.userId])).rows[0].display_name).toBe('Synthetic learner');
    await admin.query('DELETE FROM public.learner_profiles WHERE user_id=$1', [fresh.userId]);
    await api(fresh, 'post', 'auth/register/learner', { displayName: 'Resume' }).expect(200);
    expect((await admin.query('SELECT user_id FROM public.learner_profiles WHERE user_id=$1', [fresh.userId])).rows).toHaveLength(1);
    await api(fresh, 'post', 'auth/register/tutor', { displayName: 'Role swap' }).expect(409);
    await api(fresh, 'patch', 'learners/me/profile', { accountType: 'parent' }).expect(200);
    expect((await admin.query('SELECT role FROM public.users WHERE id=$1', [fresh.userId])).rows[0].role).toBe('learner');
    expect((await admin.query('SELECT account_type FROM public.learner_profiles WHERE user_id=$1', [fresh.userId])).rows[0].account_type).toBe('parent');
    await api(fresh, 'get', 'tutors').expect(200);
    const denied = await api(fresh, 'get', `tutors/${tutorId}`).expect(403);
    expect(denied.body.code).toBe('IDENTITY_VERIFICATION_REQUIRED');
    await api(fresh, 'post', 'classes', {
      disciplineId, title: 'Forbidden class', learningGoal: 'Synthetic goal', feePerSessionMinor: '100000',
      sessionMinutes: 45, format: 'online', slots: [{ startsAt: start, endsAt: end }],
    }).expect(403);
  });

  it('issues preprofile cookie CSRF and requires its session binding and trusted origin for provisioning', async () => {
    const fresh = await actor('learner', false);
    const origin = 'https://127.0.0.1:3000';
    const accessCookie = `${getAuthCookieName('access', 'production')}=${fresh.token}`;
    await request(app.getHttpServer()).get('/api/auth/register/csrf').expect(401);
    const csrf = await request(app.getHttpServer()).get('/api/auth/register/csrf').set('Cookie', accessCookie).expect(200);
    expect(csrf.headers['cache-control']).toBe('no-store');
    const nonceCookie = (csrf.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
    const cookies = `${accessCookie}; ${nonceCookie}`;
    await request(app.getHttpServer()).post('/api/auth/register/learner').set('Origin', origin).set('Cookie', cookies)
      .send({ displayName: 'Cookie learner' }).expect(403);
    await request(app.getHttpServer()).post('/api/auth/register/learner').set('Origin', 'https://untrusted.invalid')
      .set('Cookie', cookies).set('X-CSRF-Token', csrf.body.csrfToken).send({ displayName: 'Cookie learner' }).expect(403);
    expect((await admin.query('SELECT id FROM public.users WHERE auth_user_id=$1', [fresh.authUserId])).rows).toHaveLength(0);
    const registered = await request(app.getHttpServer()).post('/api/auth/register/learner').set('Origin', origin)
      .set('Cookie', cookies).set('X-CSRF-Token', csrf.body.csrfToken).send({ displayName: 'Cookie learner' }).expect(200);
    expect(registered.body.user.role).toBe('learner');
    const me = await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', accessCookie).expect(200);
    expect(me.body.user).toEqual(registered.body.user);
  });

  it('provisions an unverified Tutor with pending moderation and permits setup while blocking teaching mutations', async () => {
    const fresh = await actor('tutor', false);
    const response = await api(fresh, 'post', 'auth/register/tutor', { displayName: 'Synthetic tutor' }).expect(200);
    fresh.userId = response.body.user.id;
    expect((await admin.query('SELECT moderation_status FROM public.tutor_profiles WHERE user_id=$1', [fresh.userId])).rows)
      .toEqual([{ moderation_status: 'pending' }]);
    await api(fresh, 'get', 'tutors/me/profile').expect(200);
    await api(fresh, 'patch', 'tutors/me/profile', { bio: 'Synthetic tutor introduction' }).expect(200);
    await api(fresh, 'post', 'tutors/me/subjects', { subjectId }).expect(201);
    const availability = await api(fresh, 'get', `tutors/me/availability?from=${start}&to=${end}`).expect(200);
    await api(fresh, 'put', 'tutors/me/availability', { expectedRevision: availability.body.availability_revision,
      from: start, to: end, slots: [{ startsAt: start, endsAt: end }] }).expect(200);
    await api(fresh, 'get', 'classes').expect(200);
    const denied = await api(fresh, 'post', 'classes', { disciplineId, title: 'Forbidden offering', feePerSessionMinor: '100000', sessionMinutes: 45, formats: ['online'] }).expect(403);
    expect(denied.body.code).toBe('IDENTITY_VERIFICATION_REQUIRED');
    await api(fresh, 'post', 'auth/register/tutor', { displayName: 'Injected', role: 'admin' }).expect(400);
    expect((await admin.query('SELECT role,identity_verification_status FROM public.users WHERE id=$1', [fresh.userId])).rows)
      .toEqual([{ role: 'tutor', identity_verification_status: 'unverified' }]);
  });

  it('uses immutable creator tuition and one receipt for concurrent class creation and rejects changed replay payload', async () => {
    const operationId = randomUUID();
    const body = { operationId, disciplineId, title: 'Idempotent tutor class', feePerSessionMinor: '240000', sessionMinutes: 45, formats: ['online'] };
    const results = await Promise.all([api(tutor, 'post', 'classes', body), api(tutor, 'post', 'classes', body)]);
    for (const result of results) expect(result.status).toBe(201);
    expect(results[0].body).toEqual(results[1].body);
    const id = results[0].body.id;
    expect((await admin.query('SELECT fee_per_session_minor::text AS price FROM public.class_listing_prices WHERE tutor_offering_id=$1', [id])).rows)
      .toEqual([{ price: '240000' }]);
    expect((await admin.query('SELECT response FROM public.core_api_mutation_receipts WHERE actor_user_id=$1 AND operation_id=$2', [tutor.userId, operationId])).rows)
      .toEqual([{ response: results[0].body }]);
    await api(tutor, 'post', 'classes', { ...body, feePerSessionMinor: '250000' }).expect(409);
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
    await request(app.getHttpServer()).post('/api/classes').set('Authorization', `Bearer ${tutor.token}`)
      .send({ disciplineId, title: 'Missing creation key', feePerSessionMinor: '200000', sessionMinutes: 45, formats: ['online'] }).expect(400);
    const fresh = await actor('learner', false);
    await expect(backend.query(`INSERT INTO public.users(auth_user_id,role,full_name,display_name)
      VALUES ($1,'admin','Synthetic','Synthetic')`, [fresh.authUserId])).rejects.toMatchObject({ code: '42501' });
    await expect(backend.query(`INSERT INTO public.users(auth_user_id,role,full_name,display_name,identity_verification_status)
      VALUES ($1,'learner','Synthetic','Synthetic','verified')`, [fresh.authUserId])).rejects.toMatchObject({ code: '42501' });
    await expect(backend.query('SELECT email FROM auth.users WHERE id=$1', [fresh.authUserId])).rejects.toMatchObject({ code: '42501' });
    expect((await admin.query('SELECT id FROM public.users WHERE auth_user_id=$1', [fresh.authUserId])).rows).toHaveLength(0);
  });

  it('rolls back the application user if role-profile creation fails under real PostgreSQL', async () => {
    const fresh = await actor('learner', false);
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
      await api(fresh, 'post', 'auth/register/learner', { displayName: 'Rollback learner' }).expect(503);
      expect((await admin.query('SELECT id FROM public.users WHERE auth_user_id=$1', [fresh.authUserId])).rows).toHaveLength(0);
    } finally {
      await admin.query('DROP TRIGGER core_test_profile_failure ON public.learner_profiles; DROP FUNCTION public.core_test_profile_failure()');
    }
    await api(fresh, 'post', 'auth/register/learner', { displayName: 'Resumed rollback learner' }).expect(200);
  });

  it('allows Learner read/edit APIs and preserves role checks and private ownership', async () => {
    await api(learner, 'get', 'auth/me').expect(200);
    await api(learner, 'get', 'users/me/profile').expect(200);
    await api(learner, 'get', 'learners/me/profile').expect(200);
    const edited = await api(learner, 'patch', 'learners/me/profile', { displayName: 'Edited test learner', addressLine: 'Test-only learner address' }).expect(200);
    expect(edited.body.display_name).toBe('Edited test learner');
    expect(edited.body.user_addresses).toHaveLength(1);
    expect((await api(otherLearner, 'get', 'learners/me/profile').expect(200)).body.user_addresses).toHaveLength(0);
    await api(tutor, 'patch', 'learners/me/profile', { displayName: 'Wrong role' }).expect(403);
    await request(app.getHttpServer()).get('/api/learners/me/profile').expect(401);
  });

  it('allows Tutor profile, identity-correction and subject APIs without granting KYC/approval writes', async () => {
    await api(tutor, 'get', 'tutors/me/profile').expect(200);
    await api(tutor, 'patch', 'tutors/me/profile', { addressLine: 'Test-only tutor address' }).expect(200);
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

  it('allows availability, Tutor class creation, request acceptance and snapshot reads with all real trigger dependencies', async () => {
    const range = { from: start, to: new Date(new Date(start).getTime() + 86400000).toISOString() };
    const current = await api(tutor, 'get', `tutors/me/availability?from=${range.from}&to=${range.to}`).expect(200);
    const saved = await api(tutor, 'put', 'tutors/me/availability', {
      expectedRevision: current.body.availability_revision, ...range, slots: [{ startsAt: start, endsAt: end }],
    }).expect(200);
    const publicSlots = await api(learner, 'get', `tutors/${tutorId}/availability?from=${range.from}&to=${range.to}`).expect(200);
    expect(publicSlots.body.slots.map((slot: { id: string }) => slot.id)).toContain(saved.body.slots[0].id);
    const offering = await api(tutor, 'post', 'tutors/me/offerings', {
      disciplineId, title: 'Test fixed Tutor class', sessionMinutes: 45, feePerSessionMinor: '220000', formats: ['online'],
    }).expect(201);
    const proposal = await api(learner, 'post', 'requests', {
      offeringId: offering.body.id, availabilitySlotIds: [saved.body.slots[0].id], format: 'online', goal: 'Test fixed request',
    }).expect(201);
    await api(tutor, 'post', `requests/${proposal.body.id}/accept`, {}).expect(200);
    const accepted = await api(learner, 'get', `requests/${proposal.body.id}`).expect(200);
    expect(accepted.body.status).toBe('accepted');
    expect(accepted.body.fee_per_session_minor).toBe('220000');
    const lessons = await api(tutor, 'get', 'lessons').expect(200);
    expect(lessons.body.data).toHaveLength(1);
    expect(lessons.body.data[0].fee_per_session_minor).toBe('220000');
    await api(learner, 'get', `lessons/${lessons.body.data[0].id}`).expect(200);
    await api(otherLearner, 'get', `requests/${proposal.body.id}`).expect(404);
    await api(otherLearner, 'get', `lessons/${lessons.body.data[0].id}`).expect(404);
    expect((await admin.query('SELECT status FROM public.tutor_availability_slots WHERE id=$1', [saved.body.slots[0].id])).rows[0].status).toBe('invalidated');
    const remainingSlots = await api(learner, 'get', `tutors/${tutorId}/availability?from=${range.from}&to=${range.to}`).expect(200);
    expect(remainingSlots.body.slots.map((slot: { id: string }) => slot.id)).not.toContain(saved.body.slots[0].id);
  });

  it('allows Learner class creation/cancellation without granting physical deletion or price modification', async () => {
    const next = new Date(new Date(start).getTime() + 2 * 86400000);
    const listing = await api(learner, 'post', 'classes', {
      disciplineId, title: 'Test learner class', learningGoal: 'Test class creation', feePerSessionMinor: '200000',
      sessionMinutes: 45, format: 'online', slots: [{ startsAt: next.toISOString(), endsAt: new Date(next.getTime() + 45 * 60000).toISOString() }],
    }).expect(201);
    expect(listing.body.feePerSessionMinor).toBe('200000');
    const ownDetail = await api(learner, 'get', `classes/${listing.body.id}`).expect(200);
    expect(ownDetail.body.feePerSessionMinor).toBe('200000');
    for (const key of ['learner_id', 'user_addresses', 'email', 'phone_e164']) expect(ownDetail.body).not.toHaveProperty(key);
    await api(otherLearner, 'get', `classes/${listing.body.id}`).expect(404);
    await api(tutor, 'get', `classes/${listing.body.id}`).expect(404);
    await api(otherLearner, 'delete', `classes/${listing.body.id}`).expect(404);
    await api(learner, 'delete', `classes/${listing.body.id}`).expect(200);
    await api(learner, 'delete', `classes/${listing.body.id}`).expect(200);
    await expect(backend.query('DELETE FROM public.class_posts WHERE id=$1', [listing.body.id])).rejects.toMatchObject({ code: '42501' });
    await expect(backend.query('UPDATE public.class_listing_prices SET fee_per_session_minor=1 WHERE class_post_id=$1', [listing.body.id])).rejects.toMatchObject({ code: '42501' });
  });

  async function availabilityOn(day: number) {
    const when = new Date(new Date(start).getTime() + day * 86400000);
    const startsAt = when.toISOString(); const endsAt = new Date(when.getTime() + 45 * 60000).toISOString();
    const range = { from: startsAt, to: new Date(when.getTime() + 86400000).toISOString() };
    const current = await api(tutor, 'get', `tutors/me/availability?from=${range.from}&to=${range.to}`).expect(200);
    const saved = await api(tutor, 'put', 'tutors/me/availability', {
      ...range, expectedRevision: current.body.availability_revision, slots: [{ startsAt, endsAt }],
    }).expect(200);
    return { startsAt, endsAt, slotId: saved.body.slots.find((slot: { status: string }) => slot.status === 'available').id };
  }

  it('allows class application selection and preserves fixed-price Lesson snapshots through invoker scheduling triggers', async () => {
    const slot = await availabilityOn(3);
    const listing = await api(learner, 'post', 'classes', {
      disciplineId, title: 'Test class application', learningGoal: 'Test selection', feePerSessionMinor: '210000',
      sessionMinutes: 45, format: 'online', slots: [{ startsAt: slot.startsAt, endsAt: slot.endsAt }],
    }).expect(201);
    // Moderation is fixture preparation by the test operator, never a backend grant/API.
    await admin.query("UPDATE public.class_posts SET moderation_status='approved' WHERE id=$1", [listing.body.id]);
    const publicDetail = await api(tutor, 'get', `classes/${listing.body.id}`).expect(200);
    expect(publicDetail.body.feePerSessionMinor).toBe('210000');
    const publicClasses = await api(tutor, 'get', 'classes').expect(200);
    expect(publicClasses.body.data.map((item: { id: string }) => item.id)).toContain(listing.body.id);
    const application = await api(tutor, 'post', `classes/${listing.body.id}/applications`, {}).expect(201);
    expect(application.body.feePerSessionMinor).toBe('210000');
    await api(otherLearner, 'post', `classes/${listing.body.id}/applications/${application.body.id}/accept`, {}).expect(404);
    const accepted = await api(learner, 'post', `classes/${listing.body.id}/applications/${application.body.id}/accept`, {}).expect(200);
    expect(accepted.body.status).toBe('accepted');
    expect(accepted.body.feePerSessionMinor).toBe('210000');
    const lesson = (await admin.query('SELECT fee_per_session_minor FROM public.lessons WHERE request_id=$1', [accepted.body.id])).rows;
    expect(lesson).toEqual([{ fee_per_session_minor: '210000' }]);
    const retried = await api(learner, 'post', `classes/${listing.body.id}/applications/${application.body.id}/accept`, {}).expect(200);
    expect(retried.body).toEqual(accepted.body);
  });

  it('allows existing commercial offer creation/acceptance without message writes or independent price permissions', async () => {
    const slot = await availabilityOn(5);
    const offering = await api(tutor, 'post', 'tutors/me/offerings', {
      disciplineId, title: 'Test offer class', sessionMinutes: 45, feePerSessionMinor: '230000', formats: ['online'],
    }).expect(201);
    const conversation = (await admin.query('INSERT INTO public.conversations DEFAULT VALUES RETURNING id')).rows[0].id;
    await admin.query('INSERT INTO public.conversation_participants(conversation_id,user_id) VALUES ($1,$2),($1,$3)', [conversation, learner.userId, tutor.userId]);
    const message = (await admin.query(`INSERT INTO public.messages(conversation_id,sender_id,type,body)
      VALUES ($1,$2,'custom_offer','Synthetic test invitation') RETURNING id`, [conversation, tutor.userId])).rows[0].id;
    const offer = await api(tutor, 'post', 'commercial-offers', {
      sourceMessageId: message, offeringId: offering.body.id, availabilitySlotIds: [slot.slotId], format: 'online',
    }).expect(201);
    expect(offer.body.feePerSessionMinor).toBe('230000');
    await api(otherLearner, 'post', `commercial-offers/${offer.body.id}/accept`, {}).expect(404);
    const accepted = await api(learner, 'post', `commercial-offers/${offer.body.id}/accept`, {}).expect(200);
    expect(accepted.body.status).toBe('accepted');
    expect(accepted.body.feePerSessionMinor).toBe('230000');
    expect((await admin.query('SELECT fee_per_session_minor FROM public.lessons WHERE request_id=$1', [accepted.body.id])).rows)
      .toEqual([{ fee_per_session_minor: '230000' }]);
    await expect(backend.query('DELETE FROM public.messages WHERE id=$1', [message])).rejects.toMatchObject({ code: '42501' });
    expect((await api(tutor, 'get', 'tutors/me/profile').expect(200)).body.id).toBe(tutorId);
  });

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
    // The full V1 migration removes public password_hash; credentials exist only in Auth.
    expect((await admin.query("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='password_hash'")).rowCount).toBe(0);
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
        expect((await api(who, 'get', `${path}/status`).expect(200)).body).toEqual({ status: 'unverified', verifiedAt: null, session: null });
        const first = await api(who, 'post', `${path}/start`, { operationId }).expect(201);
        sessionIds.add(first.body.verificationId);
        expect(first.headers['cache-control']).toBe('no-store');
        expect(first.body).toMatchObject({ provider: 'regula', status: 'in_progress', currentStep: 'front', resumed: false });
        expect(Object.keys(first.body).sort()).toEqual(['currentStep', 'expiresAt', 'provider', 'resumed', 'status', 'verificationId']);
        const resumed = await api(who, 'post', `${path}/start`, { operationId: randomUUID() }).expect(201);
        expect(resumed.body).toEqual({ ...first.body, resumed: true });
        const status = await api(who, 'get', `${path}/status`).expect(200);
        expect(status.headers['cache-control']).toBe('no-store');
        expect(status.body.session.verificationId).toBe(first.body.verificationId);
        await assertUnverified(who);
      }
      expect(sessionIds.size).toBe(2);
      expect((await api(tutor, 'post', `${path}/start`, { operationId: randomUUID() }).expect(201)).body)
        .toMatchObject({ status: 'verified', verificationId: null, currentStep: null, resumed: false });
    });

    it('uses real Web login cookies and session-bound CSRF for Identity mutations', async () => {
      const who = await actor('learner');
      const csrf = await request(app.getHttpServer()).get('/api/auth/csrf').expect(200);
      const anonymousCookie = (csrf.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
      const login = await request(app.getHttpServer()).post('/api/auth/login').set('Origin', origin)
        .set('Cookie', anonymousCookie).set('X-CSRF-Token', csrf.body.csrfToken)
        .send({ email: who.email, password: who.password }).expect(200);
      const cookies = login.headers['set-cookie'] as unknown as string[];
      for (const cookie of cookies) { expect(cookie).toContain('HttpOnly'); expect(cookie).toContain('Secure'); }
      const cookieHeader = cookies.map(cookie => cookie.split(';')[0]).join('; ');
      const operationId = randomUUID();
      await request(app.getHttpServer()).post(`/api/${path}/start`).set('Origin', origin).set('Cookie', cookieHeader)
        .send({ operationId }).expect(403);
      await request(app.getHttpServer()).post(`/api/${path}/start`).set('Origin', origin).set('Cookie', cookieHeader)
        .set('X-CSRF-Token', csrf.body.csrfToken).send({ operationId }).expect(403);
      const started = await request(app.getHttpServer()).post(`/api/${path}/start`).set('Origin', origin).set('Cookie', cookieHeader)
        .set('X-CSRF-Token', login.body.csrfToken).send({ operationId }).expect(201);
      const status = await request(app.getHttpServer()).get(`/api/${path}/status`).set('Cookie', cookieHeader).expect(200);
      expect(status.body.session.verificationId).toBe(started.body.verificationId);
      await request(app.getHttpServer()).post(`/api/${path}/start`).set('Origin', 'https://untrusted.invalid')
        .set('Cookie', cookieHeader).set('X-CSRF-Token', login.body.csrfToken).send({ operationId }).expect(403);
      await api(who, 'post', `${path}/start`, { operationId }).set('Cookie', cookieHeader).expect(401);
      expect((await admin.query('SELECT operation_id FROM public.identity_verification_start_operations WHERE user_id=$1', [who.userId])).rows)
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
      await api(other, 'get', `${path}/status`).expect(403);
      await api(other, 'post', `${path}/start`, { operationId: randomUUID() }).expect(403);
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
      expect((await admin.query('SELECT operation_id FROM public.identity_verification_start_operations WHERE user_id=$1', [who.userId])).rowCount).toBe(2);
      await assertUnverified(who);
    });

    it('serializes distinct concurrent operations into aliases of the same open session', async () => {
      const who = await actor('tutor'); const operations = Array.from({ length: 4 }, () => randomUUID());
      const responses = await Promise.all(operations.map(operationId => api(who, 'post', `${path}/start`, { operationId }).expect(201)));
      expect(new Set(responses.map(response => response.body.verificationId)).size).toBe(1);
      expect(responses.filter(response => !response.body.resumed)).toHaveLength(1);
      const replay = await api(who, 'post', `${path}/start`, { operationId: operations[0] }).expect(201);
      expect(replay.body).toEqual({ ...responses[0].body, resumed: true });
      expect((await admin.query('SELECT session_id FROM public.identity_verification_start_operations WHERE user_id=$1', [who.userId])).rows)
        .toEqual(Array.from({ length: 4 }, () => ({ session_id: replay.body.verificationId })));
    });

    it('expires by database time, preserves old aliases and rejects replay after a new session starts', async () => {
      const who = await actor('learner'); const operationId = randomUUID(); const alias = randomUUID();
      const first = await api(who, 'post', `${path}/start`, { operationId }).expect(201);
      await api(who, 'post', `${path}/start`, { operationId: alias }).expect(201);
      await admin.query(`UPDATE public.identity_verification_sessions SET created_at=clock_timestamp()-interval '25 hours',
        expires_at=clock_timestamp()-interval '1 hour' WHERE id=$1`, [first.body.verificationId]);
      expect((await api(who, 'get', `${path}/status`).expect(200)).body.session.status).toBe('expired');
      expect((await api(who, 'post', `${path}/start`, { operationId }).expect(409)).body.code).toBe('KYC_OPERATION_CLOSED');
      const next = await api(who, 'post', `${path}/start`, { operationId: randomUUID() }).expect(201);
      expect(next.body.verificationId).not.toBe(first.body.verificationId);
      expect((await api(who, 'post', `${path}/start`, { operationId: alias }).expect(409)).body.code).toBe('KYC_OPERATION_CLOSED');
      expect((await backend.query("UPDATE public.identity_verification_sessions SET status='in_progress' WHERE id=$1 RETURNING id",
        [first.body.verificationId])).rowCount).toBe(0);
      expect((await admin.query('SELECT status FROM public.identity_verification_sessions WHERE id=$1', [first.body.verificationId])).rows)
        .toEqual([{ status: 'expired' }]);
      expect((await admin.query('SELECT session_id FROM public.identity_verification_start_operations WHERE user_id=$1', [who.userId])).rowCount).toBe(3);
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
      expect((await api(who, 'get', `${path}/status`).expect(200)).body.session.status).toBe('submitted');
      expect((await api(who, 'post', `${path}/start`, { operationId: randomUUID() }).expect(409)).body.code).toBe('KYC_REVIEW_PENDING');
      expect((await api(who, 'post', `${path}/start`, { operationId }).expect(409)).body.code).toBe('KYC_OPERATION_CLOSED');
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
      expect((await backend.query("UPDATE public.identity_verification_sessions SET status='expired' WHERE id=$1 RETURNING id", [id])).rowCount).toBe(0);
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
