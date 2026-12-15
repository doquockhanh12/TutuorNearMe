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

describe.runIf(process.env.AUTH02_LOCAL_INTEGRATION === '1')('D-07 remediation on real GoTrue and restricted tnm_backend', () => {
  let app: INestApplication;
  let admin: Pool;
  let backend: Pool;
  let learner: Actor;
  let outsider: Actor;
  let tutor: Actor;
  let otherTutor: Actor;
  let disciplines: string[];
  let levels: string[];
  let math: string;
  let english: string;
  const base = process.env.AUTH02_TEST_SUPABASE_URL!;

  function id(body: Record<string, unknown>): string {
    if (typeof body.id !== 'string' || !isUUID(body.id)) throw new Error('Expected resource UUID');
    return body.id;
  }
  function api(who: Actor, method: 'get' | 'post' | 'put' | 'patch', path: string, body?: object) {
    const call = request(app.getHttpServer())[method](`/api/${path}`).set(v5Headers(who));
    return body === undefined ? call : call.send(body);
  }
  let phoneSequence = 10;
  async function actor(role: 'learner' | 'tutor'): Promise<Actor> {
    const email = `d07-${randomUUID()}@example.test`;
    const password = randomBytes(20).toString('hex');
    const created = await fetch(`${base}/auth/v1/admin/users`, {
      method: 'POST', headers: { Authorization: `Bearer ${process.env.AUTH02_TEST_ADMIN_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, email_confirm: true, phone: '+131255501' + phoneSequence++, phone_confirm: true }),
    });
    expect(created.status).toBe(200);
    const auth = await created.json();
    const userId = id((await admin.query(`INSERT INTO public.users(auth_user_id,role,full_name,display_name,email)
      VALUES($1,$2,'D07 synthetic','D07 synthetic',$3) RETURNING id`, [auth.id, role, email])).rows[0]);
    await admin.query(`INSERT INTO public.user_identity_documents(user_id,document_type,storage_key,
      document_number_ciphertext,document_number_hash,encryption_key_version,extracted_legal_name,extracted_date_of_birth,
      mime_type,size_bytes,sha256,verification_status,verification_method,verified_at)
      VALUES($1,'identity_card','test-only/d07',$2,$3,1,'D07 synthetic','1995-01-01',
      'image/png',1,$4,'verified','provider',now())`,
    [userId, Buffer.from('synthetic-test-ciphertext'), randomBytes(32), '0'.repeat(64)]);
    const tutorId = role === 'tutor' ? id((await admin.query(`INSERT INTO public.tutor_profiles(user_id,public_slug,
      moderation_status,session_minutes) VALUES($1,$2,'approved',45) RETURNING id`, [userId, `d07-${randomUUID()}`])).rows[0]) : undefined;
    await acceptRoleTerms(admin, userId, tutorId);
    await seedV5FundingFixture(admin, userId, role);
    const session = await loginV5Fixture({ app, admin, authUserId: auth.id, userId, email, password, role });
    return { userId, tutorId, ...session };
  }
  const timezone = 'Asia/Ho_Chi_Minh';
  type Weekly = { weekday: number; startsAt: string };
  type PublishedSlot = Weekly & { id: string };
  const weekly = (weekday: number, startsAt = '18:00'): Weekly => ({ weekday, startsAt });
  const calendar = Array.from({ length: 7 }, (_, i) => [weekly(i + 1, '08:00'), weekly(i + 1, '13:00'), weekly(i + 1)]).flat();
  const consent = () => ({ operationId: randomUUID(), paymentConsent: true });

  async function offering(disciplineId: string, fee: string, minutes: number, educationLevelIds: string[]) {
    const created = await api(tutor, 'post', 'tutors/me/offerings', {
      operationId: randomUUID(), disciplineId, title: minutes === 60 ? 'Mathematics foundations' : 'English communication',
      feePerSessionMinor: fee, sessionMinutes: minutes, formats: ['online'], educationLevelIds,
      schedule: { timezone, slots: calendar },
    }).expect(201);
    expect(created.body.status).toBe('active');
    return id(created.body);
  }

  async function slot(offeringId: string, selection: Weekly) {
    const detail = await api(tutor, 'get', `tutors/me/offerings/${offeringId}`).expect(200);
    const slots: PublishedSlot[] = detail.body.schedule.weeklySlots;
    expect(slots).toHaveLength(calendar.length);
    const item = slots.find(s => s.weekday === selection.weekday && s.startsAt === selection.startsAt);
    if (!item || !isUUID(item.id)) throw new Error('Missing weekly offering slot');
    return item.id;
  }

  async function propose(offeringId: string, selections: Weekly[], who = learner) {
    const scheduleSlotIds = await Promise.all(selections.map(s => slot(offeringId, s)));
    const input = { operationId: randomUUID(), offeringId, scheduleSlotIds, format: 'online' };
    const response = await api(who, 'post', 'requests', input).expect(201);
    return { id: id(response.body), input, body: response.body };
  }

  async function postClass(slots: Weekly[]) {
    const created = await api(learner, 'post', 'classes', {
      operationId: randomUUID(), disciplineId: disciplines[0], title: slots.length === 1 ? 'Evening study' : 'Weekly study group',
      learningGoal: 'Synthetic fixed learning goal', feePerSessionMinor: '175000',
      sessionMinutes: 45, format: 'online', educationLevelIds: [levels[0]], schedule: { timezone, slots },
    }).expect(201);
    const postId = id(created.body);
    expect((await admin.query('SELECT moderation_status FROM public.class_posts WHERE id=$1', [postId])).rows)
      .toEqual([{ moderation_status: 'approved' }]);
    return postId;
  }

  async function lessons(requestId: string) {
    return (await admin.query(`SELECT id, starts_at, ends_at, fee_per_session_minor::text AS fee,
      education_level_id, education_level_ids_snapshot FROM public.lessons WHERE request_id=$1 ORDER BY starts_at`, [requestId])).rows;
  }

  async function requestLevels(requestId: string) {
    return (await admin.query('SELECT education_level_id FROM public.request_levels WHERE request_id=$1 ORDER BY education_level_id', [requestId]))
      .rows.map(row => row.education_level_id);
  }

  async function schedule(requestId: string) {
    return (await admin.query('SELECT id,starts_at,ends_at FROM public.request_schedule_slots WHERE request_id=$1 ORDER BY starts_at', [requestId])).rows;
  }

  function verifySeries(rows: { starts_at: Date; ends_at: Date }[], selected: Weekly, minutes: number) {
    expect(rows).toHaveLength(4);
    for (let i = 0; i < 4; i++) {
      const local = new Date(rows[i].starts_at.getTime() + 7 * 3600000);
      expect(local.getUTCDay() || 7).toBe(selected.weekday);
      expect(local.toISOString().slice(11, 16)).toBe(selected.startsAt);
      expect(rows[i].ends_at.getTime() - rows[i].starts_at.getTime()).toBe(minutes * 60000);
      expect(rows[i].starts_at.getTime() - rows[0].starts_at.getTime()).toBe(i * 7 * 86400000);
    }
  }

  async function accept(requestId: string) {
    const input = { operationId: randomUUID() };
    const replies = await Promise.all([0, 1].map(() => api(tutor, 'post', `requests/${requestId}/accept`, input).expect(200)));
    expect(replies[1].body).toEqual(replies[0].body);
    expect(await lessons(requestId)).toEqual([]);
  }

  async function fund(requestId: string, who = learner) {
    const res = await api(who, 'post', `requests/${requestId}/fund`, { operationId: randomUUID() }).expect(200);
    expect(res.body).toMatchObject({ requestId, fundingStatus: 'reserved', currency: 'VND' });
    return res.body;
  }

  async function outcome(requestId: string) {
    const status = async () => (await admin.query('SELECT status FROM public.tutoring_requests WHERE id=$1', [requestId])).rows[0].status;
    await expect.poll(status, { timeout: 18000, intervals: [100, 250, 500] }).not.toBe('pending');
    return status();
  }

  async function booked(requestId: string, count = 4) {
    expect(await outcome(requestId)).toBe('accepted');
    const rows = await lessons(requestId);
    expect(rows).toHaveLength(count);
    const times = (items: typeof rows) => items.map(r => [r.starts_at, r.ends_at]);
    expect(times(rows)).toEqual(times(await schedule(requestId)));
    return rows;
  }

  async function noBooking(requestId: string) {
    expect(await lessons(requestId)).toEqual([]);
    expect((await admin.query('SELECT id FROM public.confirmed_schedule_slots WHERE request_id=$1', [requestId])).rows).toEqual([]);
  }

  beforeAll(async () => {
    const runtime = new URL(process.env.AUTH02_TEST_RUNTIME_DATABASE_URL!);
    const operator = new URL(process.env.AUTH02_TEST_DATABASE_URL!);
    if (runtime.hostname !== '127.0.0.1' || runtime.pathname !== '/auth02_test' || runtime.username !== 'tnm_backend'
      || runtime.hostname !== operator.hostname || runtime.port !== operator.port || runtime.pathname !== operator.pathname
      || new URL(base).hostname !== '127.0.0.1' || !process.env.AUTH02_TEST_RUN_ID?.startsWith('auth02-disposable-')) {
      throw new Error('Only the labelled disposable database is authorized');
    }
    admin = new Pool({ connectionString: operator.href }); backend = new Pool({ connectionString: runtime.href });
    expect((await admin.query('SELECT run_id FROM public.auth02_test_environment')).rows)
      .toEqual([{ run_id: process.env.AUTH02_TEST_RUN_ID }]);
    expect((await backend.query('SELECT current_user AS name,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user')).rows)
      .toEqual([{ name: 'tnm_backend', rolsuper: false, rolbypassrls: false }]);
    const config = new ConfigService({ DATABASE_URL: runtime.href, NODE_ENV: 'production', SUPABASE_URL: base, CHAT_V2_ENABLED: 'true',
      SUPABASE_PUBLISHABLE_KEY: 'local-test-public-key', AUTH_SESSION_REGISTRY_MODE: 'enforced',
      AUTH_SESSION_ADMISSION_READY: 'true', APP_ORIGIN: 'https://127.0.0.1:3000', FRONTEND_URL: 'https://127.0.0.1:3000',
      CSRF_HMAC_KEY: randomBytes(32).toString('base64url') });
    const module = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(ConfigService).useValue(config).compile();
    app = module.createNestApplication(); app.use(cookieParser()); const scope = new AuthScopeMiddleware(); app.use(scope.use.bind(scope)); app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })); await app.init();
    // Reset the previous suite's persistent admission counters before fixture logins.
    // The run marker and loopback database have already been verified above.
    await admin.query('DELETE FROM tnm_private.api_rate_limit_buckets');
    learner = await actor('learner'); outsider = await actor('learner'); tutor = await actor('tutor'); otherTutor = await actor('tutor');
    disciplines = (await admin.query("SELECT id FROM public.disciplines WHERE is_active AND level_scheme IN ('academic','mixed') ORDER BY id LIMIT 2"))
      .rows.map(row => row.id);
    levels = (await admin.query("SELECT id FROM public.education_levels WHERE is_active AND is_selectable AND code IN ('GRADE_6','GRADE_7') ORDER BY code"))
      .rows.map(row => row.id);
    expect(disciplines).toHaveLength(2); expect(levels).toHaveLength(2);
    math = await offering(disciplines[0], '150000', 60, [levels[0]]);
    english = await offering(disciplines[1], '200000', 120, levels);
  }, 60000);
  beforeEach(async () => { await admin.query('DELETE FROM tnm_private.api_rate_limit_buckets'); });
  afterAll(async () => { await app?.close(); await backend?.end(); await admin?.end(); });

  it('binds four weekly Math lessons only after tutor consent and learner funding and keeps the offering independent', async () => {
    const selection = weekly(1);
    const request = await propose(math, [selection]);
    expect(request.body.feePerSessionMinor).toBe('150000');
    verifySeries(await schedule(request.id), selection, 60);
    expect(await requestLevels(request.id)).toEqual([levels[0]]);
    await api(otherTutor, 'post', `requests/${request.id}/accept`, {operationId:randomUUID()}).expect(404);
    await api(outsider, 'get', `requests/${request.id}`).expect(404);
    await api(tutor, 'get', `requests/${request.id}`).expect(200);
    await accept(request.id);
    await api(outsider, 'post', `requests/${request.id}/fund`, {operationId:randomUUID()}).expect(404);
    expect(await fund(request.id)).toMatchObject({ amountMinor:'600000', sessionCount:4 });
    const rows = await booked(request.id);
    verifySeries(rows, selection, 60);
    for (const row of rows) expect(row).toMatchObject({ fee: '150000', education_level_id: levels[0], education_level_ids_snapshot: [levels[0]] });
    expect(await slot(math, selection)).toBe(request.input.scheduleSlotIds[0]);
    expect(await slot(english, selection)).not.toBe(request.input.scheduleSlotIds[0]);
  });

  it('rejects a weekly slot from another offering and applies each offering duration without client overrides', async () => {
    const selection = weekly(2);
    const foreign = await slot(math, selection);
    const input = { operationId: randomUUID(), offeringId: english, scheduleSlotIds: [foreign], format: 'online' };
    expect((await api(learner, 'post', 'requests', input).expect(409)).body.code).toBe('OFFERING_SCHEDULE_REQUIRED');
    await api(learner, 'post', 'requests', { ...input, operationId: randomUUID(), sessionMinutes: 15 }).expect(400);
    const request = await propose(english, [selection]);
    verifySeries(await schedule(request.id), selection, 120);
    await accept(request.id);
    expect(await fund(request.id)).toMatchObject({ amountMinor:'800000', sessionCount:4 });
    const rows = await booked(request.id);
    verifySeries(rows, selection, 120);
    for (const row of rows) {
      expect(row.education_level_id).toBeNull();
      expect(row.education_level_ids_snapshot.sort()).toEqual([...levels].sort());
    }
  });

  it('serializes conflicting funded weekly requests from independent offerings for one tutor', async () => {
    const requests = [await propose(math, [weekly(3)]), await propose(english, [weekly(3)], outsider)];
    for (const r of requests) await accept(r.id);
    await Promise.all([fund(requests[0].id), fund(requests[1].id, outsider)]);
    const statuses = await Promise.all(requests.map(r => outcome(r.id)));
    expect([...statuses].sort()).toEqual(['accepted','schedule_conflict']);
    await booked(requests[statuses.indexOf('accepted')].id);
    await noBooking(requests[statuses.indexOf('schedule_conflict')].id);
  });

  it('binds the four exact weekly sessions of a fixed-price invitation once and preserves the other offering', async () => {
    const selection = weekly(4);
    const selected = await slot(math, selection);
    const conversation = await api(learner, 'post', 'conversations', { operationId: randomUUID(), counterpartyUserId: tutor.userId }).expect(201);
    const invitation = await api(tutor, 'post', `conversations/${conversation.body.id}/invitations`, {
      operationId: randomUUID(), offeringId: math, scheduleSlotIds: [selected], format: 'online',
    }).expect(201);
    const proposed = (await admin.query('SELECT starts_at,ends_at FROM public.offer_session_slots WHERE offer_id=$1 ORDER BY starts_at', [invitation.body.offerId])).rows;
    verifySeries(proposed, selection, 60);
    const path = `commercial-offers/${invitation.body.offerId}/accept`;
    const input = consent();
    await api(learner, 'post', path, {operationId:randomUUID()}).expect(400);
    const accepted = (await api(learner,'post',path,input).expect(200)).body;
    const rows = await booked(accepted.requestId);
    expect(rows.map(r => ({starts_at:r.starts_at, ends_at:r.ends_at}))).toEqual(proposed);
    for (const row of rows) expect(row).toMatchObject({fee:'150000',education_level_ids_snapshot:[levels[0]]});
    expect((await api(learner,'post',path,input).expect(200)).body).toEqual(accepted);
    expect(await lessons(accepted.requestId)).toEqual(rows);
    expect(await slot(english, selection)).not.toBe(selected);
  });

  it('rejects the whole weekly request if another offering already occupies one proposed time', async () => {
    const winner = await propose(english,[weekly(5)]);
    await accept(winner.id);
    await fund(winner.id);
    const original = await booked(winner.id);
    const conflicting = await propose(math,[weekly(5,'13:00'),weekly(5)],outsider);
    expect(await schedule(conflicting.id)).toHaveLength(8);
    await accept(conflicting.id);
    await fund(conflicting.id,outsider);
    expect(await outcome(conflicting.id)).toBe('schedule_conflict');
    await noBooking(conflicting.id);
    expect(await lessons(winner.id)).toEqual(original);
  });

  it('rolls back the entire weekly batch on a real second-lesson constraint failure and retries exactly once', async () => {
    const request = await propose(math,[weekly(6),weekly(6,'13:00')]);
    await accept(request.id);
    const second = (await schedule(request.id))[1].starts_at.toISOString();
    const constraint = 'd07_rollback_' + randomUUID().replaceAll('-', '');
    await admin.query(`ALTER TABLE public.lessons ADD CONSTRAINT ${constraint}
      CHECK(request_id<>'${request.id}'::uuid OR starts_at<>'${second}'::timestamptz) NOT VALID`);
    const batch = async () => (await admin.query(`SELECT b.status,b.attempts,b.error_code FROM tnm_private.scheduling_batches b
      JOIN tnm_private.scheduling_candidates c ON b.id=c.batch_id WHERE c.request_id=$1`,[request.id])).rows[0];
    try {
      expect(await fund(request.id)).toMatchObject({amountMinor:'1200000', sessionCount:8});
      await expect.poll(batch,{timeout:10000,intervals:[50]}).toMatchObject({status:'queued',attempts:1,error_code:'SCHEDULING_RETRY_REQUIRED'});
      await noBooking(request.id);
    } finally {
      await admin.query(`ALTER TABLE public.lessons DROP CONSTRAINT ${constraint}`);
    }
    const rows = await booked(request.id,8);
    expect(await batch()).toMatchObject({status:'completed',attempts:2});
    expect(new Set(rows.map(row => row.id)).size).toBe(8);
  });

  it('applies without booking and binds the learner weekly 18:30 schedule, tuition and sole education level', async () => {
    const selection = weekly(7, '18:30');
    const post = await postClass([selection]);
    const path = `classes/${post}/applications`;
    await api(tutor,'post',path,{operationId:randomUUID(),offeringId:english}).expect(409);
    expect((await admin.query('SELECT id FROM public.class_applications WHERE class_post_id=$1',[post])).rows).toEqual([]);
    const input = {operationId:randomUUID(),offeringId:math};
    const applied = (await api(tutor,'post',path,input).expect(201)).body;
    expect(applied.feePerSessionMinor).toBe('175000');
    expect((await api(tutor,'post',path,input).expect(201)).body).toEqual(applied);
    expect((await admin.query('SELECT id FROM public.tutoring_requests WHERE class_post_id=$1',[post])).rows).toEqual([]);
    const acceptPath = path + '/' + applied.id + '/accept';
    await api(outsider,'post',acceptPath,consent()).expect(404);
    await api(learner,'post',acceptPath,{operationId:randomUUID()}).expect(400);
    const accepted = (await api(learner,'post',acceptPath,consent()).expect(200)).body;
    const rows = await booked(accepted.requestId);
    verifySeries(rows,selection,45);
    for (const row of rows) expect(row).toMatchObject({fee:'175000',education_level_id:levels[0],education_level_ids_snapshot:[levels[0]]});
    expect(await requestLevels(accepted.requestId)).toEqual([levels[0]]);
  });

  it('rolls back the full learner weekly class on conflict and preserves the prior confirmed lessons', async () => {
    const first = await propose(math,[weekly(2,'08:00')]);
    await accept(first.id);
    await fund(first.id);
    const original = await booked(first.id);
    const post = await postClass([weekly(2,'08:00'),weekly(3,'08:00')]);
    const path = `classes/${post}/applications`;
    const applied = (await api(tutor,'post',path,{operationId:randomUUID(),offeringId:math}).expect(201)).body;
    const accepted = (await api(learner,'post',path+'/'+applied.id+'/accept',consent()).expect(200)).body;
    expect(await schedule(accepted.requestId)).toHaveLength(8);
    expect(await outcome(accepted.requestId)).toBe('schedule_conflict');
    await noBooking(accepted.requestId);
    expect(await lessons(first.id)).toEqual(original);
  });

  it('keeps confirmed scheduling and grade snapshots immutable under the actual runtime role', async () => {
    const proposed = await propose(math, [weekly(1,'08:00')]);
    await accept(proposed.id);
    await fund(proposed.id);
    const baseline = await booked(proposed.id);
    const [lesson] = baseline; const connection = await backend.connect();
    try {
      for (const sql of [
        'UPDATE public.lessons SET starts_at=starts_at+interval \'1 minute\' WHERE id=$1',
        'UPDATE public.lessons SET education_level_ids_snapshot=ARRAY[]::uuid[] WHERE id=$1',
        'UPDATE public.lessons SET education_level_id=NULL WHERE id=$1',
      ]) {
        await connection.query('BEGIN'); await connection.query("SELECT set_config('tnm.actor_user_id',$1,true)", [tutor.userId]);
        await expect(connection.query(sql, [lesson.id])).rejects.toMatchObject({ code: '42501' });
        await connection.query('ROLLBACK');
      }
      await connection.query('BEGIN'); await connection.query("SELECT set_config('tnm.actor_user_id',$1,true)", [outsider.userId]);
      await expect(connection.query('INSERT INTO public.request_levels(request_id,education_level_id) VALUES($1,$2)', [proposed.id, levels[1]]))
        .rejects.toMatchObject({ code: '42501' });
    } finally { await connection.query('ROLLBACK'); connection.release(); }
    expect(await lessons(proposed.id)).toEqual(baseline); expect(await requestLevels(proposed.id)).toEqual([levels[0]]);
  });

  it('rejects arbitrary singular grades in multi-grade lessons and mismatched single grades at the database boundary', async () => {
    for (const selected of [
      { offeringId: english, disciplineId: disciplines[1], minutes: 120, fee: '200000', snapshot: levels, singular: levels[0] },
      { offeringId: math, disciplineId: disciplines[0], minutes: 60, fee: '150000', snapshot: [levels[0]], singular: levels[1] },
    ]) {
      const proposed = await propose(selected.offeringId, [weekly(4,'08:00')]);
      const connection = await admin.connect();
      try {
        await connection.query('BEGIN');
        // Exercise the installed snapshot trigger under the runtime role without fabricating
        // scheduler leases. Actual BIND, grants and concurrent bookings are covered above.
        const trigger = (await connection.query(`SELECT tgfoid::regprocedure::text AS fn FROM pg_trigger
          WHERE tgrelid='public.lessons'::regclass AND tgname='d07_lesson_levels' AND tgenabled='O'`)).rows;
        expect(trigger).toEqual([{fn:'tnm_private.d07_lesson_levels()'}]);
        await connection.query(`CREATE TEMP TABLE grade_probe(request_id uuid,education_level_id uuid,education_level_ids_snapshot uuid[]) ON COMMIT DROP;
          CREATE TRIGGER d07_lesson_levels BEFORE INSERT ON grade_probe FOR EACH ROW EXECUTE FUNCTION tnm_private.d07_lesson_levels();
          GRANT SELECT,INSERT ON grade_probe TO tnm_backend;
          SET LOCAL ROLE tnm_backend`);
        await connection.query("SELECT set_config('tnm.actor_user_id',$1,true)", [tutor.userId]);
        const insert = (grade:string|null) => connection.query(
          'INSERT INTO grade_probe VALUES($1,$2,$3) RETURNING education_level_id,education_level_ids_snapshot',
          [proposed.id,grade,[...selected.snapshot].sort()]);
        expect((await insert(null)).rows).toEqual([{
          education_level_id: selected.snapshot.length === 1 ? selected.snapshot[0] : null,
          education_level_ids_snapshot: [...selected.snapshot].sort(),
        }]);
        await expect(insert(selected.singular)).rejects.toMatchObject({
          code:'23514', message:selected.snapshot.length > 1
            ? 'Multiple request levels have no arbitrary singular level' : 'Singular lesson level differs from request',
        });
      } finally { await connection.query('ROLLBACK'); connection.release(); }
      expect(await lessons(proposed.id)).toEqual([]);
      expect((await admin.query('SELECT id FROM public.confirmed_schedule_slots WHERE request_id=$1', [proposed.id])).rows).toEqual([]);
      expect(await requestLevels(proposed.id)).toEqual([...selected.snapshot].sort());
    }
  });

  it('exercises owned offering draft read/edit/publish/archive HTTP contracts with exact tuition, formats and grade names', async () => {
    const created = await api(tutor, 'post', 'tutors/me/offerings', {
      operationId: randomUUID(), disciplineId: disciplines[0], title: 'D07 draft HTTP contract',
      description: 'Synthetic offering contract', feePerSessionMinor: '9007199254740993',
      sessionMinutes: 60, formats: ['online'], educationLevelIds: levels, status: 'draft', schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday: 5, startsAt: '10:00' }] },
    }).expect(201);
    const offeringId = id(created.body); const path = `tutors/me/offerings/${offeringId}`;
    const before = (await api(tutor, 'get', path).expect(200)).body;
    expect(before).toMatchObject({ id: offeringId, status: 'draft', feePerSessionMinor: '9007199254740993', currency: 'VND',
      title: 'D07 draft HTTP contract', description: 'Synthetic offering contract', session_minutes: 60 });
    expect(before.tutor_offering_formats).toEqual([{ format: 'online' }]);
    expect(before.tutor_offering_education_levels.map((level: { education_level_id: string }) => level.education_level_id).sort()).toEqual([...levels].sort());
    for (const level of before.tutor_offering_education_levels) expect(level.education_levels.name).toEqual(expect.any(String));
    await api(otherTutor, 'get', path).expect(404);
    await api(otherTutor, 'patch', path, { title: 'Foreign write' }).expect(404);
    await api(otherTutor, 'post', `${path}/publish`, {}).expect(404);
    await api(tutor, 'patch', path, { feePerSessionMinor: '1' }).expect(400);
    expect((await api(tutor, 'patch', path, { title: 'D07 edited HTTP contract', formats: ['in_person'], educationLevelIds: [levels[1]] }).expect(200)).body)
      .toEqual({ id: offeringId, status: 'draft' });
    const edited = (await api(tutor, 'get', path).expect(200)).body;
    expect(edited.title).toBe('D07 edited HTTP contract'); expect(edited.feePerSessionMinor).toBe('9007199254740993');
    expect(edited.tutor_offering_formats).toEqual([{ format: 'in_person' }]);
    expect(edited.tutor_offering_education_levels.map((level: { education_level_id: string }) => level.education_level_id)).toEqual([levels[1]]);
    expect((await api(tutor, 'post', `${path}/publish`, {}).expect(200)).body).toEqual({ id: offeringId, status: 'active', moderation_status: 'approved' });
    expect((await api(tutor, 'get', path).expect(200)).body).toMatchObject({ status: 'active', feePerSessionMinor: '9007199254740993' });
    await api(tutor, 'patch', path, { title: 'Published edit' }).expect(409);
    await api(otherTutor, 'post', `${path}/archive`, {}).expect(404);
    expect((await api(tutor, 'post', `${path}/archive`, {}).expect(200)).body).toEqual({ id: offeringId, status: 'archived' });
    expect((await api(tutor, 'get', path).expect(200)).body).toMatchObject({ status: 'archived', feePerSessionMinor: '9007199254740993' });
  });

  it('returns a nullable owned address object and paginated own applications with decimal tuition through HTTP', async () => {
    expect((await api(tutor, 'get', 'tutors/me/profile').expect(200)).body.user_addresses).toBeNull();
    await api(tutor, 'patch', 'tutors/me/profile', { addressLine: 'Synthetic D07 owned home address' }).expect(200);
    const profile = (await api(tutor, 'get', 'tutors/me/profile').expect(200)).body;
    expect(Array.isArray(profile.user_addresses)).toBe(false);
    expect(profile.user_addresses).toEqual({ id: profile.base_address_id, label: 'Home', address_line: 'Synthetic D07 owned home address' });
    const applications = (await api(tutor, 'get', 'tutors/me/applications?limit=20').expect(200)).body;
    expect(Array.isArray(applications.data)).toBe(true);
    expect(applications.meta).toEqual({ page: 1, limit: 20, hasMore: expect.any(Boolean) });
    for (const row of applications.data) {
      expect(id(row)).toEqual(expect.any(String)); expect(row.tutor_id).toBe(tutor.tutorId);
      expect(row.proposed_fee_minor).toMatch(/^[1-9]\d*$/); expect(row.currency).toBe('VND');
    }
    expect((await api(otherTutor, 'get', 'tutors/me/applications?limit=20').expect(200)).body.data).toEqual([]);
  });
});
