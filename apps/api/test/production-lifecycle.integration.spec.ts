import { AuthScopeMiddleware } from '../src/auth/auth-scope.js';
import { seedV5FundingFixture } from './v5-funding-fixture.js';
import { loginV5Fixture, v5Headers, type V5FixtureSession } from './v5-session-fixture.js';
import { acceptRoleTerms } from './v5-class-fixture.js';
import 'reflect-metadata';
import { randomBytes, randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { isUUID } from 'class-validator';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';

type Actor = V5FixtureSession & { userId: string; tutorId?: string };
const enabled = process.env.AUTH02_LOCAL_INTEGRATION === '1';

// Test-operator fixtures are synthetic and confined to the labelled disposable DB.
describe.runIf(enabled)('production lifecycle through GoTrue JWT and real tnm_backend', () => {
  let app: INestApplication;
  let admin: Pool;
  let backend: Pool;
  let learner: Actor;
  let outsider: Actor;
  let tutor: Actor;
  let otherTutor: Actor;
  let disciplineId: string;
  let day = 12;
  let gradeId: string;
  const base = process.env.AUTH02_TEST_SUPABASE_URL!;

  function resourceId(body: Record<string, unknown>): string {
    const id = body.id;
    if (typeof id !== 'string' || !isUUID(id)) throw new Error('API returned an invalid resource UUID');
    return id;
  }

  function api(who: Actor, method: 'get' | 'put' | 'post' | 'patch' | 'delete', path: string, body?: object) {
    const call = request(app.getHttpServer())[method](`/api/${path}`).set(v5Headers(who));
    return body === undefined ? call : call.send(body);
  }

  let phoneSequence = 30;
  async function actor(role: 'learner' | 'tutor'): Promise<Actor> {
    const email = `lifecycle-${randomUUID()}@example.test`;
    const password = randomBytes(20).toString('hex');
    const created = await fetch(`${base}/auth/v1/admin/users`, { method: 'POST',
      headers: { Authorization: `Bearer ${process.env.AUTH02_TEST_ADMIN_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, email_confirm: true, phone: '+131255501' + phoneSequence++, phone_confirm: true }) });
    expect(created.status).toBe(200);
    const owner = await created.json();
    const userId = (await admin.query(`INSERT INTO public.users(auth_user_id,role,full_name,display_name,email)
      VALUES($1,$2,'Lifecycle synthetic','Lifecycle synthetic',$3) RETURNING id`, [owner.id, role, email])).rows[0].id;
    await admin.query(`INSERT INTO public.user_identity_documents(user_id,document_type,storage_key,
      document_number_ciphertext,document_number_hash,encryption_key_version,extracted_legal_name,extracted_date_of_birth,
      mime_type,size_bytes,sha256,verification_status,verification_method,verified_at)
      VALUES($1,'identity_card','test-only/lifecycle',$2,$3,1,'Lifecycle synthetic','1995-01-01','image/png',1,$4,'verified','provider',now())`,
    [userId, Buffer.from('synthetic-test-ciphertext'), randomBytes(32), '0'.repeat(64)]);
    const tutorId = role === 'tutor' ? (await admin.query(`INSERT INTO public.tutor_profiles(user_id,public_slug,
      moderation_status,session_minutes) VALUES($1,$2,'approved',45) RETURNING id`, [userId, `lifecycle-${randomUUID()}`])).rows[0].id : undefined;
    await acceptRoleTerms(admin, userId, tutorId);
    await seedV5FundingFixture(admin, userId, role);
    const session = await loginV5Fixture({ app, admin, authUserId: owner.id, userId, email, password, role });
    return { userId, tutorId, ...session };
  }

  function weekly() {
    return { timezone: 'Asia/Ho_Chi_Minh', slots: [{weekday: 1 + day++ % 7, startsAt: '11:00'}] };
  }
  let publishedId: string | undefined;
  let slotCursor = 0;
  async function offering(who = tutor) {
    if (!publishedId) {
    const created = await api(who, 'post', 'tutors/me/offerings', { operationId: randomUUID(), disciplineId,
      title: 'Synthetic fixed class ' + String.fromCharCode(65 + day), feePerSessionMinor: '210000', sessionMinutes: 45, formats: ['online'],
      educationLevelIds: [gradeId], schedule: { timezone:'Asia/Ho_Chi_Minh', slots:Array.from({length:7},(_,n)=>({weekday:n+1,startsAt:'11:00'})) } }).expect(201);
    expect(created.body.status).toBe('active');
    publishedId = resourceId(created.body);
    slotCursor = 0;
    }
    const id = publishedId;
    const schedule = (await admin.query('SELECT tnm_private.offering_schedule_public($1::uuid) AS data',[id])).rows[0].data;
    expect(schedule.weeklySlots).toHaveLength(7);
    return { id, slotId: schedule.weeklySlots[slotCursor++].id as string };
  }

  async function direct(who = learner) {
    const published = await offering();
    const proposed = await api(who, 'post', 'requests', { operationId: randomUUID(), offeringId: published.id,
      scheduleSlotIds: [published.slotId], format: 'online' }).expect(201);
    return { id: resourceId(proposed.body), offeringId: published.id, slot: published };
  }

  async function listing(approved = false) {
    const created = await api(learner, 'post', 'classes', { operationId: randomUUID(), disciplineId,
      title: 'Synthetic learner class ' + String.fromCharCode(65 + day), learningGoal: 'Synthetic goal', feePerSessionMinor: '220000',
      sessionMinutes: 45, format: 'online', educationLevelIds: [gradeId], schedule: weekly() }).expect(201);
    await admin.query("UPDATE public.class_posts SET moderation_status=$2 WHERE id=$1", [created.body.id, approved ? 'approved' : 'pending']);
    return resourceId(created.body);
  }

  async function conversation() {
    const id = (await admin.query('INSERT INTO public.conversations DEFAULT VALUES RETURNING id')).rows[0].id;
    await admin.query('INSERT INTO public.conversation_participants(conversation_id,user_id) VALUES($1,$2),($1,$3)',
      [id, learner.userId, tutor.userId]);
    return resourceId({ id });
  }

  beforeAll(async () => {
    const runtime = new URL(process.env.AUTH02_TEST_RUNTIME_DATABASE_URL!);
    const operator = new URL(process.env.AUTH02_TEST_DATABASE_URL!);
    if (runtime.hostname !== '127.0.0.1' || runtime.pathname !== '/auth02_test' || runtime.username !== 'tnm_backend'
      || runtime.hostname !== operator.hostname || runtime.port !== operator.port || runtime.pathname !== operator.pathname
      || new URL(base).hostname !== '127.0.0.1' || !process.env.AUTH02_TEST_RUN_ID?.startsWith('auth02-disposable-')) {
      throw new Error('Only the labelled disposable Docker test database is authorized');
    }
    admin = new Pool({ connectionString: operator.href }); backend = new Pool({ connectionString: runtime.href });
    expect((await admin.query('SELECT run_id FROM public.auth02_test_environment')).rows)
      .toEqual([{ run_id: process.env.AUTH02_TEST_RUN_ID }]);
    const config = new ConfigService({ DATABASE_URL: runtime.href, NODE_ENV: 'production', SUPABASE_URL: base, CHAT_V2_ENABLED: 'true',
      SUPABASE_PUBLISHABLE_KEY: 'local-test-public-key', AUTH_SESSION_REGISTRY_MODE: 'enforced',
      AUTH_SESSION_ADMISSION_READY: 'true', APP_ORIGIN: 'https://127.0.0.1:3000', FRONTEND_URL: 'https://127.0.0.1:3000',
      CSRF_HMAC_KEY: randomBytes(32).toString('base64url') });
    const module = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(ConfigService).useValue(config).compile();
    app = module.createNestApplication(); app.use(cookieParser()); const scope = new AuthScopeMiddleware(); app.use(scope.use.bind(scope)); app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    // Reset the previous suite's persistent admission counters before fixture logins.
    // The run marker and loopback database have already been verified above.
    await admin.query('DELETE FROM tnm_private.api_rate_limit_buckets');
    learner = await actor('learner'); outsider = await actor('learner'); tutor = await actor('tutor'); otherTutor = await actor('tutor');
    gradeId = (await admin.query("SELECT id FROM public.education_levels WHERE is_selectable AND code='GRADE_6'")).rows[0].id;
    disciplineId = (await admin.query("SELECT id FROM public.disciplines WHERE is_active AND level_scheme='academic' ORDER BY id LIMIT 1")).rows[0].id;
  }, 60000);

  afterAll(async () => { if (app) await app.close(); if (admin) await admin.end(); if (backend) await backend.end(); });
  // Isolate per-case request budgets without replacing guards or production limit configuration.
  beforeEach(async () => { await admin.query('DELETE FROM tnm_private.api_rate_limit_buckets'); });

  it('uses a nonprivileged runtime role and keeps new grants narrow', async () => {
    expect((await backend.query('SELECT current_user AS name')).rows).toEqual([{ name: 'tnm_backend' }]);
    expect((await backend.query('SELECT rolsuper,rolbypassrls,rolcreaterole FROM pg_roles WHERE rolname=current_user')).rows)
      .toEqual([{ rolsuper: false, rolbypassrls: false, rolcreaterole: false }]);
    for (const sql of ["UPDATE public.users SET role='admin'", "UPDATE public.users SET identity_verification_status='verified'",
      "UPDATE public.tutor_profiles SET moderation_status='approved'", "UPDATE public.lesson_reviews SET moderation_status='approved'",
      'UPDATE public.lessons SET fee_per_session_minor=0', 'DELETE FROM public.messages', 'UPDATE public.messages SET body=body',
      'DELETE FROM public.ledger_entries', 'DELETE FROM public.core_api_mutation_receipts', 'SET ROLE service_role']) {
      await expect(backend.query(sql)).rejects.toMatchObject({ code: '42501' });
    }
    // Completion now has a narrow grant; without an authenticated actor context RLS exposes no writable rows.
    expect((await backend.query("UPDATE public.lessons SET status='completed' RETURNING id")).rowCount).toBe(0);
    const lock = (await admin.query(`SELECT prosecdef,proconfig FROM pg_proc WHERE oid='tnm_private.lock_review_lesson(uuid)'::regprocedure`)).rows[0];
    expect(lock).toEqual({ prosecdef: true, proconfig: ['search_path=pg_catalog'] });
    for (const role of ['anon','authenticated','service_role','supabase_auth_admin']) {
      expect((await admin.query("SELECT has_function_privilege($1,'tnm_private.lock_review_lesson(uuid)','EXECUTE') AS allowed", [role])).rows[0].allowed).toBe(false);
    }
  });

  it('saves an eligible tutor once across concurrent retries, scopes reads and removes only the actor saved-set', async () => {
    const saved = await Promise.all(Array.from({ length: 3 }, () => api(learner, 'put', `users/me/saved-tutors/${tutor.tutorId}`, {}).expect(204)));
    expect(saved).toHaveLength(3);
    expect((await admin.query('SELECT tutor_id FROM public.saved_tutors WHERE learner_id=$1', [learner.userId])).rows)
      .toEqual([{ tutor_id: tutor.tutorId }]);
    const owned = await api(learner, 'get', 'users/me/saved-tutors').expect(200);
    expect(owned.body.data).toHaveLength(1);
    const serialized = JSON.stringify(owned.body.data);
    for (const key of ['auth_user_id','document_number','phone_e164','legal_name','email']) expect(serialized).not.toContain(key);
    expect((await api(outsider, 'get', 'users/me/saved-tutors').expect(200)).body.data).toEqual([]);
    await api(outsider, 'delete', `users/me/saved-tutors/${tutor.tutorId}`, {}).expect(204);
    expect((await api(learner, 'get', 'users/me/saved-tutors').expect(200)).body.data).toHaveLength(1);
    await api(tutor, 'put', `users/me/saved-tutors/${tutor.tutorId}`, {}).expect(403);
    await admin.query("UPDATE public.tutor_profiles SET moderation_status='pending' WHERE id=$1", [tutor.tutorId]);
    try {
      expect((await api(learner, 'get', 'users/me/saved-tutors').expect(200)).body.data).toEqual([]);
      await api(outsider, 'put', `users/me/saved-tutors/${tutor.tutorId}`, {}).expect(404);
    } finally { await admin.query("UPDATE public.tutor_profiles SET moderation_status='approved' WHERE id=$1", [tutor.tutorId]); }
    await api(learner, 'delete', `users/me/saved-tutors/${tutor.tutorId}`, {}).expect(204);
    await api(learner, 'delete', `users/me/saved-tutors/${tutor.tutorId}`, {}).expect(204);
  });

  it('enforces actor-context RLS for saved sets, text authorship and notification acknowledgement', async () => {
    const id = await conversation();
    const notice = (await admin.query("INSERT INTO public.notifications(recipient_id,type,title,body) VALUES($1,'test','Synthetic RLS notice','Test only') RETURNING id", [outsider.userId])).rows[0].id;
    await expect(backend.query("INSERT INTO public.messages(conversation_id,sender_id,type,body) VALUES($1,$2,'text','No actor')", [id, learner.userId]))
      .rejects.toMatchObject({ code: '42501' });
    const client = await backend.connect();
    try {
      for (const [sql, params] of [
        ["INSERT INTO public.messages(conversation_id,sender_id,type,body) VALUES($1,$2,'text','Forged author')", [id, tutor.userId]],
        ['INSERT INTO public.saved_tutors(learner_id,tutor_id) VALUES($1,$2)', [outsider.userId, tutor.tutorId]],
      ] as const) {
        await client.query('BEGIN'); await client.query("SELECT set_config('tnm.actor_user_id',$1,true)", [learner.userId]);
        await expect(client.query(sql, [...params])).rejects.toMatchObject({ code: '42501' });
        await client.query('ROLLBACK');
      }
      await client.query('BEGIN'); await client.query("SELECT set_config('tnm.actor_user_id',$1,true)", [learner.userId]);
      expect((await client.query('UPDATE public.notifications SET read_at=now() WHERE id=$1 RETURNING id', [notice])).rowCount).toBe(0);
      await client.query('ROLLBACK');
    } finally { await client.query('ROLLBACK'); client.release(); }
    expect((await admin.query('SELECT read_at FROM public.notifications WHERE id=$1', [notice])).rows).toEqual([{ read_at: null }]);
  });

  it('edits only owned pending listing text and cannot negotiate fee or schedule', async () => {
    const id = await listing();
    await api(outsider, 'patch', `classes/${id}`, { title: 'IDOR replacement' }).expect(404);
    await api(learner, 'patch', `classes/${id}`, { feePerSessionMinor: '1' }).expect(400);
    await api(learner, 'patch', `classes/${id}`, { slots: [] }).expect(400);
    const payload = { title: "Synthetic O'Reilly; DROP TABLE users;--", learningGoal: 'Safe parameterized text' };
    await api(learner, 'patch', `classes/${id}`, payload).expect(200);
    const detail = await api(learner, 'get', `classes/${id}`).expect(200);
    expect(detail.body.title).toBe(payload.title); expect(detail.body.feePerSessionMinor).toBe('220000');
    await admin.query("UPDATE public.class_posts SET moderation_status='approved' WHERE id=$1", [id]);
    await api(learner, 'patch', `classes/${id}`, { title: 'After publication' }).expect(200);
    expect((await api(learner, 'get', `classes/${id}`).expect(200)).body).toMatchObject({title:'After publication', feePerSessionMinor:'220000'});
    expect((await admin.query('SELECT count(*)::int AS n FROM public.users')).rows[0].n).toBeGreaterThan(3);
  });

  it('scopes applicant reads, rejects or withdraws pending applications idempotently, and prevents later selection', async () => {
    await offering();
    const id = await listing(true);
    const apply = async () => (await api(tutor, 'post', `classes/${id}/applications`, { operationId: randomUUID(), coverNote: 'Synthetic note' }).expect(201)).body;
    const first = await apply();
    await api(outsider, 'get', `classes/${id}/applications`).expect(404);
    await api(otherTutor, 'get', `classes/${id}/applications`).expect(404);
    expect((await api(tutor, 'get', `classes/${id}/applications`).expect(200)).body.data.map((row: {id:string})=>row.id)).toEqual([first.id]);
    expect((await api(learner, 'get', `classes/${id}/applications`).expect(200)).body.data[0].id).toBe(first.id);
    await api(outsider, 'post', `classes/${id}/applications/${first.id}/reject`, {}).expect(404);
    await api(otherTutor, 'post', `classes/${id}/applications/${first.id}/withdraw`, {}).expect(404);
    const withdrawn = await api(tutor, 'post', `classes/${id}/applications/${first.id}/withdraw`, {}).expect(200);
    expect(withdrawn.body.status).toBe('withdrawn');
    expect((await api(tutor, 'post', `classes/${id}/applications/${first.id}/withdraw`, {}).expect(200)).body).toEqual(withdrawn.body);
    await api(learner, 'post', `classes/${id}/applications/${first.id}/accept`, { operationId: randomUUID(), paymentConsent: true }).expect(409);
    const secondId = await listing(true);
    const second = await api(tutor, 'post', `classes/${secondId}/applications`, { operationId: randomUUID() }).expect(201);
    expect((await api(learner, 'post', `classes/${secondId}/applications/${second.body.id}/reject`, {}).expect(200)).body.status).toBe('rejected');
    await api(learner, 'post', `classes/${secondId}/applications/${second.body.id}/reject`, {}).expect(200);
    await api(learner, 'post', `classes/${secondId}/applications/${second.body.id}/accept`, { operationId: randomUUID(), paymentConsent: true }).expect(409);
    expect((await admin.query('SELECT id FROM public.lessons WHERE request_id IN (SELECT id FROM public.tutoring_requests WHERE class_post_id IN ($1,$2))', [id, secondId])).rows).toEqual([]);
  });

  it('declines pending direct requests without booking or money, and rejects foreign cancellation', async () => {
    const cancelled = await direct();
    await api(outsider, 'post', `requests/${cancelled.id}/cancel`, {}).expect(404);
    await api(otherTutor, 'post', `requests/${cancelled.id}/reject`, {}).expect(404);
    const one = await api(learner, 'post', `requests/${cancelled.id}/cancel`, {}).expect(200);
    expect(one.body.status).toBe('cancelled');
    expect((await api(learner, 'post', `requests/${cancelled.id}/cancel`, {}).expect(200)).body).toEqual(one.body);
    await api(tutor, 'post', `requests/${cancelled.id}/accept`, { operationId: randomUUID() }).expect(409);
    const rejected = await direct();
    expect((await api(tutor, 'post', `requests/${rejected.id}/reject`, {}).expect(200)).body.status).toBe('rejected');
    await api(tutor, 'post', `requests/${rejected.id}/reject`, {}).expect(200);
    await api(tutor, 'post', `requests/${rejected.id}/accept`, { operationId: randomUUID() }).expect(409);
    expect((await admin.query('SELECT id FROM public.lessons WHERE request_id IN ($1,$2)', [cancelled.id, rejected.id])).rows).toEqual([]);
    expect((await admin.query('SELECT tnm_private.offering_schedule_public($1::uuid) AS data',[cancelled.offeringId])).rows[0].data.weeklySlots.map((slot:{id:string})=>slot.id)).toContain(cancelled.slot.slotId);
  });

  it('serializes cancel versus acceptance and archives tutor listings without changing immutable snapshots', async () => {
    const proposed = await direct();
    const results = await Promise.all([api(learner, 'post', `requests/${proposed.id}/cancel`, {}), api(tutor, 'post', `requests/${proposed.id}/accept`, { operationId: randomUUID() })]);
    expect(results.map(item => item.status).sort((a,b)=>a-b)).toEqual([200,409]);
    const stored = (await admin.query('SELECT status,fee_per_session_minor FROM public.tutoring_requests WHERE id=$1', [proposed.id])).rows[0];
    expect(stored.fee_per_session_minor).toBe('210000');
    expect((await admin.query('SELECT id FROM public.lessons WHERE request_id=$1', [proposed.id])).rowCount).toBe(stored.status === 'accepted' ? 1 : 0);
    await api(otherTutor, 'post', `tutors/me/offerings/${proposed.offeringId}/archive`, {}).expect(404);
    await api(tutor, 'post', `tutors/me/offerings/${proposed.offeringId}/archive`, {}).expect(200);
    await api(tutor, 'post', `tutors/me/offerings/${proposed.offeringId}/archive`, {}).expect(200);
    publishedId = undefined;
    expect((await api(tutor, 'get', 'tutors/me/offerings').expect(200)).body.data.find((row: { id: string }) => row.id === proposed.offeringId).feePerSessionMinor).toBe('210000');
    await api(learner, 'post', 'requests', { operationId: randomUUID(), offeringId: proposed.offeringId,
      scheduleSlotIds: [proposed.slot.slotId], format: 'online' }).expect(404);
  });

  it('prevents two concurrent overlapping acceptances and leaves no partial losing booking', async () => {
    const published = await offering();
    const create = async (who: Actor) => resourceId((await api(who, 'post', 'requests', { operationId: randomUUID(), offeringId: published.id,
      scheduleSlotIds: [published.slotId], format: 'online' }).expect(201)).body);
    const ids = [await create(learner), await create(outsider)];
    const results = await Promise.all(ids.map(id => api(tutor, 'post', `requests/${id}/accept`, { operationId: randomUUID() })));
    // Consent alone cannot book either request. The funded candidates compete in the scheduling batch.
    expect(results.map(row => row.status)).toEqual([200,200]);
    const booked = async () => (await admin.query('SELECT request_id FROM public.lessons WHERE request_id=ANY($1::uuid[])', [ids])).rows;
    expect(await booked()).toEqual([]);
    const funding = await Promise.all(ids.map((id,i) => api(i === 0 ? learner : outsider,'post',`requests/${id}/fund`,{operationId:randomUUID()})));
    expect(funding.map(row => row.status)).toEqual([200,200]);
    await expect.poll(async () => (await booked()).length, { timeout: 25000 }).toBe(4);
    const winners = new Set((await booked()).map(row=>row.request_id));
    expect(winners.size).toBe(1);
    expect((await admin.query('SELECT id FROM public.confirmed_schedule_slots WHERE request_id=ANY($1::uuid[])', [ids])).rowCount).toBe(4);
    const loser = ids.find(id => !winners.has(id))!;
    expect((await admin.query('SELECT status,fee_per_session_minor FROM public.tutoring_requests WHERE id=$1', [loser])).rows)
      .toEqual([{ status: 'schedule_conflict', fee_per_session_minor: '210000' }]);
    expect((await admin.query('SELECT id FROM public.lessons WHERE request_id=$1', [loser])).rowCount).toBe(0);
    expect((await admin.query('SELECT id FROM public.confirmed_schedule_slots WHERE request_id=$1', [loser])).rowCount).toBe(0);
  });

  it('reads only active member text, hides deleted/system payloads and replays one message exactly once', async () => {
    const id = await conversation(); const operationId = randomUUID();
    await api(outsider, 'get', `conversations/${id}/messages`).expect(404);
    await api(outsider, 'post', `conversations/${id}/messages`, { operationId, text: 'Foreign message' }).expect(404);
    const input = { operationId, text: "Synthetic '); DROP TABLE public.users;--" };
    const messages = await Promise.all(Array.from({ length: 3 }, () => api(learner, 'post', `conversations/${id}/messages`, input).expect(201)));
    expect(messages[1].body).toEqual(messages[0].body); expect(messages[2].body).toEqual(messages[0].body);
    expect((await admin.query('SELECT id FROM public.messages WHERE conversation_id=$1', [id])).rowCount).toBe(1);
    await api(learner, 'post', `conversations/${id}/messages`, { ...input, text: 'Changed payload' }).expect(409);
    await admin.query("INSERT INTO public.messages(conversation_id,sender_id,type,body,deleted_at) VALUES($1,$2,'text','Deleted private text',now())", [id, tutor.userId]);
    await admin.query("INSERT INTO public.messages(conversation_id,sender_id,type,body) VALUES($1,$2,'system','Internal synthetic system event')", [id, tutor.userId]);
    await admin.query("INSERT INTO public.messages(conversation_id,sender_id,type,body) VALUES($1,$2,'custom_offer','Existing fixed-class invitation')", [id, tutor.userId]);
    const listed = await api(tutor, 'get', `conversations/${id}/messages`).expect(200);
    expect(listed.body.data).toHaveLength(2);
    expect(listed.body.data.find((row: { type: string }) => row.type === 'text').body).toBe(input.text);
    expect(listed.body.data.find((row: { type: string }) => row.type === 'custom_offer').body).toBe('Existing fixed-class invitation');
    for (const row of listed.body.data) for (const field of ['email','phone','storage_key','deleted_at']) expect(row).not.toHaveProperty(field);
    await admin.query('UPDATE public.conversation_participants SET left_at=now() WHERE conversation_id=$1 AND user_id=$2', [id, learner.userId]);
    await api(learner, 'post', `conversations/${id}/messages`, input).expect(404);
    await api(learner, 'get', `conversations/${id}/messages`).expect(404);
    expect((await api(learner, 'get', 'conversations').expect(200)).body.data.some((row: { id: string }) => row.id === id)).toBe(false);
    await admin.query('UPDATE public.conversations SET closed_at=now() WHERE id=$1', [id]);
    await api(tutor, 'post', `conversations/${id}/messages`, { operationId: randomUUID(), text: 'Closed thread' }).expect(409);
  });

  it('rolls message and receipt back when the conversation update fails, emitting only a safe error', async () => {
    const id = await conversation(); const operationId = randomUUID(); const constraint = `lifecycle_test_${randomUUID().replaceAll('-','')}`;
    await admin.query(`ALTER TABLE public.conversations ADD CONSTRAINT ${constraint} CHECK(id<>'${id}'::uuid OR last_message_at IS NULL) NOT VALID`);
    try {
      const response = await api(learner, 'post', `conversations/${id}/messages`, { operationId, text: 'Rollback message' }).expect(500);
      expect(response.body).toMatchObject({ code: 'INTERNAL_ERROR', message: 'Service temporarily unavailable' });
      for (const secret of ['Prisma','constraint','postgres','Rollback message']) expect(JSON.stringify(response.body)).not.toContain(secret);
      expect((await admin.query('SELECT id FROM public.messages WHERE conversation_id=$1', [id])).rowCount).toBe(0);
      expect((await admin.query('SELECT operation_id FROM public.core_api_mutation_receipts WHERE actor_user_id=$1 AND operation_id=$2', [learner.userId, operationId])).rowCount).toBe(0);
    } finally { await admin.query(`ALTER TABLE public.conversations DROP CONSTRAINT ${constraint}`); }
    await api(learner, 'post', `conversations/${id}/messages`, { operationId, text: 'Rollback message' }).expect(201);
  });

  it('allows only completed owned lesson review, handles concurrent replay and keeps moderation pending/private', async () => {
    const proposed = await direct();
    await api(tutor, 'post', `requests/${proposed.id}/accept`, { operationId: randomUUID() }).expect(200);
    await api(learner, 'post', `requests/${proposed.id}/fund`, {operationId:randomUUID()}).expect(200);
    await expect.poll(async () => (await admin.query('SELECT id FROM public.lessons WHERE request_id=$1', [proposed.id])).rowCount,{timeout:25000}).toBe(4);
    const lessonId = (await admin.query('SELECT id FROM public.lessons WHERE request_id=$1 ORDER BY starts_at', [proposed.id])).rows[0].id;
    const input = { operationId: randomUUID(), rating: 5, comment: 'Synthetic review' };
    await api(outsider, 'post', `lessons/${lessonId}/review`, input).expect(404);
    await api(tutor, 'post', `lessons/${lessonId}/review`, input).expect(403);
    await api(learner, 'post', `lessons/${lessonId}/review`, input).expect(409);
    // Completion/settlement policy is blocked; only test operator prepares this completed fixture.
    await admin.query("UPDATE public.lessons SET status='completed',completed_at=now() WHERE id=$1", [lessonId]);
    expect((await backend.query('SELECT * FROM tnm_private.lock_review_lesson($1)', [lessonId])).rows).toEqual([]);
    const client = await backend.connect();
    try {
      await client.query('BEGIN'); await client.query("SELECT set_config('tnm.actor_user_id',$1,true)", [outsider.userId]);
      expect((await client.query('SELECT * FROM tnm_private.lock_review_lesson($1)', [lessonId])).rows).toEqual([]);
      await client.query('ROLLBACK');
    } finally { client.release(); }
    const retries = await Promise.all(Array.from({ length: 3 }, () => api(learner, 'post', `lessons/${lessonId}/review`, input).expect(201)));
    expect(retries[1].body).toEqual(retries[0].body); expect(retries[2].body).toEqual(retries[0].body);
    expect(retries[0].body.moderation_status).toBe('pending');
    expect((await admin.query('SELECT id FROM public.lesson_reviews WHERE lesson_id=$1', [lessonId])).rowCount).toBe(1);
    await api(learner, 'post', `lessons/${lessonId}/review`, { ...input, rating: 4 }).expect(409);
    // Section 4.7 permits an update before settlement, with a new operation key.
    const update = { ...input, rating: 8, operationId: randomUUID() };
    const updated = await api(learner, 'post', `lessons/${lessonId}/review`, update).expect(201);
    expect(updated.body).toMatchObject({ id: retries[0].body.id, rating: 8, moderation_status: 'pending' });
    expect((await api(learner, 'post', `lessons/${lessonId}/review`, update).expect(201)).body).toEqual(updated.body);
    expect((await admin.query('SELECT id,rating FROM public.lesson_reviews WHERE lesson_id=$1', [lessonId])).rows)
      .toEqual([{ id: retries[0].body.id, rating: 8 }]);
    expect((await api(learner, 'get', `tutors/${tutor.tutorId}/reviews`).expect(200)).body.data).toEqual([]);
    expect((await api(tutor, 'get', 'tutors/me/reviews').expect(200)).body.data).toEqual([]);
  });

  it('acknowledges only owned notifications once and rejects client changes outside read state', async () => {
    const id = (await admin.query("INSERT INTO public.notifications(recipient_id,type,title,body) VALUES($1,'test','Synthetic notice','Synthetic body') RETURNING id", [learner.userId])).rows[0].id;
    await api(outsider, 'patch', `notifications/${id}/read`, {}).expect(404);
    await api(learner, 'patch', `notifications/${id}/read`, { recipient_id: outsider.userId }).expect(400);
    const first = await api(learner, 'patch', `notifications/${id}/read`, {}).expect(200);
    expect(first.body.read_at).not.toBeNull();
    expect((await api(learner, 'patch', `notifications/${id}/read`, {}).expect(200)).body).toEqual(first.body);
    expect((await api(learner, 'get', 'notifications?status=unread').expect(200)).body.data.some((row: { id: string }) => row.id === id)).toBe(false);
    await request(app.getHttpServer()).patch(`/api/notifications/${id}/read`).send({}).expect(401);
  });
});
