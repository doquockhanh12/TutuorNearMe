import 'reflect-metadata';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { PDFDocument } from 'pdf-lib';
import type { Client } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppSessionTokenCodec, type AppSessionClaims } from '../../src/auth/app-session-token.js';
import { AuthModule } from '../../src/auth/auth.module.js';
import { AuthScopeMiddleware } from '../../src/auth/auth-scope.js';
import { getAuthCookieName } from '../../src/auth/session-cookie.config.js';
import { ApiErrorFilter } from '../../src/common/api-error.filter.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';
import { credentialContent } from '../../src/tutors/credential-content.js';

type TestCluster = { connect(database?: string): Promise<Client>; stop(): Promise<void> };
const databaseHarnessUrl = new URL('../../../../docs/planning/v4/acceptance/s0-infra/database.mjs', import.meta.url);
const { startTestCluster, createMigrationSnapshot, resetToSnapshot }: {
  startTestCluster(): Promise<TestCluster>;
  createMigrationSnapshot(cluster: TestCluster): Promise<unknown>;
  resetToSnapshot(cluster: TestCluster, round: 1 | 2): Promise<{ database: string; db: Client }>;
} = await import(databaseHarnessUrl.href);

const activation = '/api/auth/onboarding/activate';
const frontendOrigin = 'http://localhost:5173';
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const fixturePasswordRecord = '$tnm$scrypt$v1$n=131072,r=8,p=1$' + 'a'.repeat(43) + '$' + 'b'.repeat(86);
type Role = 'learner' | 'tutor';
type InitialMethod = 'email_password' | 'phone_password' | 'google';
type PolicyKind = 'terms_and_policy' | 'role_commitment';

function bindSql(parts: TemplateStringsArray, params: unknown[]) {
  return { text: parts.reduce((sql, part, index) => sql + (index ? `$${index}` : '') + part), values: params };
}

