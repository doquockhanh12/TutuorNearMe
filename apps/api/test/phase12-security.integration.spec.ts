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
const enabled = process.env.AUTH02_LOCAL_INTEGRATION === '1';

describe.runIf(enabled)('Phase 1–2 independent security through real GoTrue and tnm_backend', () => {
  let app: INestApplication;
  let admin: Pool;
  let backend: Pool;
  let learner: Actor;
  let outsider: Actor;
  let tutor: Actor;
  let otherTutor: Actor;
  let disciplineId: string;
  let day = 45;
  let pastDay = 45;
  const base = process.env.AUTH02_TEST_SUPABASE_URL!;

  function resourceId(body: Record<string, unknown>): string {
    if (typeof body.id !== 'string' || !isUUID(body.id)) throw new Error('Expected resource UUID');
    return body.id;
  }
  function api(who: Actor, method: 'get' | 'post' | 'patch', path: string, body?: object) {
    const call = request(app.getHttpServer())[method](`/api/${path}`).set('Authorization', `Bearer ${who.token}`);
    return body === undefined ? call : call.send(body);
  }
  async function actor(role: 'learner' | 'tutor', verified = true): Promise<Actor> {
    const email = `phase12-security-${randomUUID()}@example.test`;
    const password = randomBytes(20).toString('hex');
    const created = await fetch(`${base}/auth/v1/admin/users`, { method: 'POST',
      headers: { Authorization: `Bearer ${process.env.AUTH02_TEST_ADMIN_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, email_confirm: true }) });
    expect(created.status).toBe(200);
    const owner = await created.json();
    const userId = resourceId((await admin.query(`INSERT INTO public.users(auth_user_id,role,full_name,display_name,email)
      VALUES($1,$2,'Security synthetic','Security synthetic',$3) RETURNING id`, [owner.id, role, email])).rows[0]);
    if (verified) await admin.query(`INSERT INTO public.user_identity_documents(user_id,document_type,storage_key,
      document_number_ciphertext,document_number_hash,encryption_key_version,extracted_legal_name,extracted_date_of_birth,
      mime_type,size_bytes,sha256,verification_status,verification_method,verified_at)
      VALUES($1,'identity_card','test-only/phase12-security',$2,$3,1,'Security synthetic','1995-01-01',
      'image/png',1,$4,'verified','provider',now())`,
    [userId, Buffer.from('synthetic-test-ciphertext'), randomBytes(32), '0'.repeat(64)]);
    const tutorId = role === 'tutor' ? resourceId((await admin.query(`INSERT INTO public.tutor_profiles(user_id,public_slug,
      moderation_status,session_minutes) VALUES($1,$2,'approved',45) RETURNING id`, [userId, `phase12-${randomUUID()}`])).rows[0]) : undefined;
    const login = await fetch(`${base}/auth/v1/token?grant_type=password`, { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
    expect(login.status).toBe(200);
    const token = (await login.json()).access_token;
    if (typeof token !== 'string') throw new Error('Real provider did not return an access token');
    return { userId, tutorId, token };
  }
  async function slot() {
    const next = new Date(); next.setUTCDate(next.getUTCDate() + day++); next.setUTCHours(4, 0, 0, 0);
    const startsAt = next.toISOString(); const endsAt = new Date(next.getTime() + 45 * 60000).toISOString();
    const range = { from: startsAt, to: new Date(next.getTime() + 86400000).toISOString() };
    const current = await api(tutor, 'get', `tutors/me/availability?from=${range.from}&to=${range.to}`).expect(200);
    const saved = await request(app.getHttpServer()).put('/api/tutors/me/availability')
      .set('Authorization', `Bearer ${tutor.token}`).send({ ...range, expectedRevision: current.body.availability_revision,
        slots: [{ startsAt, endsAt }] }).expect(200);
    return { startsAt, endsAt, slotId: resourceId(saved.body.slots.find((item: { status: string }) => item.status === 'available')) };
  }
  async function offering() {
    return resourceId((await api(tutor, 'post', 'tutors/me/offerings', { operationId: randomUUID(), disciplineId,
      title: 'Security fixed-price class', feePerSessionMinor: '230000', sessionMinutes: 45, formats: ['online'] }).expect(201)).body);
  }
  async function start(classId?: string) {
    return resourceId((await api(learner, 'post', 'conversations', { operationId: randomUUID(),
      counterpartyUserId: tutor.userId, ...(classId ? { classId } : {}) }).expect(201)).body);
  }
  async function invitation() {
    const available = await slot(); const offeringId = await offering();
    return { operationId: randomUUID(), offeringId, availabilitySlotIds: [available.slotId], format: 'online' };
  }
  async function acceptedLesson(past = false, status = 'scheduled') {
    if (past) {
      const offeringId = await offering(); const client = await admin.connect();
      const endsAt = new Date(Date.now() - pastDay++ * 86400000); const startsAt = new Date(endsAt.getTime() - 45 * 60000);
      // Historical synthetic data satisfies the real booking/snapshot triggers; they stay enabled.
      try {
        await client.query('BEGIN');
        const availabilityId = resourceId((await client.query(`INSERT INTO public.tutor_availability_slots(tutor_id,starts_at,ends_at)
          VALUES($1,$2,$3) RETURNING id`, [tutor.tutorId, startsAt, endsAt])).rows[0]);
        const requestId = resourceId((await client.query(`INSERT INTO public.tutoring_requests(learner_id,tutor_id,source_type,
          offering_id,discipline_id,fee_per_session_minor,currency) VALUES($1,$2,'direct',$3,$4,230000,'VND') RETURNING id`,
        [learner.userId, tutor.tutorId, offeringId, disciplineId])).rows[0]);
        await client.query("INSERT INTO public.request_formats(request_id,format) VALUES($1,'online')", [requestId]);
        const requestSlotId = resourceId((await client.query(`INSERT INTO public.request_schedule_slots(request_id,
          starts_at,ends_at,source_tutor_availability_slot_id) VALUES($1,$2,$3,$4) RETURNING id`,
        [requestId, startsAt, endsAt, availabilityId])).rows[0]);
        const confirmedId = resourceId((await client.query(`INSERT INTO public.confirmed_schedule_slots(request_id,tutor_id,
          learner_id,source_type,source_tutor_availability_slot_id,source_request_schedule_slot_id,starts_at,ends_at,session_minutes_snapshot)
          VALUES($1,$2,$3,'direct',$4,$5,$6,$7,45) RETURNING id`,
        [requestId, tutor.tutorId, learner.userId, availabilityId, requestSlotId, startsAt, endsAt])).rows[0]);
        await client.query("UPDATE public.tutoring_requests SET status='accepted',accepted_at=now() WHERE id=$1", [requestId]);
        const id = resourceId((await client.query(`INSERT INTO public.lessons(request_id,request_schedule_slot_id,
          confirmed_schedule_slot_id,tutor_id,learner_id,discipline_id,offering_id,starts_at,ends_at,format,
          fee_per_session_minor,currency,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'online',230000,'VND',$10) RETURNING id`,
        [requestId, requestSlotId, confirmedId, tutor.tutorId, learner.userId, disciplineId, offeringId, startsAt, endsAt, status])).rows[0]);
        await client.query('COMMIT'); return id;
      } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
    }
    const available = await slot(); const offeringId = await offering();
    const proposed = await api(learner, 'post', 'requests', { operationId: randomUUID(), offeringId,
      availabilitySlotIds: [available.slotId], format: 'online' }).expect(201);
    await api(tutor, 'post', `requests/${proposed.body.id}/accept`, {}).expect(200);
    const existing = (await admin.query('SELECT id FROM public.lessons WHERE request_id=$1', [proposed.body.id])).rows[0];
    return resourceId(existing);
  }
  async function moneyCounts() {
    return (await admin.query(`SELECT (SELECT md5(coalesce(string_agg(to_jsonb(r)::text,'' ORDER BY id),'')) FROM public.ledger_entries r) AS ledger,
      (SELECT md5(coalesce(string_agg(to_jsonb(r)::text,'' ORDER BY id),'')) FROM public.ledger_transactions r) AS transactions,
      (SELECT md5(coalesce(string_agg(to_jsonb(r)::text,'' ORDER BY id),'')) FROM public.escrows r) AS escrows,
      (SELECT md5(coalesce(string_agg(to_jsonb(r)::text,'' ORDER BY id),'')) FROM public.escrow_allocations r) AS allocations`)).rows[0];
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
    disciplineId = (await admin.query('SELECT id FROM public.disciplines WHERE is_active ORDER BY id LIMIT 1')).rows[0].id;
  }, 60000);
  beforeEach(async () => { await admin.query('DELETE FROM tnm_private.api_rate_limit_buckets'); });
  afterAll(async () => { if (app) await app.close(); if (admin) await admin.end(); if (backend) await backend.end(); });

  it('reuses one participant-pair conversation across concurrent keys and exact replay, with scoped access', async () => {
    const input = { operationId: randomUUID(), counterpartyUserId: tutor.userId };
    const responses = await Promise.all([api(learner, 'post', 'conversations', input).expect(201),
      api(learner, 'post', 'conversations', { ...input, operationId: randomUUID() }).expect(201),
      api(tutor, 'post', 'conversations', { operationId: randomUUID(), counterpartyUserId: learner.userId }).expect(201)]);
    const id = resourceId(responses[0].body); expect(responses.every(item => item.body.id === id)).toBe(true);
    expect((await api(learner, 'post', 'conversations', input).expect(201)).body).toEqual(responses[0].body);
    expect((await admin.query('SELECT user_id FROM public.conversation_participants WHERE conversation_id=$1', [id])).rowCount).toBe(2);
    await api(outsider, 'get', `conversations/${id}/messages`).expect(404);
    await api(learner, 'post', 'conversations', { ...input, counterpartyUserId: otherTutor.userId }).expect(409);
    await api(learner, 'post', 'conversations', { operationId: randomUUID(), counterpartyUserId: learner.userId }).expect(403);
    await api(learner, 'post', 'conversations', { operationId: randomUUID(), counterpartyUserId: outsider.userId }).expect(404);
  });

  it('requires owned approved class context and cannot reuse it for another learner', async () => {
    const available = await slot();
    const posted = await api(learner, 'post', 'classes', { operationId: randomUUID(), disciplineId,
      title: 'Context-owned class', learningGoal: 'Synthetic context', feePerSessionMinor: '240000',
      sessionMinutes: 45, format: 'online', slots: [{ startsAt: available.startsAt, endsAt: available.endsAt }] }).expect(201);
    const classId = resourceId(posted.body);
    await api(learner, 'post', 'conversations', { operationId: randomUUID(), counterpartyUserId: tutor.userId, classId }).expect(404);
    await admin.query("UPDATE public.class_posts SET moderation_status='approved' WHERE id=$1", [classId]);
    const id = await start(classId);
    expect((await api(tutor, 'post', 'conversations', { operationId: randomUUID(), counterpartyUserId: learner.userId, classId }).expect(201)).body.id).toBe(id);
    await api(outsider, 'post', 'conversations', { operationId: randomUUID(), counterpartyUserId: tutor.userId, classId }).expect(404);
    const input = { operationId: randomUUID(), format: 'online' };
    await api(tutor, 'post', `conversations/${id}/invitations`, { ...input, availabilitySlotIds: [available.slotId] }).expect(400);
    const fixed = await api(tutor, 'post', `conversations/${id}/invitations`, input).expect(201);
    expect(fixed.body.feePerSessionMinor).toBe('240000');
    const accepted = await api(learner, 'post', `commercial-offers/${fixed.body.offerId}/accept`, {}).expect(200);
    const lesson = (await admin.query('SELECT fee_per_session_minor::text AS fee,starts_at,ends_at FROM public.lessons WHERE request_id=$1', [accepted.body.id])).rows[0];
    expect(lesson.fee).toBe('240000'); expect(lesson.starts_at.toISOString()).toBe(available.startsAt);
    expect(lesson.ends_at.toISOString()).toBe(available.endsAt);
  });

  it('creates one custom-offer message and fixed-price invitation atomically across duplicate requests, then accepts once', async () => {
    const id = await start(); const input = await invitation(); const before = await moneyCounts();
    const responses = await Promise.all(Array.from({ length: 3 }, () => api(tutor, 'post', `conversations/${id}/invitations`, input).expect(201)));
    expect(responses[1].body).toEqual(responses[0].body); expect(responses[2].body).toEqual(responses[0].body);
    const result = responses[0].body; expect(result.feePerSessionMinor).toBe('230000');
    expect((await admin.query('SELECT type,body FROM public.messages WHERE id=$1', [result.messageId])).rows)
      .toEqual([{ type: 'custom_offer', body: null }]);
    expect((await admin.query('SELECT id FROM public.commercial_offers WHERE source_message_id=$1', [result.messageId])).rowCount).toBe(1);
    await api(learner, 'post', `conversations/${id}/invitations`, input).expect(403);
    await api(otherTutor, 'post', `conversations/${id}/invitations`, { ...input, operationId: randomUUID() }).expect(404);
    await api(tutor, 'post', `conversations/${id}/invitations`, { ...input, feePerSessionMinor: '1' }).expect(400);
    await api(tutor, 'post', `conversations/${id}/invitations`, { ...input, format: 'in_person' }).expect(409);
    const transcript = await api(learner, 'get', `conversations/${id}/messages`).expect(200);
    expect(transcript.body.data.find((row: { id: string }) => row.id === result.messageId).invitation.fee_per_session_minor).toBe('230000');
    await api(outsider, 'post', `commercial-offers/${result.offerId}/accept`, {}).expect(404);
    const accepted = await Promise.all(Array.from({ length: 2 }, () => api(learner, 'post', `commercial-offers/${result.offerId}/accept`, {}).expect(200)));
    expect(accepted[1].body).toEqual(accepted[0].body);
    expect((await admin.query('SELECT fee_per_session_minor::text AS fee,status FROM public.lessons WHERE request_id=$1', [accepted[0].body.id])).rows)
      .toEqual([{ fee: '230000', status: 'scheduled' }]);
    expect(await moneyCounts()).toEqual(before);
  });

  it('rolls invitation message, offer, schedule and receipt back on a late database failure', async () => {
    const id = await start(); const input = await invitation();
    const previous = (await admin.query('SELECT last_message_at FROM public.conversations WHERE id=$1', [id])).rows[0].last_message_at;
    const messageCount = (await admin.query('SELECT count(*)::int AS n FROM public.messages WHERE conversation_id=$1', [id])).rows[0].n;
    const constraint = `phase12_rollback_${randomUUID().replaceAll('-', '')}`;
    await admin.query(`ALTER TABLE public.conversations ADD CONSTRAINT ${constraint} CHECK(id<>'${id}'::uuid OR last_message_at IS NOT DISTINCT FROM ${previous ? `'${previous.toISOString()}'::timestamptz` : 'NULL'}) NOT VALID`);
    try {
      await api(tutor, 'post', `conversations/${id}/invitations`, input).expect(500);
      expect((await admin.query('SELECT operation_id FROM public.core_api_mutation_receipts WHERE actor_user_id=$1 AND operation_id=$2', [tutor.userId, input.operationId])).rowCount).toBe(0);
      expect((await admin.query('SELECT id FROM public.commercial_offers WHERE conversation_id=$1 AND offering_id=$2', [id, input.offeringId])).rowCount).toBe(0);
      expect((await admin.query('SELECT count(*)::int AS n FROM public.messages WHERE conversation_id=$1', [id])).rows[0].n).toBe(messageCount);
    } finally { await admin.query(`ALTER TABLE public.conversations DROP CONSTRAINT ${constraint}`); }
    await api(tutor, 'post', `conversations/${id}/invitations`, input).expect(201);
  });

  it('declines or withdraws only owned pending invitations and races acceptance without partial booking', async () => {
    const id = await start();
    const created = async () => (await api(tutor, 'post', `conversations/${id}/invitations`, await invitation()).expect(201)).body.offerId;
    const rejected = await created();
    await api(outsider, 'post', `commercial-offers/${rejected}/reject`, {}).expect(404);
    await api(otherTutor, 'post', `commercial-offers/${rejected}/cancel`, {}).expect(404);
    await api(tutor, 'post', `commercial-offers/${rejected}/reject`, {}).expect(403);
    const first = await api(learner, 'post', `commercial-offers/${rejected}/reject`, {}).expect(200);
    expect(first.body.status).toBe('declined');
    expect((await api(learner, 'post', `commercial-offers/${rejected}/reject`, {}).expect(200)).body).toEqual(first.body);
    await api(learner, 'post', `commercial-offers/${rejected}/accept`, {}).expect(409);
    const withdrawn = await created();
    expect((await api(tutor, 'post', `commercial-offers/${withdrawn}/cancel`, {}).expect(200)).body.status).toBe('withdrawn');
    await api(tutor, 'post', `commercial-offers/${withdrawn}/cancel`, {}).expect(200);
    await api(learner, 'post', `commercial-offers/${withdrawn}/accept`, {}).expect(409);
    const raceId = await created();
    const race = await Promise.all([api(tutor, 'post', `commercial-offers/${raceId}/cancel`, {}),
      api(learner, 'post', `commercial-offers/${raceId}/accept`, {})]);
    expect(race.map(row => row.status).sort((a,b) => a-b)).toEqual([200,409]);
    const stored = (await admin.query('SELECT status,fee_per_session_minor::text AS fee FROM public.commercial_offers WHERE id=$1', [raceId])).rows[0];
    expect(stored.fee).toBe('230000');
    const lessons = await admin.query(`SELECT l.id FROM public.lessons l JOIN public.tutoring_requests r ON r.id=l.request_id
      WHERE r.commercial_offer_id=$1`, [raceId]);
    expect(lessons.rowCount).toBe(stored.status === 'accepted' ? 1 : 0);
  });

  it('keeps notes Tutor-private, scopes ownership, hashes payloads and replays without storing note contents in receipts', async () => {
    const id = await acceptedLesson(); const privateNote = `Private canary ${randomUUID()}`;
    expect((await api(tutor, 'get', `lessons/${id}/notes`).expect(200)).body).toMatchObject({ revision: '0', privateNote: '' });
    const input = { operationId: randomUUID(), privateNote, expectedRevision: '0' };
    const saved = await api(tutor, 'patch', `lessons/${id}/notes`, input).expect(200);
    expect(saved.body.revision).toBe('1'); expect(JSON.stringify(saved.body)).not.toContain(privateNote);
    expect((await api(tutor, 'patch', `lessons/${id}/notes`, input).expect(200)).body).toEqual(saved.body);
    expect((await api(tutor, 'get', `lessons/${id}/notes`).expect(200)).body.privateNote).toBe(privateNote);
    for (const who of [learner, outsider]) await api(who, 'get', `lessons/${id}/notes`).expect(403);
    await api(otherTutor, 'get', `lessons/${id}/notes`).expect(404);
    await api(otherTutor, 'patch', `lessons/${id}/notes`, input).expect(404);
    for (const who of [learner, tutor]) {
      const detail = await api(who, 'get', `lessons/${id}`).expect(200);
      expect(JSON.stringify(detail.body)).not.toContain(privateNote);
      expect(detail.body).not.toHaveProperty('lesson_learning_records');
    }
    const receipt = (await admin.query('SELECT response,payload_hash FROM public.core_api_mutation_receipts WHERE actor_user_id=$1 AND operation_id=$2', [tutor.userId, input.operationId])).rows[0];
    expect(JSON.stringify(receipt)).not.toContain(privateNote); expect(receipt.payload_hash).toMatch(/^[a-f0-9]{64}$/);
    await api(tutor, 'patch', `lessons/${id}/notes`, { ...input, privateNote: 'Different note' }).expect(409);
    await api(tutor, 'patch', `lessons/${id}/notes`, { ...input, operationId: randomUUID(), expectedRevision: '9223372036854775807' }).expect(400);
  });

  it('serializes private-note revisions and permits only one competing revision write', async () => {
    const id = await acceptedLesson();
    const responses = await Promise.all(['First private note', 'Second private note'].map(privateNote =>
      api(tutor, 'patch', `lessons/${id}/notes`, { operationId: randomUUID(), privateNote, expectedRevision: '0' })));
    expect(responses.map(row => row.status).sort((a,b) => a-b)).toEqual([200,409]);
    expect((await api(tutor, 'get', `lessons/${id}/notes`).expect(200)).body.revision).toBe('1');
  });

  it('uses database time and denies future, wrong-role, foreign and nonscheduled completion', async () => {
    const future = await acceptedLesson();
    await api(tutor, 'post', `lessons/${future}/complete`, { operationId: randomUUID() }).expect(409);
    await api(learner, 'post', `lessons/${future}/complete`, { operationId: randomUUID() }).expect(403);
    await api(otherTutor, 'post', `lessons/${future}/complete`, { operationId: randomUUID() }).expect(404);
    for (const state of ['cancelled', 'no_show', 'in_progress']) {
      const id = await acceptedLesson(true, state);
      await api(tutor, 'post', `lessons/${id}/complete`, { operationId: randomUUID() }).expect(409);
      expect((await admin.query('SELECT status,completed_at FROM public.lessons WHERE id=$1', [id])).rows)
        .toEqual([{ status: state, completed_at: null }]);
    }
  });

  it('completes after ends_at once under concurrent replay and preserves price, schedule and all money tables', async () => {
    const id = await acceptedLesson(true); const input = { operationId: randomUUID() }; const before = await moneyCounts();
    const snapshot = (await admin.query('SELECT fee_per_session_minor,currency,starts_at,ends_at FROM public.lessons WHERE id=$1', [id])).rows[0];
    const results = await Promise.all([input, input, input, { operationId: randomUUID() }]
      .map(body => api(tutor, 'post', `lessons/${id}/complete`, body).expect(200)));
    expect(results[1].body).toEqual(results[0].body); expect(results[2].body).toEqual(results[0].body);
    expect(results[3].body).toEqual(results[0].body);
    expect(results[0].body).toMatchObject({ id, status: 'completed', feePerSessionMinor: '230000' });
    expect((await api(tutor, 'post', `lessons/${id}/complete`, { operationId: randomUUID() }).expect(200)).body).toEqual(results[0].body);
    const stored = (await admin.query('SELECT fee_per_session_minor,currency,starts_at,ends_at,completed_at,status FROM public.lessons WHERE id=$1', [id])).rows[0];
    expect(stored).toMatchObject(snapshot); expect(stored.status).toBe('completed');
    expect(stored.completed_at.getTime()).toBeGreaterThan(stored.ends_at.getTime()); expect(await moneyCounts()).toEqual(before);
    await api(tutor, 'post', `lessons/${id}/complete`, { ...input, feePerSessionMinor: '1' }).expect(400);
  });

  it('rolls completion back if receipt persistence fails and safely retries the original key', async () => {
    const id = await acceptedLesson(true); const operationId = randomUUID();
    const constraint = `phase12_receipt_${randomUUID().replaceAll('-', '')}`;
    await admin.query(`ALTER TABLE public.core_api_mutation_receipts ADD CONSTRAINT ${constraint} CHECK(operation_id<>'${operationId}'::uuid) NOT VALID`);
    try {
      await api(tutor, 'post', `lessons/${id}/complete`, { operationId }).expect(500);
      expect((await admin.query('SELECT status,completed_at FROM public.lessons WHERE id=$1', [id])).rows)
        .toEqual([{ status: 'scheduled', completed_at: null }]);
    } finally { await admin.query(`ALTER TABLE public.core_api_mutation_receipts DROP CONSTRAINT ${constraint}`); }
    await api(tutor, 'post', `lessons/${id}/complete`, { operationId }).expect(200);
  });

  it('enforces actual owner RLS and minimum grants for private notes, pair creation and lesson completion', async () => {
    const id = await acceptedLesson(true); const futureId = await acceptedLesson();
    await api(tutor, 'patch', `lessons/${id}/notes`, { operationId: randomUUID(), privateNote: 'RLS private', expectedRevision: '0' }).expect(200);
    // Exercise the actual Data API database roles, independent of API projections.
    const browser = await admin.connect();
    try {
      for (const role of ['anon', 'authenticated']) {
        expect((await browser.query(`SELECT has_column_privilege($1,
          'public.lesson_learning_records','tutor_notes','SELECT') AS allowed`, [role])).rows)
          .toEqual([{ allowed: false }]);
        await browser.query('BEGIN');
        await browser.query(role === 'anon' ? 'SET LOCAL ROLE anon' : 'SET LOCAL ROLE authenticated');
        await browser.query("SELECT set_config('tnm.actor_user_id',$1,true)", [learner.userId]);
        await expect(browser.query('SELECT tutor_notes FROM public.lesson_learning_records WHERE lesson_id=$1', [id]))
          .rejects.toMatchObject({ code: '42501' });
        await browser.query('ROLLBACK');
      }
      // The existing trusted server-side service role remains privileged.
      expect((await browser.query(`SELECT has_column_privilege('service_role',
        'public.lesson_learning_records','tutor_notes','SELECT') AS allowed`)).rows)
        .toEqual([{ allowed: true }]);
    } finally { await browser.query('ROLLBACK'); browser.release(); }
    expect((await backend.query('SELECT tutor_notes FROM public.lesson_learning_records WHERE lesson_id=$1', [id])).rows).toEqual([]);
    expect((await backend.query("UPDATE public.lessons SET status='completed',completed_at=now() WHERE id=$1 RETURNING id", [id])).rowCount).toBe(0);
    for (const sql of ['UPDATE public.lessons SET fee_per_session_minor=1', 'UPDATE public.lessons SET starts_at=now()',
      'UPDATE public.lesson_learning_records SET progress_summary=\'disclose\'', 'SELECT homework_instructions FROM public.lesson_learning_records',
      'DELETE FROM public.lesson_learning_records',
      'UPDATE public.conversations SET tutor_user_id=learner_user_id', 'UPDATE public.users SET identity_verification_status=\'verified\'']) {
      await expect(backend.query(sql)).rejects.toMatchObject({ code: '42501' });
    }
    const client = await backend.connect();
    try {
      for (const who of [learner, otherTutor]) {
        await client.query('BEGIN'); await client.query("SELECT set_config('tnm.actor_user_id',$1,true)", [who.userId]);
        expect((await client.query('SELECT tutor_notes FROM public.lesson_learning_records WHERE lesson_id=$1', [id])).rows).toEqual([]);
        expect((await client.query("UPDATE public.lessons SET status='completed',completed_at=now() WHERE id=$1 RETURNING id", [id])).rowCount).toBe(0);
        await client.query('ROLLBACK');
      }
      await client.query('BEGIN'); await client.query("SELECT set_config('tnm.actor_user_id',$1,true)", [outsider.userId]);
      await expect(client.query(`INSERT INTO public.conversations(kind,tutor_user_id,learner_user_id)
        VALUES('tutoring',$1,$2)`, [tutor.userId, learner.userId])).rejects.toMatchObject({ code: '42501' });
      await client.query('ROLLBACK');
      await client.query('BEGIN'); await client.query("SELECT set_config('tnm.actor_user_id',$1,true)", [tutor.userId]);
      await expect(client.query("UPDATE public.lessons SET status='completed',completed_at='2000-01-01' WHERE id=$1", [futureId]))
        .rejects.toMatchObject({ code: '23514' });
      await client.query('ROLLBACK');
      await client.query('BEGIN'); await client.query("SELECT set_config('tnm.actor_user_id',$1,true)", [tutor.userId]);
      expect((await client.query('SELECT tutor_notes FROM public.lesson_learning_records WHERE lesson_id=$1', [id])).rows)
        .toEqual([{ tutor_notes: 'RLS private' }]);
      await expect(client.query(`UPDATE public.lesson_learning_records SET tutor_notes='Skip revision',note_revision=9
        WHERE lesson_id=$1`, [id])).rejects.toMatchObject({ code: '23514' });
      await client.query('ROLLBACK');
    } finally { await client.query('ROLLBACK'); client.release(); }
  });

  it('gates relationship creation by real identity and independent Tutor approval without accepting client verification', async () => {
    const unverifiedLearner = await actor('learner', false); const unverifiedTutor = await actor('tutor', false);
    await api(unverifiedLearner, 'post', 'conversations', { operationId: randomUUID(), counterpartyUserId: tutor.userId }).expect(403);
    await api(unverifiedTutor, 'post', 'conversations', { operationId: randomUUID(), counterpartyUserId: learner.userId }).expect(403);
    await admin.query("UPDATE public.tutor_profiles SET moderation_status='pending' WHERE id=$1", [otherTutor.tutorId]);
    try {
      await api(learner, 'post', 'conversations', { operationId: randomUUID(), counterpartyUserId: otherTutor.userId }).expect(409);
    } finally { await admin.query("UPDATE public.tutor_profiles SET moderation_status='approved' WHERE id=$1", [otherTutor.tutorId]); }
    const id = await acceptedLesson();
    await api(unverifiedTutor, 'patch', `lessons/${id}/notes`, { operationId: randomUUID(), expectedRevision: '0', privateNote: 'Forbidden' }).expect(403);
    await api(unverifiedTutor, 'post', `lessons/${id}/complete`, { operationId: randomUUID() }).expect(403);
  });

  it('rolls private-note mutation back on receipt failure and retries without incrementing twice', async () => {
    const id = await acceptedLesson(); const input = { operationId: randomUUID(), expectedRevision: '0', privateNote: 'Rollback private note' };
    const constraint = `phase12_note_receipt_${randomUUID().replaceAll('-', '')}`;
    await admin.query(`ALTER TABLE public.core_api_mutation_receipts ADD CONSTRAINT ${constraint} CHECK(operation_id<>'${input.operationId}'::uuid) NOT VALID`);
    try {
      await api(tutor, 'patch', `lessons/${id}/notes`, input).expect(500);
      expect((await api(tutor, 'get', `lessons/${id}/notes`).expect(200)).body).toMatchObject({ revision: '0', privateNote: '' });
    } finally { await admin.query(`ALTER TABLE public.core_api_mutation_receipts DROP CONSTRAINT ${constraint}`); }
    expect((await api(tutor, 'patch', `lessons/${id}/notes`, input).expect(200)).body.revision).toBe('1');
  });

  it('rejects missing authentication and unknown financial, note-disclosure and identity fields at the boundary', async () => {
    const id = await acceptedLesson();
    await request(app.getHttpServer()).post(`/api/lessons/${id}/complete`).send({ operationId: randomUUID() }).expect(401);
    await api(tutor, 'patch', `lessons/${id}/notes`, { operationId: randomUUID(), privateNote: 'Private', expectedRevision: '0', learnerVisible: true }).expect(400);
    await api(learner, 'post', 'conversations', { operationId: randomUUID(), counterpartyUserId: tutor.userId, role: 'admin' }).expect(400);
    await api(tutor, 'post', `lessons/${id}/complete?settle=true`, { operationId: randomUUID() }).expect(400);
  });
});
