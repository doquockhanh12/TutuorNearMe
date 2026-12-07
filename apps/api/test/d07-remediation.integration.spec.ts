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

type Actor = { userId: string; token: string; tutorId?: string };
type Interval = { startsAt: string; endsAt: string };
type Available = Interval & { id: string };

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
  let nextDay = 180;
  const base = process.env.AUTH02_TEST_SUPABASE_URL!;

  function id(body: Record<string, unknown>): string {
    if (typeof body.id !== 'string' || !isUUID(body.id)) throw new Error('Expected resource UUID');
    return body.id;
  }
  function api(who: Actor, method: 'get' | 'post' | 'put' | 'patch', path: string, body?: object) {
    const call = request(app.getHttpServer())[method](`/api/${path}`).set('Authorization', `Bearer ${who.token}`);
    return body === undefined ? call : call.send(body);
  }
  async function actor(role: 'learner' | 'tutor'): Promise<Actor> {
    const email = `d07-${randomUUID()}@example.test`;
    const password = randomBytes(20).toString('hex');
    const created = await fetch(`${base}/auth/v1/admin/users`, {
      method: 'POST', headers: { Authorization: `Bearer ${process.env.AUTH02_TEST_ADMIN_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, email_confirm: true }),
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
    const login = await fetch(`${base}/auth/v1/token?grant_type=password`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
    });
    expect(login.status).toBe(200);
    const token = (await login.json()).access_token;
    if (typeof token !== 'string') throw new Error('Real provider did not return an access token');
    return { userId, tutorId, token };
  }
  function interval(minutes = 120): Interval {
    const start = new Date(); start.setUTCDate(start.getUTCDate() + nextDay++); start.setUTCHours(11, 0, 0, 0);
    return { startsAt: start.toISOString(), endsAt: new Date(start.getTime() + minutes * 60000).toISOString() };
  }
  function shift(time: string, minutes: number) { return new Date(new Date(time).getTime() + minutes * 60000).toISOString(); }
  function range(slot: Interval) { return { from: slot.startsAt, to: shift(slot.startsAt, 24 * 60) }; }
  async function publish(slots: Interval[]): Promise<Available[]> {
    const bounds = range(slots[0]);
    const current = await api(tutor, 'get', `tutors/me/availability?from=${bounds.from}&to=${bounds.to}`).expect(200);
    const saved = await api(tutor, 'put', 'tutors/me/availability', {
      ...bounds, expectedRevision: current.body.availability_revision, slots,
    }).expect(200);
    return slots.map(slot => {
      const match = saved.body.slots.find((row: { status: string; starts_at: string; ends_at: string }) =>
        row.status === 'available' && row.starts_at === slot.startsAt && row.ends_at === slot.endsAt);
      return { ...slot, id: id(match) };
    });
  }
  async function offering(disciplineId: string, fee: string, minutes: number, educationLevelIds: string[]) {
    return id((await api(tutor, 'post', 'tutors/me/offerings', {
      operationId: randomUUID(), disciplineId, title: `${minutes === 60 ? 'Math' : 'English'} D07 fixed class`,
      feePerSessionMinor: fee, sessionMinutes: minutes, formats: ['online'], educationLevelIds,
    }).expect(201)).body);
  }
  async function propose(offeringId: string, slots: Available[]) {
    const input = { operationId: randomUUID(), offeringId, availabilitySlotIds: slots.map(slot => slot.id), format: 'online' };
    return { input, body: (await api(learner, 'post', 'requests', input).expect(201)).body };
  }
  async function postClass(slots: Interval[], educationLevelIds = levels, fee = '175000') {
    const body = (await api(learner, 'post', 'classes', {
      operationId: randomUUID(), disciplineId: disciplines[0], title: 'D07 exact Learner sessions',
      learningGoal: 'Synthetic fixed learning goal', feePerSessionMinor: fee,
      sessionMinutes: (new Date(slots[0].endsAt).getTime() - new Date(slots[0].startsAt).getTime()) / 60000,
      format: 'online', educationLevelIds, slots,
    }).expect(201)).body;
    await admin.query("UPDATE public.class_posts SET moderation_status='approved' WHERE id=$1", [id(body)]);
    return body;
  }
  async function lessons(requestId: string) {
    return (await admin.query(`SELECT id,starts_at,ends_at,fee_per_session_minor::text AS fee,
      education_level_id,education_level_ids_snapshot FROM public.lessons WHERE request_id=$1 ORDER BY starts_at`, [requestId])).rows;
  }
  async function availability(slotIds: string[]) {
    return (await admin.query(`SELECT id,status,invalidated_at FROM public.tutor_availability_slots
      WHERE id=ANY($1::uuid[]) ORDER BY starts_at`, [slotIds])).rows;
  }
  async function requestLevels(requestId: string) {
    return (await admin.query('SELECT education_level_id FROM public.request_levels WHERE request_id=$1 ORDER BY education_level_id', [requestId]))
      .rows.map(row => row.education_level_id);
  }
  function warning(body: { availabilityWarnings?: unknown[] }, slot: Available) {
    expect(body.availabilityWarnings).toEqual(expect.arrayContaining([expect.objectContaining({
      slotId: slot.id, startsAt: slot.startsAt, endsAt: slot.endsAt,
      code: 'ENTIRE_AVAILABILITY_SLOT_INVALIDATED', message: expect.any(String),
    })]));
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
    app = module.createNestApplication(); app.use(cookieParser()); app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })); await app.init();
    learner = await actor('learner'); outsider = await actor('learner'); tutor = await actor('tutor'); otherTutor = await actor('tutor');
    disciplines = (await admin.query("SELECT id FROM public.disciplines WHERE is_active AND level_scheme IN ('academic','mixed') ORDER BY id LIMIT 2"))
      .rows.map(row => row.id);
    levels = (await admin.query('SELECT id FROM public.education_levels WHERE is_active AND is_selectable ORDER BY id LIMIT 2'))
      .rows.map(row => row.id);
    expect(disciplines).toHaveLength(2); expect(levels).toHaveLength(2);
    math = await offering(disciplines[0], '150000', 60, [levels[0]]);
    english = await offering(disciplines[1], '200000', 120, levels);
  }, 60000);
  beforeEach(async () => { await admin.query('DELETE FROM tnm_private.api_rate_limit_buckets'); });
  afterAll(async () => { await app?.close(); await backend?.end(); await admin?.end(); });

  it('books Math 18–19 from shared 18–20, invalidates the whole source and permits manual leftover re-add', async () => {
    const [slot] = await publish([interval()]);
    const proposed = await propose(math, [slot]);
    expect(proposed.body.feePerSessionMinor).toBe('150000');
    const schedule = (await admin.query('SELECT starts_at,ends_at,source_tutor_availability_slot_id FROM public.request_schedule_slots WHERE request_id=$1', [proposed.body.id])).rows[0];
    expect(schedule.starts_at.toISOString()).toBe(slot.startsAt);
    expect(schedule.ends_at.toISOString()).toBe(shift(slot.startsAt, 60));
    expect(schedule.source_tutor_availability_slot_id).toBe(slot.id);
    expect(await requestLevels(proposed.body.id)).toEqual([levels[0]]);
    await api(otherTutor, 'post', `requests/${proposed.body.id}/accept`, {}).expect(404);
    await api(outsider, 'get', `requests/${proposed.body.id}`).expect(404);
    const detail = await api(tutor, 'get', `requests/${proposed.body.id}`).expect(200);
    warning(detail.body, slot);
    const accepted = await Promise.all([api(tutor, 'post', `requests/${proposed.body.id}/accept`, {}).expect(200),
      api(tutor, 'post', `requests/${proposed.body.id}/accept`, {}).expect(200)]);
    expect(accepted[1].body).toEqual(accepted[0].body);
    const booked = await lessons(proposed.body.id);
    expect(booked).toHaveLength(1);
    expect(booked[0]).toMatchObject({ fee: '150000', education_level_id: levels[0], education_level_ids_snapshot: [levels[0]] });
    expect(booked[0].starts_at.toISOString()).toBe(slot.startsAt); expect(booked[0].ends_at.toISOString()).toBe(shift(slot.startsAt, 60));
    expect((await availability([slot.id]))[0]).toMatchObject({ status: 'invalidated', invalidated_at: expect.any(Date) });
    const bounds = range(slot);
    const remaining = (await api(tutor, 'get', `tutors/me/availability?from=${bounds.from}&to=${bounds.to}`).expect(200)).body.slots;
    expect(remaining.filter((row: { status: string }) => row.status === 'available')).toEqual([]);
    const [manual] = await publish([{ startsAt: shift(slot.startsAt, 60), endsAt: slot.endsAt }]);
    expect(manual.id).not.toBe(slot.id);
    expect(await lessons(proposed.body.id)).toEqual(booked);
    expect((await api(learner, 'post', 'requests', proposed.input).expect(201)).body).toEqual(proposed.body);
    expect((await api(tutor, 'post', `requests/${proposed.body.id}/accept`, {}).expect(200)).body).toEqual(accepted[0].body);
  });

  it('accepts individually chosen slot durations and rejects a slot too short for the selected offering', async () => {
    const [short] = await publish([interval(59)]);
    const input = { operationId: randomUUID(), offeringId: math, availabilitySlotIds: [short.id], format: 'online' };
    await api(learner, 'post', 'requests', input).expect(409);
    expect((await admin.query('SELECT operation_id FROM public.core_api_mutation_receipts WHERE operation_id=$1', [input.operationId])).rows).toEqual([]);
    expect((await availability([short.id]))[0].status).toBe('available');
    const [longer] = await publish([interval(137)]);
    const proposed = await propose(english, [longer]);
    await api(tutor, 'post', `requests/${proposed.body.id}/accept`, {}).expect(200);
    const booked = (await lessons(proposed.body.id))[0];
    expect(booked.fee).toBe('200000'); expect(booked.ends_at.toISOString()).toBe(shift(longer.startsAt, 120));
    expect(booked.education_level_id).toBeNull(); expect(booked.education_level_ids_snapshot.sort()).toEqual([...levels].sort());
  });

  it('serializes acceptance of different offerings against the same Tutor pool', async () => {
    const [slot] = await publish([interval()]);
    const a = await propose(math, [slot]); const b = await propose(english, [slot]);
    const responses = await Promise.all([api(tutor, 'post', `requests/${a.body.id}/accept`, {}), api(tutor, 'post', `requests/${b.body.id}/accept`, {})]);
    expect(responses.map(response => response.status).sort((a, b) => a - b)).toEqual([200, 409]);
    const winner = responses[0].status === 200 ? a : b; const loser = winner === a ? b : a;
    expect(await lessons(winner.body.id)).toHaveLength(1); expect(await lessons(loser.body.id)).toEqual([]);
    expect((await admin.query('SELECT status FROM public.tutoring_requests WHERE id=$1', [loser.body.id])).rows).toEqual([{ status: 'schedule_conflict' }]);
    expect((await availability([slot.id]))[0].status).toBe('invalidated');
    expect((await api(tutor, 'post', `requests/${winner.body.id}/accept`, {}).expect(200)).body.id).toBe(winner.body.id);
  });

  it('preserves the whole shared source slot when a fixed invitation uses a shorter offering duration', async () => {
    const [slot] = await publish([interval()]);
    const conversation = await api(learner, 'post', 'conversations', { operationId: randomUUID(), counterpartyUserId: tutor.userId }).expect(201);
    const invitation = await api(tutor, 'post', `conversations/${conversation.body.id}/invitations`, {
      operationId: randomUUID(), offeringId: math, availabilitySlotIds: [slot.id], format: 'online',
    }).expect(201);
    const effective = (await admin.query('SELECT starts_at,ends_at,source_tutor_availability_slot_id FROM public.offer_session_slots WHERE offer_id=$1', [invitation.body.offerId])).rows[0];
    expect(effective.starts_at.toISOString()).toBe(slot.startsAt); expect(effective.ends_at.toISOString()).toBe(shift(slot.startsAt, 60));
    expect(effective.source_tutor_availability_slot_id).toBe(slot.id);
    expect((await availability([slot.id]))[0].status).toBe('available');
    const accepted = await api(learner, 'post', `commercial-offers/${invitation.body.offerId}/accept`, {}).expect(200);
    const [booked] = await lessons(accepted.body.id);
    expect(booked.fee).toBe('150000'); expect(booked.ends_at.toISOString()).toBe(shift(slot.startsAt, 60));
    expect(booked.education_level_ids_snapshot).toEqual([levels[0]]);
    expect((await availability([slot.id]))[0].status).toBe('invalidated');
    expect((await api(learner, 'post', `commercial-offers/${invitation.body.offerId}/accept`, {}).expect(200)).body).toEqual(accepted.body);
    expect(await lessons(accepted.body.id)).toEqual([booked]);
  });

  it('rolls every earlier session back when a later selected session was consumed by another offering', async () => {
    const first = interval(); const second = { startsAt: shift(first.startsAt, 180), endsAt: shift(first.startsAt, 300) };
    const slots = await publish([first, second]);
    const multi = await propose(math, slots); const competing = await propose(english, [slots[1]]);
    await api(tutor, 'post', `requests/${competing.body.id}/accept`, {}).expect(200);
    const before = await lessons(competing.body.id);
    await api(tutor, 'post', `requests/${multi.body.id}/accept`, {}).expect(409);
    expect(await lessons(multi.body.id)).toEqual([]);
    expect((await admin.query('SELECT id FROM public.confirmed_schedule_slots WHERE request_id=$1', [multi.body.id])).rows).toEqual([]);
    expect((await availability(slots.map(slot => slot.id))).map(slot => slot.status)).toEqual(['available', 'invalidated']);
    expect((await admin.query('SELECT status FROM public.tutoring_requests WHERE id=$1', [multi.body.id])).rows).toEqual([{ status: 'schedule_conflict' }]);
    expect(await lessons(competing.body.id)).toEqual(before);
  });

  it('rolls snapshot insertion and both invalidations back after a real failure on the second lesson, then safely retries', async () => {
    const first = interval(); const second = { startsAt: shift(first.startsAt, 180), endsAt: shift(first.startsAt, 300) };
    const slots = await publish([first, second]); const proposed = await propose(math, slots);
    const constraint = `d07_rollback_${randomUUID().replaceAll('-', '')}`;
    await admin.query(`ALTER TABLE public.lessons ADD CONSTRAINT ${constraint}
      CHECK(request_id<>'${proposed.body.id}'::uuid OR starts_at<>'${second.startsAt}'::timestamptz) NOT VALID`);
    try {
      await api(tutor, 'post', `requests/${proposed.body.id}/accept`, {}).expect(409);
      expect(await lessons(proposed.body.id)).toEqual([]);
      expect((await admin.query('SELECT id FROM public.confirmed_schedule_slots WHERE request_id=$1', [proposed.body.id])).rows).toEqual([]);
      expect((await availability(slots.map(slot => slot.id))).map(slot => slot.status)).toEqual(['available', 'available']);
      expect((await admin.query('SELECT status FROM public.tutoring_requests WHERE id=$1', [proposed.body.id])).rows).toEqual([{ status: 'pending' }]);
    } finally { await admin.query(`ALTER TABLE public.lessons DROP CONSTRAINT ${constraint}`); }
    const accepted = await api(tutor, 'post', `requests/${proposed.body.id}/accept`, {}).expect(200);
    const booked = await lessons(proposed.body.id); expect(booked).toHaveLength(2);
    expect(booked.map(lesson => lesson.education_level_ids_snapshot)).toEqual([[levels[0]], [levels[0]]]);
    expect((await availability(slots.map(slot => slot.id))).map(slot => slot.status)).toEqual(['invalidated', 'invalidated']);
    expect((await api(tutor, 'post', `requests/${proposed.body.id}/accept`, {}).expect(200)).body).toEqual(accepted.body);
    expect(await lessons(proposed.body.id)).toEqual(booked);
  });

  it('applies without consumption to Learner 18:30–19:15 and accepts exact Learner tuition, times and all levels', async () => {
    const [slot] = await publish([interval()]);
    const exact = { startsAt: shift(slot.startsAt, 30), endsAt: shift(slot.startsAt, 75) };
    const post = await postClass([exact]);
    warning((await api(tutor, 'get', `classes/${post.id}`).expect(200)).body, slot);
    expect((await api(learner, 'get', `classes/${post.id}`).expect(200)).body.availabilityWarnings ?? []).toEqual([]);
    const incompatible = { operationId: randomUUID(), offeringId: math };
    await api(tutor, 'post', `classes/${post.id}/applications`, incompatible).expect(409);
    expect((await admin.query('SELECT id FROM public.class_applications WHERE class_post_id=$1', [post.id])).rows).toEqual([]);
    expect((await availability([slot.id]))[0].status).toBe('available');
    const compatibleMath = await offering(disciplines[0], '150000', 60, levels);
    const input = { operationId: randomUUID(), offeringId: compatibleMath };
    const applied = await api(tutor, 'post', `classes/${post.id}/applications`, input).expect(201);
    expect(applied.body.feePerSessionMinor).toBe('175000');
    warning(applied.body, slot);
    expect((await api(tutor, 'post', `classes/${post.id}/applications`, input).expect(201)).body).toEqual(applied.body);
    expect((await availability([slot.id]))[0].status).toBe('available');
    expect((await admin.query('SELECT id FROM public.lessons WHERE tutor_id=$1 AND starts_at=$2', [tutor.tutorId, exact.startsAt])).rows).toEqual([]);
    await api(outsider, 'post', `classes/${post.id}/applications/${applied.body.id}/accept`, {}).expect(404);
    const accepted = await api(learner, 'post', `classes/${post.id}/applications/${applied.body.id}/accept`, {}).expect(200);
    const booked = await lessons(accepted.body.id); expect(booked).toHaveLength(1);
    expect(booked[0].starts_at.toISOString()).toBe(exact.startsAt); expect(booked[0].ends_at.toISOString()).toBe(exact.endsAt);
    expect(booked[0].fee).toBe('175000'); expect(booked[0].education_level_id).toBeNull();
    expect(booked[0].education_level_ids_snapshot.sort()).toEqual([...levels].sort());
    expect(await requestLevels(accepted.body.id)).toEqual([...levels].sort());
    expect((await availability([slot.id]))[0].status).toBe('invalidated');
    expect((await api(learner, 'post', `classes/${post.id}/applications/${applied.body.id}/accept`, {}).expect(200)).body).toEqual(accepted.body);
    expect(await lessons(accepted.body.id)).toEqual(booked);
  });

  it('rolls a multi-session Learner acceptance back on a confirmed conflict without overwriting the earlier lesson', async () => {
    const first = interval(); const second = { startsAt: shift(first.startsAt, 180), endsAt: shift(first.startsAt, 300) };
    const slots = await publish([first, second]);
    const exact = slots.map(slot => ({ startsAt: shift(slot.startsAt, 30), endsAt: shift(slot.startsAt, 75) }));
    const post = await postClass(exact, [levels[0]]);
    const applied = await api(tutor, 'post', `classes/${post.id}/applications`, { operationId: randomUUID(), offeringId: math }).expect(201);
    const competing = await propose(english, [slots[1]]);
    await api(tutor, 'post', `requests/${competing.body.id}/accept`, {}).expect(200);
    const before = await lessons(competing.body.id);
    await api(learner, 'post', `classes/${post.id}/applications/${applied.body.id}/accept`, {}).expect(409);
    expect((await admin.query('SELECT id FROM public.tutoring_requests WHERE class_application_id=$1', [applied.body.id])).rows).toEqual([]);
    expect((await admin.query('SELECT status,selected_application_id FROM public.class_posts WHERE id=$1', [post.id])).rows)
      .toEqual([{ status: 'open', selected_application_id: null }]);
    expect((await admin.query('SELECT status FROM public.class_applications WHERE id=$1', [applied.body.id])).rows).toEqual([{ status: 'schedule_conflict' }]);
    expect((await availability(slots.map(slot => slot.id))).map(slot => slot.status)).toEqual(['available', 'invalidated']);
    expect(await lessons(competing.body.id)).toEqual(before);
  });

  it('keeps confirmed scheduling and grade snapshots immutable under the actual runtime role', async () => {
    const [slot] = await publish([interval()]); const proposed = await propose(math, [slot]);
    await api(tutor, 'post', `requests/${proposed.body.id}/accept`, {}).expect(200);
    const [lesson] = await lessons(proposed.body.id); const connection = await backend.connect();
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
      await expect(connection.query('INSERT INTO public.request_levels(request_id,education_level_id) VALUES($1,$2)', [proposed.body.id, levels[1]]))
        .rejects.toMatchObject({ code: '42501' });
    } finally { await connection.query('ROLLBACK'); connection.release(); }
    expect(await lessons(proposed.body.id)).toEqual([lesson]); expect(await requestLevels(proposed.body.id)).toEqual([levels[0]]);
  });

  it('rejects arbitrary singular grades in multi-grade lessons and mismatched single grades at the database boundary', async () => {
    for (const selected of [
      { offeringId: english, disciplineId: disciplines[1], minutes: 120, fee: '200000', snapshot: levels, singular: levels[0] },
      { offeringId: math, disciplineId: disciplines[0], minutes: 60, fee: '150000', snapshot: [levels[0]], singular: levels[1] },
    ]) {
      const [slot] = await publish([interval()]); const proposed = await propose(selected.offeringId, [slot]);
      const requestSlotId = id((await admin.query('SELECT id FROM public.request_schedule_slots WHERE request_id=$1', [proposed.body.id])).rows[0]);
      const endsAt = shift(slot.startsAt, selected.minutes); const connection = await backend.connect();
      try {
        await connection.query('BEGIN'); await connection.query("SELECT set_config('tnm.actor_user_id',$1,true)", [tutor.userId]);
        const confirmedId = id((await connection.query(`INSERT INTO public.confirmed_schedule_slots(request_id,tutor_id,
          learner_id,source_type,source_tutor_availability_slot_id,source_request_schedule_slot_id,starts_at,ends_at,session_minutes_snapshot)
          VALUES($1,$2,$3,'direct',$4,$5,$6,$7,$8) RETURNING id`,
        [proposed.body.id, tutor.tutorId, learner.userId, slot.id, requestSlotId, slot.startsAt, endsAt, selected.minutes])).rows[0]);
        await expect(connection.query(`INSERT INTO public.lessons(request_id,request_schedule_slot_id,confirmed_schedule_slot_id,
          tutor_id,learner_id,discipline_id,offering_id,starts_at,ends_at,format,fee_per_session_minor,currency,
          education_level_id,education_level_ids_snapshot)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'online',$10,'VND',$11,$12)`,
        [proposed.body.id, requestSlotId, confirmedId, tutor.tutorId, learner.userId, selected.disciplineId, selected.offeringId,
          slot.startsAt, endsAt, selected.fee, selected.singular, [...selected.snapshot].sort()])).rejects.toMatchObject({ code: '23514' });
      } finally { await connection.query('ROLLBACK'); connection.release(); }
      expect(await lessons(proposed.body.id)).toEqual([]);
      expect((await admin.query('SELECT id FROM public.confirmed_schedule_slots WHERE request_id=$1', [proposed.body.id])).rows).toEqual([]);
      expect((await availability([slot.id]))[0].status).toBe('available');
    }
  });

  it('exercises owned offering draft read/edit/publish/archive HTTP contracts with exact tuition, formats and grade names', async () => {
    const created = await api(tutor, 'post', 'tutors/me/offerings', {
      operationId: randomUUID(), disciplineId: disciplines[0], title: 'D07 draft HTTP contract',
      description: 'Synthetic offering contract', feePerSessionMinor: '9007199254740993',
      sessionMinutes: 60, formats: ['online'], educationLevelIds: levels, status: 'draft',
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
    expect((await api(tutor, 'post', `${path}/publish`, {}).expect(200)).body).toEqual({ id: offeringId, status: 'active' });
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