describe('S1 SIGNUP · isolated PostgreSQL migrations, real API guards and synthetic identity evidence', () => {
  let cluster: Awaited<ReturnType<typeof startTestCluster>>;
  let database: string;
  let admin: Client;
  let app: INestApplication;
  let codec: AppSessionTokenCodec;
  let birthday: string;
  let birthdayTomorrow: string;
  let nextPhone = 100;
  const currentPolicies = new Map<Role, Array<{ kind: PolicyKind; version: string; contentHash: string }>>();

  async function seedPolicy(role: Role, kind: PolicyKind, version: string, effectiveAt: string) {
    const content = `S1 synthetic ${role} ${kind} ${version}`;
    const contentHash = digest(content);
    await admin.query(`INSERT INTO tnm_private.role_policy_documents
      (role, kind, version, effective_at, content, content_hash, official_source_refs)
      VALUES ($1,$2,$3,$4,$5,$6,ARRAY['s1_test_fixture'])`, [role, kind, version, effectiveAt, content, contentHash]);
    return { kind, version, contentHash };
  }

  async function backend<T>(work: (client: Client) => Promise<T>) {
    const client: Client = await cluster.connect(database);
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE tnm_backend');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      await client.end();
    }
  }

  beforeAll(async () => {
    cluster = await startTestCluster();
    await createMigrationSnapshot(cluster);
    ({ database, db: admin } = await resetToSnapshot(cluster, 1));
    const { rows: [clock] } = await admin.query(`WITH birthday AS (
      SELECT (clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - interval '18 years' AS dob
    ) SELECT to_char(dob,'YYYY-MM-DD') AS today, to_char(dob + interval '1 day','YYYY-MM-DD') AS tomorrow FROM birthday`);
    birthday = clock.today;
    birthdayTomorrow = clock.tomorrow;

    for (const role of ['learner', 'tutor'] as const) {
      currentPolicies.set(role, await Promise.all((['terms_and_policy', 'role_commitment'] as const)
        .map(kind => seedPolicy(role, kind, 's1-fixture-current', '2001-01-01T00:00:00Z'))));
    }

    const key = randomBytes(32).toString('base64url');
    codec = new AppSessionTokenCodec(key);
    const config = new ConfigService({ NODE_ENV: 'development', FRONTEND_URL: frontendOrigin,
      SUPABASE_URL: 'https://127.0.0.1:1', SUPABASE_PUBLISHABLE_KEY: 'local-fixture-only', CSRF_HMAC_KEY: key });
    const raw = (client: Client) => async (parts: TemplateStringsArray, ...params: unknown[]) =>
      (await client.query(bindSql(parts, params))).rows;
    const prisma = {
      $queryRaw: (parts: TemplateStringsArray, ...params: unknown[]) => backend(client => raw(client)(parts, ...params)),
      $transaction: (work: (tx: { $queryRaw: ReturnType<typeof raw>; $executeRaw: ReturnType<typeof raw> }) => Promise<unknown>) =>
        backend(client => work({ $queryRaw: raw(client), $executeRaw: raw(client) })),
    };
    const module = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), AuthModule],
    }).overrideProvider(ConfigService).useValue(config).overrideProvider(PrismaService).useValue(prisma).compile();
    app = module.createNestApplication();
    const scope = new AuthScopeMiddleware();
    app.use(cookieParser());
    app.use(scope.use.bind(scope));
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    app.useGlobalFilters(new ApiErrorFilter());
    await app.init();
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await admin?.end();
    await cluster?.stop();
  }, 30_000);

  async function openSession(accountId: string, grantId: string, grantRevision: string) {
    const { rows: [row] } = await backend(client => client.query<{ claims: AppSessionClaims }>(
      `SELECT tnm_private.auth_v5_session_open($1,$2,1,$3,$4,$5,$6) AS claims`,
      [accountId, grantId, grantRevision, randomUUID(), randomUUID(), digest(randomUUID())],
    ));
    const token = await codec.issue(row.claims);
    const headers = { 'X-Account-Id': accountId, 'X-Account-Context': row.claims.context };
    const cookie = `${getAuthCookieName('access', 'development')}=${token}`;
    return { headers, cookie, claims: row.claims };
  }

  const signUpCases = [
    { role: 'learner', method: 'email_password', legacyId: 'AV-02' },
    { role: 'tutor', method: 'phone_password', legacyId: 'AV-03' },
    { role: 'tutor', method: 'google', legacyId: 'AV-01' },
  ] as const;

  async function seedPending({ role, method, dob = birthday, document = true, declaration = true, receipts = 2 }: {
    role: Role; method: InitialMethod; dob?: string; document?: boolean; declaration?: boolean; receipts?: number;
  }) {
    const uid = randomUUID();
    const identityId = method === 'google' ? randomUUID() : null;
    // This side of the harness represents a completed, synthetic provider verification.
    await admin.query(`INSERT INTO auth.users (id, aud, role, email, email_confirmed_at, phone, phone_confirmed_at)
      VALUES ($1, 'authenticated', 'authenticated', $2, now(), $3, now())`,
    [uid, `${uid}@example.invalid`, `12025550${nextPhone++}`]);
    if (identityId) await admin.query(`INSERT INTO auth.identities(id,user_id,provider,provider_id)
      VALUES($1::uuid,$2,'google',($1::uuid)::text)`, [identityId, uid]);
    const { rows: [{ account }] } = await backend(client => client.query<{ account: { id: string } }>(
      `SELECT tnm_private.auth_v5_provision($1,$2,$3,$4,$5,$6) AS account`,
      [uid, role, method, identityId, identityId ? null : fixturePasswordRecord, randomUUID()],
    ));
    const id = account.id;
    const { rows: [grant] } = await admin.query(`SELECT id, revision, enabled FROM tnm_private.account_login_grants WHERE account_id=$1`, [id]);
    const session = await openSession(id, grant.id, grant.revision);

    if (document) {
      await admin.query(`INSERT INTO public.user_identity_documents
        (user_id,document_type,storage_key,document_number_ciphertext,document_number_hash,encryption_key_version,
         extracted_legal_name,extracted_date_of_birth,mime_type,size_bytes,sha256,verification_status,verification_method,verified_at)
        VALUES ($1,'identity_card','synthetic/s1-evidence',$2,$3,1,'S1 Synthetic Adult',$4,'image/png',1,$5,'verified','provider',now())`,
      [id, Buffer.from('synthetic-fixture'), randomBytes(32), dob, digest('s1-evidence')]);
      await admin.query(`UPDATE public.users SET identity_verification_status='verified', date_of_birth=$2,
        legal_name='S1 Synthetic Adult', identity_verified_at=now() WHERE id=$1`, [id, dob]);
    }
    if (declaration && role === 'learner') {
      await admin.query(`INSERT INTO tnm_private.learner_student_profiles
        (account_id,full_name,age_category,school_attendance,authorized_to_enroll,voluntary_participation)
        VALUES($1,'S1 Synthetic Adult','adult','not_enrolled',true,true)`, [id]);
    }
    if (declaration && role === 'tutor') {
      await admin.query(`INSERT INTO tnm_private.tutor_occupations(tutor_id,kind,occupation_name,workplace_name)
        SELECT id,'other','Fixture occupation','Fixture workplace' FROM public.tutor_profiles WHERE user_id=$1`, [id]);
    }
    if (receipts) await backend(async client => {
      await client.query(`SELECT set_config('tnm.actor_user_id',$1,true)`, [id]);
      for (const policy of currentPolicies.get(role)!.slice(0, receipts)) {
        await client.query(`SELECT tnm_private.accept_role_policy($1,$2,$3,$4,$5,$6,$7,true)`,
          [id, session.claims.sessionId, session.claims.context, policy.kind, policy.version, policy.contentHash, randomUUID()]);
      }
    });
    return { id, grant, session, initialReceipts: receipts };
  }

  type Pending = Awaited<ReturnType<typeof seedPending>>;
  async function csrfFor({ session }: Pending) {
    const csrf = await request(app.getHttpServer()).get('/api/auth/csrf/session')
      .set(session.headers).set('Cookie', session.cookie).expect(200);
    const cookies = csrf.headers['set-cookie'] as unknown as string[];
    return { token: csrf.body.csrfToken, cookie: `${session.cookie}; ${cookies[0].split(';', 1)[0]}` };
  }

  function activate({ session }: Pending, csrf: Awaited<ReturnType<typeof csrfFor>>, body = {}) {
    return request(app.getHttpServer()).post(activation).set(session.headers)
      .set('Origin', frontendOrigin).set('Cookie', csrf.cookie).set('X-CSRF-Token', csrf.token).send(body);
  }

  async function activationState(id: string) {
    const { rows: [state] } = await admin.query(`SELECT
      (SELECT activated_at IS NOT NULL FROM tnm_private.auth_v5_role_activation WHERE account_id=$1) AS active,
      ARRAY(SELECT method FROM tnm_private.account_login_grants WHERE account_id=$1 AND enabled ORDER BY method) AS grants,
      (SELECT count(*)::int FROM tnm_private.role_policy_acceptances WHERE account_id=$1) AS receipts,
      (SELECT count(*)::int FROM public.audit_logs WHERE entity_id=$1 AND action='auth.v5.role_activated') AS audit`, [id]);
    return state;
  }

  it.each(signUpCases)('T-API-204-MUTATION / $legacyId at Vietnam birthday: $role $method', async ({ role, method }) => {
    const pending = await seedPending({ role, method });
    await expect(activationState(pending.id)).resolves.toEqual({ active: false, grants: [], receipts: 2, audit: 0 });
    const result = await activate(pending, await csrfFor(pending)).expect(200);
    expect(result.body).toEqual({ status: 'active', reloginRequired: true });
    expect(result.headers['cache-control']).toBe('private, no-store');
    await expect(activationState(pending.id)).resolves.toEqual({ active: true, grants: [method], receipts: 2, audit: 1 });
    await request(app.getHttpServer()).get('/api/auth/me').set(pending.session.headers).set('Cookie', pending.session.cookie).expect(401);
    const next = await openSession(pending.id, pending.grant.id, (BigInt(pending.grant.revision) + 1n).toString());
    const { rows: [row] } = await admin.query(`SELECT tnm_private.auth_v5_session_access_scope($1) AS access_scope`, [next.claims.sessionId]);
    expect(row.access_scope).toBe('business');
  });

  it.each([
    { name: 'DV-03 one day before 18 in Vietnam', role: 'learner' },
    { name: 'DV-01 / DV-02 no verified eKYC record or DOB', role: 'learner', document: false },
    { name: 'Tutor occupation absent', role: 'tutor', declaration: false },
    { name: 'Current commitment absent', role: 'learner', receipts: 1 },
  ] as const)('T-API-204-RACE-STATE retains onboarding for $name', async fixture => {
    const pending = await seedPending({ method: 'email_password', ...fixture,
      dob: fixture.name.startsWith('DV-03') ? birthdayTomorrow : birthday });
    const blocked = await activate(pending, await csrfFor(pending)).expect(409);
    expect(blocked.body).toMatchObject({ statusCode: 409, code: 'AUTH_ONBOARDING_INCOMPLETE' });
    await expect(activationState(pending.id)).resolves.toEqual({ active: false, grants: [], receipts: pending.initialReceipts, audit: 0 });
    const business = await request(app.getHttpServer()).get('/api/auth/methods')
      .set(pending.session.headers).set('Cookie', pending.session.cookie).expect(403);
    expect(business.body.code).toBe('AUTH_ONBOARDING_SCOPE');
  });

  it('T-API-204-RACE-STATE accepts only one concurrent activation and one audit record', async () => {
    const pending = await seedPending({ role: 'learner', method: 'email_password' });
    const csrf = await csrfFor(pending);
    const responses = await Promise.all([activate(pending, csrf), activate(pending, csrf)]);
    expect(responses.map(response => response.status).sort()).toEqual([200, 401]);
    await expect(activationState(pending.id)).resolves.toEqual({ active: true, grants: ['email_password'], receipts: 2, audit: 1 });
  });

  it('AV-09 validates the four Tutor occupation branches before activation', async () => {
    const schools = await admin.query<{ id: string; school_name: string }>(`INSERT INTO tnm_private.school_catalog
      (school_name,school_levels,school_type,administrative_area,source_ref) VALUES
      ('Synthetic university',ARRAY['UNIVERSITY'],'PUBLIC','Synthetic region','https://example.invalid/university'),
      ('Synthetic primary school',ARRAY['PRIMARY'],'PUBLIC','Synthetic region','https://example.invalid/primary')
      RETURNING id, school_name`);
    const [university, primary] = schools.rows;
    for (const { kind, details, valid, invalid } of [
      { kind: 'student', details: { major: 'Education' }, valid: university, invalid: primary },
      { kind: 'university_lecturer', details: { expertise: 'Education' }, valid: university, invalid: primary },
      { kind: 'school_teacher', details: { assignedSubjects: ['Mathematics'] }, valid: primary, invalid: university },
      { kind: 'other', details: { occupationName: 'Design', workplaceName: '  At home  ' }, valid: null, invalid: university },
    ]) {
      const actor = await seedPending({ role: 'tutor', method: 'email_password', declaration: false });
      const csrf = await csrfFor(actor);
      const { rows: [{ id: profileId }] } = await admin.query('SELECT id FROM public.tutor_profiles WHERE user_id=$1', [actor.id]);
      const patch = (data: Record<string, unknown>) => backend(async client => {
        await client.query(`SELECT set_config('tnm.actor_user_id',$1,true)`, [actor.id]);
        await client.query(`SELECT tnm_private.tutor_occupation_patch($1,$2,$3)`, [actor.id, profileId, JSON.stringify(data)]);
      });
      await patch({ kind: 'other', occupationName: 'Draft occupation' });
      if (valid) {
        await patch({ kind, ...details });
        await activate(actor, csrf).expect(409);
        await expect(patch({ schoolName: valid.school_name })).rejects.toMatchObject({ code: '22023' });
        await expect(patch({ schoolId: invalid.id })).rejects.toMatchObject({ code: '22023' });
        await patch({ schoolId: valid.id });
      } else {
        await expect(patch({ kind, schoolId: invalid.id })).rejects.toMatchObject({ code: '22023' });
        await activate(actor, csrf).expect(409);
        for (const workplaceName of [null, '', '  ']) {
          await patch({ kind, occupationName: details.occupationName, workplaceName });
          await activate(actor, csrf).expect(409);
        }
        await patch({ kind, occupationName: 'Design', workplaceName: 'A university' });
        await patch({ kind, ...details });
      }
      await expect(patch({ legalName: 'Unverified change' })).rejects.toMatchObject({ code: '22023' });
      const { rows } = await admin.query(`SELECT o.kind,o.school_id,o.school_name,o.workplace_name,u.legal_name,u.identity_verification_status
        FROM tnm_private.tutor_occupations o JOIN public.tutor_profiles t ON t.id=o.tutor_id
        JOIN public.users u ON u.id=t.user_id WHERE o.tutor_id=$1`, [profileId]);
      expect(rows).toEqual([{ kind, school_id: valid?.id ?? null, school_name: valid?.school_name ?? null,
        workplace_name: valid ? null : 'At home', legal_name: 'S1 Synthetic Adult', identity_verification_status: 'verified' }]);
      await activate(actor, csrf).expect(200);
      await expect(activationState(actor.id)).resolves.toEqual({ active: true, grants: ['email_password'], receipts: 2, audit: 1 });
    }
  }, 40_000);

  it('AV-10 keeps one identity owner when two signup UIDs submit the same synthetic identity', async () => {
    const [first, second] = await Promise.all([
      seedPending({ role: 'learner', method: 'phone_password', document: false }),
      seedPending({ role: 'learner', method: 'phone_password', document: false }),
    ]);
    const shared = randomBytes(32);
    const submit = async (actor: Pending) => {
      const connection = await cluster.connect(database);
      try {
        await connection.query(`INSERT INTO public.user_identity_documents
          (user_id,document_type,storage_key,document_number_ciphertext,document_number_hash,encryption_key_version,
           extracted_legal_name,extracted_date_of_birth,mime_type,size_bytes,sha256,verification_status,verification_method,verified_at)
          VALUES ($1,'identity_card','synthetic/s1-duplicate',$2,$3,1,'S1 Synthetic Adult',$4,'image/png',1,$5,'verified','provider',now())`,
        [actor.id, Buffer.from('synthetic-fixture'), shared, birthday, digest('s1-duplicate-evidence')]);
        return actor.id;
      } finally { await connection.end(); }
    };
    const outcomes = await Promise.allSettled([submit(first), submit(second)]);
    const owners = outcomes.flatMap(outcome => outcome.status === 'fulfilled' ? [outcome.value] : []);
    const rejections = outcomes.flatMap(outcome => outcome.status === 'rejected' ? [outcome.reason] : []);
    expect(owners).toHaveLength(1);
    expect(rejections).toEqual([expect.objectContaining({ message: expect.stringMatching(/fingerprint is already registered/i) })]);
    const { rows } = await admin.query('SELECT user_id FROM public.user_identity_fingerprints WHERE document_number_hash=$1', [shared]);
    expect(rows).toEqual([{ user_id: owners[0] }]);
    const conflict = owners[0] === first.id ? second : first;
    await activate(conflict, await csrfFor(conflict)).expect(409);
    await expect(activationState(conflict.id)).resolves.toEqual({ active: false, grants: [], receipts: 2, audit: 0 });
    await expect(submit(conflict)).rejects.toThrow(/fingerprint is already registered/i);
  }, 30_000);

  it('CORE-07 requires an audited human review of a real PDF before the Tutor can publish it', async () => {
    const tutor = await seedPending({ role: 'tutor', method: 'email_password' });
    const learner = await seedPending({ role: 'learner', method: 'email_password' });
    await activate(tutor, await csrfFor(tutor)).expect(200);
    await activate(learner, await csrfFor(learner)).expect(200);
    const reviewer = randomUUID();
    const reviewerUid = randomUUID();
    await admin.query("INSERT INTO auth.users(id,email) VALUES($1,$2)", [reviewerUid, `${reviewerUid}@example.invalid`]);
    await admin.query(`INSERT INTO public.users(id,auth_user_id,role,full_name,display_name)
      VALUES($1,$2,'admin','Synthetic reviewer','Synthetic reviewer')`, [reviewer, reviewerUid]);
    const { rows: [{ id: profile }] } = await admin.query(`UPDATE public.tutor_profiles SET moderation_status='approved'
      WHERE user_id=$1 RETURNING id`, [tutor.id]);

    const pdf = await PDFDocument.create();
    pdf.addPage();
    const bytes = Buffer.from(await pdf.save());
    const checked = await credentialContent(bytes, 'application/pdf', bytes.length);
    expect(checked).toEqual({ mimeType: 'application/pdf', sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });

    const command = (id: string, statement: string, params: unknown[]) => backend(async client => {
      await client.query(`SELECT set_config('tnm.actor_user_id',$1,true)`, [id]);
      return (await client.query(statement, params)).rows[0].result;
    });
    const owner = (action: string, id: string | null, payload: object) => command(tutor.id,
      'SELECT tnm_private.tutor_credential_command($1,$2,$3,$4) AS result', [action, id, randomUUID(), payload]);
    const review = (actor: string, action: string, taskId: string | null, payload: object) => command(actor,
      'SELECT tnm_private.tutor_credential_moderation_command($1,$2,$3,$4) AS result', [action, taskId, randomUUID(), payload]);
    const intent = await owner('intent', null, { documentType: 'degree', fileName: 'synthetic.pdf',
      mimeType: checked.mimeType, sizeBytes: checked.sizeBytes });
    const document = intent.document.id;
    const publish = (actor: string) => command(actor, 'SELECT tnm_private.tutor_credential_publication($1,$2,true) AS result',
      [document, randomUUID()]);
    const read = () => command(learner.id, "SELECT tnm_private.tutor_credential_published($1,NULL,'{}') AS result", [profile]);

    expect(await owner('confirm', document, checked)).toMatchObject({ status: 'pending_review' });
    await expect(publish(tutor.id)).rejects.toMatchObject({ code: 'TC004' });
    await expect(review(learner.id, 'claim', null, {})).rejects.toMatchObject({ code: '42501' });
    expect(await read()).toEqual([]);
    const claim = await review(reviewer, 'claim', null, {});
    expect(claim).toMatchObject({ document: { id: document, mimeType: 'application/pdf' }, evidenceViewed: false });
    expect(claim).not.toHaveProperty('storageKey');
    const lease = { leaseToken: claim.leaseToken };
    const decision = { ...lease, decision: 'approved', reason: 'Synthetic document reviewed by an assigned person' };
    await expect(review(reviewer, 'decide', claim.taskId, decision)).rejects.toMatchObject({ code: '22023' });
    expect(await review(reviewer, 'access', claim.taskId, lease)).toMatchObject({ sha256: checked.sha256 });
    await review(reviewer, 'viewed', claim.taskId, lease);
    expect(await review(reviewer, 'decide', claim.taskId, decision)).toMatchObject({ status: 'approved' });
    expect(await read()).toEqual([]);
    expect(await publish(tutor.id)).toMatchObject({ published: true, authenticityStatus: 'unverified' });
    expect(await read()).toEqual([expect.objectContaining({ id: document, authenticityStatus: 'unverified' })]);
    const { rows: audit } = await admin.query(`SELECT action,actor_id FROM tnm_private.tutor_media_audit WHERE asset_id=$1
      AND action IN ('claimed','evidence_viewed','approved','publication')`, [document]);
    expect(audit).toHaveLength(4);
    expect(audit).toEqual(expect.arrayContaining([
      { action: 'claimed', actor_id: reviewer }, { action: 'evidence_viewed', actor_id: reviewer },
      { action: 'approved', actor_id: reviewer }, { action: 'publication', actor_id: tutor.id },
    ]));
  }, 30_000);

  it('T-API-204-AUTH-CSRF and T-API-204-DTO-400 require session, CSRF and body without extra fields', async () => {
    const pending = await seedPending({ role: 'learner', method: 'email_password' });
    await request(app.getHttpServer()).post(activation).send({}).expect(401);
    await request(app.getHttpServer()).post(activation).set(pending.session.headers)
      .set('Origin', frontendOrigin).set('Cookie', pending.session.cookie).send({}).expect(403);
    const invalid = await activate(pending, await csrfFor(pending), { unexpected: true }).expect(400);
    expect(invalid.body).toMatchObject({ statusCode: 400, code: 'INVALID_INPUT', message: expect.anything(), requestId: expect.any(String) });
    await expect(activationState(pending.id)).resolves.toEqual({ active: false, grants: [], receipts: 2, audit: 0 });
  });

  it.each(['learner', 'tutor'] as const)('T-API-204-SCOPE-OWN protects another %s account during activation', async role => {
    const target = await seedPending({ role, method: 'email_password' });
    const source = await seedPending({ role, method: 'email_password' });
    await activate(source, await csrfFor(source)).expect(200);
    const business = {
      ...source,
      session: await openSession(source.id, source.grant.id, (BigInt(source.grant.revision) + 1n).toString()),
    };
    const csrf = await csrfFor(business);
    expect((await activate(business, csrf).expect(403)).body.code).toBe('AUTH_ONBOARDING_SCOPE');
    const mismatched = await activate(business, csrf).set(target.session.headers).expect(409);
    expect(mismatched.body.code).toBe('AUTH_ACCOUNT_CONTEXT_CHANGED');
    await expect(activationState(target.id)).resolves.toEqual({ active: false, grants: [], receipts: 2, audit: 0 });
    await expect(activationState(source.id)).resolves.toEqual({ active: true, grants: ['email_password'], receipts: 2, audit: 1 });
  }, 20_000);

  it.each([
    ['T-API-214-UNMOUNTED', 'post', '/api/auth/register/learner'],
    ['T-API-215-UNMOUNTED', 'post', '/api/auth/register/tutor'],
    ['T-API-303-UNMOUNTED', 'get', '/api/auth/register/csrf'],
  ] as const)('%s has no mounted legacy registration handler', async (_id, method, path) => {
    const pending = await seedPending({ role: 'learner', method: 'email_password' });
    await request(app.getHttpServer())[method](path).set(pending.session.headers).set('Cookie', pending.session.cookie).expect(404);
  });

  const policiesPath = '/api/auth/role-policies';
  const receiptPath = `${policiesPath}/acceptances`;

  it('T-API-070-CONTRACT returns effective policy documents and receipt state for the current role and account', async () => {
    await seedPolicy('learner', 'terms_and_policy', 's1-fixture-future', '2999-01-01T00:00:00Z');
    for (const role of ['learner', 'tutor'] as const) {
      const pending = await seedPending({ role, method: 'email_password', receipts: 1 });
      const response = await request(app.getHttpServer()).get(policiesPath)
        .set(pending.session.headers).set('Cookie', pending.session.cookie).expect(200);
      const [terms, commitment] = currentPolicies.get(role)!;
      expect(response.body).toMatchObject({ role, hasAllRequiredDocuments: true, documents: [
        { ...terms, acceptedAt: expect.any(String), content: expect.any(String), officialSourceRefs: ['s1_test_fixture'] },
        { ...commitment, acceptedAt: null },
      ] });
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(response.body.documents.map((doc: { content: string; contentHash: string }) => digest(doc.content)))
        .toEqual([terms.contentHash, commitment.contentHash]);
    }
    await request(app.getHttpServer()).get(policiesPath).expect(401);
  });

  it('T-API-216-MUTATION/AUTH-CSRF/DTO-400/RACE-STATE stores a current immutable receipt and rejects stale documents', async () => {
    const actor = await seedPending({ role: 'learner', method: 'email_password', receipts: 0 });
    const another = await seedPending({ role: 'tutor', method: 'email_password', receipts: 0 });
    const csrf = await csrfFor(actor);
    const [terms, commitment] = currentPolicies.get('learner')!;
    const body = { ...terms, operationId: randomUUID(), accepted: true };
    const accept = (payload: object) => request(app.getHttpServer()).post(receiptPath)
      .set(actor.session.headers).set('Cookie', csrf.cookie).set('Origin', frontendOrigin)
      .set('X-CSRF-Token', csrf.token).send(payload);
    await request(app.getHttpServer()).post(receiptPath).set('Origin', frontendOrigin).send(body).expect(401);
    const deniedContext = await request(app.getHttpServer()).post(receiptPath).set(another.session.headers)
      .set('Origin', frontendOrigin).set('Cookie', csrf.cookie).set('X-CSRF-Token', csrf.token).send(body);
    expect(deniedContext.status).toBe(409);
    expect(deniedContext.body.code).toBe('AUTH_ACCOUNT_CONTEXT_CHANGED');
    const otherCsrf = await csrfFor(another);
    const deniedDocument = await request(app.getHttpServer()).post(receiptPath).set(another.session.headers)
      .set('Origin', frontendOrigin).set('Cookie', otherCsrf.cookie).set('X-CSRF-Token', otherCsrf.token).send(body);
    expect(deniedDocument.status).toBe(409);
    expect(deniedDocument.body.code).toBe('ROLE_POLICY_VERSION_CHANGED');
    await request(app.getHttpServer()).post(receiptPath).set(actor.session.headers)
      .set('Origin', frontendOrigin).set('Cookie', actor.session.cookie).send(body).expect(403);
    for (const malformed of [
      { ...body, accepted: false }, { ...body, version: undefined },
      { ...body, operationId: 7 }, { ...body, version: 'x'.repeat(121) },
      { ...body, accountId: another.id },
    ]) {
      const invalid = await accept(malformed).expect(400);
      expect(invalid.body).toMatchObject({ statusCode: 400, code: 'INVALID_INPUT', requestId: expect.any(String) });
    }
    await expect(activationState(actor.id)).resolves.toEqual({ active: false, grants: [], receipts: 0, audit: 0 });
    const wrongHash = await accept({ ...body, contentHash: 'f'.repeat(64), operationId: randomUUID() }).expect(409);
    expect(wrongHash.body.code).toBe('ROLE_POLICY_VERSION_CHANGED');
    expect((await activate(actor, csrf).expect(409)).body.code).toBe('AUTH_ONBOARDING_INCOMPLETE');
    const [first, concurrent] = await Promise.all([accept(body).expect(200), accept(body).expect(200)]);
    expect(first.body).toMatchObject({ ...terms, acceptanceId: expect.any(String), acceptedAt: expect.any(String) });
    expect(concurrent.body).toEqual(first.body);
    expect((await accept(body).expect(200)).body).toEqual(first.body);
    const reused = await accept({ ...body, ...commitment }).expect(409);
    expect(reused.body.code).toBe('ROLE_POLICY_ACCEPTANCE_CONFLICT');

    const next = await seedPolicy('learner', 'terms_and_policy', 's1-fixture-next', '2002-01-01T00:00:00Z');
    const stale = await accept({ ...body, operationId: randomUUID() }).expect(409);
    expect(stale.body.code).toBe('ROLE_POLICY_VERSION_CHANGED');
    await expect(activationState(actor.id)).resolves.toEqual({ active: false, grants: [], receipts: 1, audit: 0 });
    expect((await activate(actor, csrf).expect(409)).body.code).toBe('AUTH_ONBOARDING_INCOMPLETE');
    const nextReceipt = await accept({ ...next, operationId: randomUUID(), accepted: true }).expect(200);
    expect(nextReceipt.body).toMatchObject(next);
    const { rows } = await admin.query(`SELECT a.id, a.account_id, a.role, a.content_hash,
      (SELECT count(*)::int FROM public.audit_logs WHERE actor_user_id=a.account_id
        AND entity_id=a.id AND action='role_policy.accepted') AS audit
      FROM tnm_private.role_policy_acceptances a WHERE a.account_id=ANY($1::uuid[]) ORDER BY a.accepted_at`, [[actor.id, another.id]]);
    expect(rows).toEqual([
      { id: first.body.acceptanceId, account_id: actor.id, role: 'learner', content_hash: terms.contentHash, audit: 1 },
      { id: nextReceipt.body.acceptanceId, account_id: actor.id, role: 'learner', content_hash: next.contentHash, audit: 1 },
    ]);
  }, 20_000);
});
