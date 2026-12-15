import { loginV5Fixture, v5Headers, type V5FixtureSession } from './v5-session-fixture.js';
import { acceptRoleTerms } from './v5-class-fixture.js';
import { seedV5FundingFixture } from './v5-funding-fixture.js';
import { withDisposableDatabaseTime } from './v5-test-clock.js';
import { withMutationReceipt } from '../src/common/mutation-receipt.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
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
import { AuthScopeMiddleware } from '../src/auth/auth-scope.js';

type Actor = V5FixtureSession & { userId: string; tutorId?: string };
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
  let educationLevelId: string;
  let sharedOffering: string | undefined;
  let slotCursor = 0;
  let phoneSequence = 50;
  const base = process.env.AUTH02_TEST_SUPABASE_URL!;

  function resourceId(body: Record<string, unknown>): string {
    if (typeof body.id !== 'string' || !isUUID(body.id)) throw new Error('Expected resource UUID');
    return body.id;
  }
  function api(who: Actor, method: 'get' | 'post' | 'patch', path: string, body?: object) {
    const call = request(app.getHttpServer())[method](`/api/${path}`).set(v5Headers(who));
    return body === undefined ? call : call.send(body);
  }
  const consent = () => ({ operationId: randomUUID(), paymentConsent: true });
  async function actor(role: 'learner' | 'tutor', verified = true): Promise<Actor> {
    const email = `phase12-security-${randomUUID()}@example.test`;
    const password = randomBytes(20).toString('hex');
    if (phoneSequence > 69) throw new Error('Synthetic Phase12 phone fixture range exhausted');
    const phone = `+120255501${phoneSequence++}`;
    const created = await fetch(`${base}/auth/v1/admin/users`, { method: 'POST',
      headers: { Authorization: `Bearer ${process.env.AUTH02_TEST_ADMIN_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, email_confirm: true, phone, phone_confirm: true }) });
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
    await acceptRoleTerms(admin, userId, tutorId);
    if (verified) await seedV5FundingFixture(admin, userId, role);
    const session = await loginV5Fixture({ app, admin, authUserId: owner.id, userId, email, password, role });
    return { userId, tutorId, ...session };
  }
  async function offering() {
    if (sharedOffering) return sharedOffering;
    const slots = Array.from({ length: 14 }, (_, n) => ({
      weekday: (n % 7) + 1, startsAt: `${String(6 + Math.floor(n / 7)).padStart(2, '0')}:00`,
    }));
    const created = await api(tutor, 'post', 'tutors/me/offerings', { operationId: randomUUID(), disciplineId,
      title: 'Security fixed-price class', feePerSessionMinor: '230000', sessionMinutes: 45,
      formats: ['online'], educationLevelIds: [educationLevelId],
      schedule: { timezone: 'Asia/Ho_Chi_Minh', slots } }).expect(201);
    expect(created.body.status).toBe('active');
    sharedOffering = resourceId(created.body);
    return sharedOffering;
  }
  async function offeringSlot(offeringId: string) {
    const detail = await api(tutor, 'get', `tutors/me/offerings/${offeringId}`).expect(200);
    expect(detail.body.schedule.weeklySlots).toHaveLength(14);
    const slot = detail.body.schedule.weeklySlots[slotCursor++];
    if (!slot) throw new Error('Synthetic weekly offering slots exhausted');
    return resourceId(slot);
  }
  async function start(classId?: string) {
    return resourceId((await api(learner, 'post', 'conversations', { operationId: randomUUID(),
      counterpartyUserId: tutor.userId, ...(classId ? { classId } : {}) }).expect(201)).body);
  }
  async function invitation() {
    const offeringId = await offering();
    return { operationId: randomUUID(), offeringId, scheduleSlotIds: [await offeringSlot(offeringId)], format: 'online' };
  }
  async function booked(requestId: string) {
    const deadline = Date.now() + 25000;
    let count = 0;
    while (Date.now() < deadline) {
      count = Number((await admin.query('SELECT count(*)::int AS n FROM public.lessons WHERE request_id=$1', [requestId])).rows[0].n);
      if (count === 4) break;
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    if (count !== 4) throw new Error(`Expected four scheduled lessons; found ${count}`);
    return (await admin.query('SELECT id,fee_per_session_minor::text AS fee,status,starts_at,ends_at FROM public.lessons WHERE request_id=$1 ORDER BY starts_at', [requestId])).rows;
  }
  async function acceptedLesson() {
    const offeringId = await offering();
    const proposed = await api(learner, 'post', 'requests', { operationId: randomUUID(), offeringId,
      scheduleSlotIds: [await offeringSlot(offeringId)], format: 'online' }).expect(201);
    await api(tutor, 'post', `requests/${proposed.body.id}/accept`, { operationId: randomUUID() }).expect(200);
    expect((await admin.query('SELECT id FROM public.lessons WHERE request_id=$1', [proposed.body.id])).rowCount).toBe(0);
    await api(learner, 'post', `requests/${proposed.body.id}/fund`, { operationId: randomUUID() }).expect(200);
    return resourceId((await booked(proposed.body.id))[0]);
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
    app = module.createNestApplication(); app.use(cookieParser());
    const scope = new AuthScopeMiddleware(); app.use(scope.use.bind(scope));
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })); await app.init();
    // Reset the previous suite's persistent admission counters before fixture logins.
    // The run marker and loopback database have already been verified above.
    await admin.query('DELETE FROM tnm_private.api_rate_limit_buckets');
    learner = await actor('learner'); outsider = await actor('learner'); tutor = await actor('tutor'); otherTutor = await actor('tutor');
    disciplineId = (await admin.query("SELECT id FROM public.disciplines WHERE is_active AND level_scheme IN ('academic','mixed') ORDER BY id LIMIT 1")).rows[0].id;
    educationLevelId = (await admin.query("SELECT id FROM public.education_levels WHERE code='GRADE_6' AND is_active AND is_selectable")).rows[0].id;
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
    const base = { disciplineId, learningGoal: 'Synthetic context', feePerSessionMinor: '240000',
      sessionMinutes: 45, format: 'online', educationLevelIds: [educationLevelId],
      schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday: 2, startsAt: '11:00' }] } };
    const pending = await api(learner, 'post', 'classes', { ...base, operationId: randomUUID(),
      title: 'Liên hệ qua Zalo để học' }).expect(201);
    expect(pending.body.moderation_status).toBe('pending');
    await api(learner, 'post', 'conversations', { operationId: randomUUID(), counterpartyUserId: tutor.userId, classId: pending.body.id }).expect(404);
    const posted = await api(learner, 'post', 'classes', { ...base, operationId: randomUUID(), title: 'Context-owned class' }).expect(201);
    expect(posted.body.moderation_status).toBe('approved');
    const classId = resourceId(posted.body);
    const id = await start(classId);
    expect((await api(tutor, 'post', 'conversations', { operationId: randomUUID(), counterpartyUserId: learner.userId, classId }).expect(201)).body.id).toBe(id);
    await api(outsider, 'post', 'conversations', { operationId: randomUUID(), counterpartyUserId: tutor.userId, classId }).expect(404);
    await offering(); // Matching active expertise is required before sending an invitation.
    const input = { operationId: randomUUID(), format: 'online' };
    await api(tutor, 'post', `conversations/${id}/invitations`, { ...input, scheduleSlotIds: [randomUUID()] }).expect(400);
    const fixed = await api(tutor, 'post', `conversations/${id}/invitations`, input).expect(201);
    expect(fixed.body.feePerSessionMinor).toBe('240000');
    const proposed = (await admin.query('SELECT starts_at,ends_at FROM public.offer_session_slots WHERE offer_id=$1 ORDER BY starts_at', [fixed.body.offerId])).rows;
    expect(proposed).toHaveLength(4);
    const accepted = await api(learner, 'post', `commercial-offers/${fixed.body.offerId}/accept`, consent()).expect(200);
    const lessons = await booked(accepted.body.requestId);
    expect(lessons.map(row => row.fee)).toEqual(Array(4).fill('240000'));
    expect(lessons.map(row => [row.starts_at, row.ends_at])).toEqual(proposed.map(row => [row.starts_at, row.ends_at]));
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
    await api(tutor, 'post', `conversations/${id}/invitations`, { ...input, operationId: randomUUID(), format: 'in_person' }).expect(400);
    const transcript = await api(learner, 'get', `conversations/${id}/messages`).expect(200);
    expect(transcript.body.data.find((row: { id: string }) => row.id === result.messageId).invitation.fee_per_session_minor).toBe('230000');
    await api(outsider, 'post', `commercial-offers/${result.offerId}/accept`, consent()).expect(404);
    const acceptInput = consent();
    const accepted = await Promise.all(Array.from({ length: 2 }, () => api(learner, 'post', `commercial-offers/${result.offerId}/accept`, acceptInput).expect(200)));
    expect(accepted[1].body).toEqual(accepted[0].body);
    const lessons = await booked(accepted[0].body.requestId);
    expect(lessons.map(row => ({ fee: row.fee, status: row.status }))).toEqual(Array(4).fill({ fee: '230000', status: 'scheduled' }));
    const after = await moneyCounts(); expect(after).not.toEqual(before);
    expect((await api(learner, 'post', `commercial-offers/${result.offerId}/accept`, acceptInput).expect(200)).body).toEqual(accepted[0].body);
    expect(await moneyCounts()).toEqual(after);
  });

  it('rolls invitation message, offer, schedule and receipt back on a late database failure', async () => {
    const id = await start(); const input = await invitation();
    const previous = (await admin.query('SELECT last_message_at FROM public.conversations WHERE id=$1', [id])).rows[0].last_message_at;
    const messageCount = (await admin.query('SELECT count(*)::int AS n FROM public.messages WHERE conversation_id=$1', [id])).rows[0].n;
    const offerCount = (await admin.query('SELECT count(*)::int AS n FROM public.commercial_offers WHERE conversation_id=$1 AND offering_id=$2', [id, input.offeringId])).rows[0].n;
    const constraint = `phase12_rollback_${randomUUID().replaceAll('-', '')}`;
    await admin.query(`ALTER TABLE public.conversations ADD CONSTRAINT ${constraint} CHECK(id<>'${id}'::uuid OR last_message_at IS NOT DISTINCT FROM ${previous ? `'${previous.toISOString()}'::timestamptz` : 'NULL'}) NOT VALID`);
    try {
      await api(tutor, 'post', `conversations/${id}/invitations`, input).expect(500);
      expect((await admin.query('SELECT operation_id FROM public.core_api_mutation_receipts WHERE actor_user_id=$1 AND operation_id=$2', [tutor.userId, input.operationId])).rowCount).toBe(0);
      expect((await admin.query('SELECT count(*)::int AS n FROM public.commercial_offers WHERE conversation_id=$1 AND offering_id=$2', [id, input.offeringId])).rows[0].n).toBe(offerCount);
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
    await api(learner, 'post', `commercial-offers/${rejected}/accept`, consent()).expect(409);
    const withdrawn = await created();
    expect((await api(tutor, 'post', `commercial-offers/${withdrawn}/cancel`, {}).expect(200)).body.status).toBe('withdrawn');
    await api(tutor, 'post', `commercial-offers/${withdrawn}/cancel`, {}).expect(200);
    await api(learner, 'post', `commercial-offers/${withdrawn}/accept`, consent()).expect(409);
    const raceId = await created();
    const race = await Promise.all([api(tutor, 'post', `commercial-offers/${raceId}/cancel`, {}),
      api(learner, 'post', `commercial-offers/${raceId}/accept`, consent())]);
    expect(race.map(row => row.status).sort((a,b) => a-b)).toEqual([200,409]);
    const stored = (await admin.query('SELECT status,fee_per_session_minor::text AS fee FROM public.commercial_offers WHERE id=$1', [raceId])).rows[0];
    expect(stored.fee).toBe('230000');
    const lessons = await admin.query(`SELECT l.id FROM public.lessons l JOIN public.tutoring_requests r ON r.id=l.request_id
      WHERE r.commercial_offer_id=$1`, [raceId]);
    if (stored.status === 'accepted') {
      const row = await admin.query('SELECT id FROM public.tutoring_requests WHERE commercial_offer_id=$1', [raceId]);
      expect(row.rowCount).toBe(1); expect(await booked(row.rows[0].id)).toHaveLength(4);
    } else expect(lessons.rowCount).toBe(0);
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

  it('enforces actual owner RLS and minimum grants for private notes, pair creation and lesson completion', async () => {
    const id = await acceptedLesson(); const futureId = id;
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

  describe('Disposable PostgreSQL teaching-confirmation components', () => {
    let ids: string[];
    let cancelledId: string;
    let revisions: number[];
    let windows: Array<{ opens_at: Date; deadline_at: Date }>;
    let sessionId: string;
    let tutorSessionId: string;
    let target: Date;
    const runtimeUrl = process.env.AUTH02_TEST_RUNTIME_DATABASE_URL!;
    const operatorUrl = process.env.AUTH02_TEST_DATABASE_URL!;
    const body = (revision: number, operationId = randomUUID()) => ({
      operationId, expectedRevision: revision, decision: 'approve',
      assessment: 'Synthetic disposable database teaching assessment',
      tutorOnTime: false, tutorTaughtFullDuration: false,
    });

    async function money(pool: Pool) {
      return (await pool.query(`SELECT
        (SELECT md5(coalesce(string_agg(to_jsonb(r)::text,'' ORDER BY id),'')) FROM public.ledger_entries r) AS ledger,
        (SELECT md5(coalesce(string_agg(to_jsonb(r)::text,'' ORDER BY id),'')) FROM public.ledger_transactions r) AS transactions,
        (SELECT md5(coalesce(string_agg(to_jsonb(r)::text,'' ORDER BY id),'')) FROM public.escrows r) AS escrows,
        (SELECT md5(coalesce(string_agg(to_jsonb(r)::text,'' ORDER BY id),'')) FROM public.escrow_allocations r) AS allocations`)).rows[0];
    }
    async function runSql(prisma: PrismaService, n: number, input: ReturnType<typeof body>) {
      const id = ids[n];
      return prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT set_config('tnm.actor_user_id',${learner.userId},true)`;
        await tx.$queryRaw`SELECT u.id FROM public.users u WHERE u.id=${learner.userId}::uuid OR u.id IN (
          SELECT l.learner_id FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
            WHERE l.id=${id}::uuid AND l.learner_id=${learner.userId}::uuid
          UNION SELECT t.user_id FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
            WHERE l.id=${id}::uuid AND l.learner_id=${learner.userId}::uuid
        ) ORDER BY u.id FOR UPDATE OF u`;
        const [session] = await tx.$queryRaw<Array<{account_id: string; role: string; context_id: string}>>`
          SELECT account_id,role,context_id FROM tnm_private.auth_v5_session_lookup(${sessionId}::uuid)`;
        expect(session).toMatchObject({ account_id: learner.userId, role: 'learner', context_id: learner.accountContext });
        const [clock] = await tx.$queryRaw<Array<{now: Date}>>`SELECT clock_timestamp() AS now`;
        expect(clock.now.getTime()).toBeGreaterThanOrEqual(windows[n].opens_at.getTime());
        expect(clock.now.getTime()).toBeLessThan(windows[n].deadline_at.getTime());
        await tx.$queryRaw`SELECT tnm_private.lesson_financial_window(${learner.userId}::uuid,${id}::uuid)`;
        const authorize = async () => {
          const [row] = await tx.$queryRaw<Array<{allowed: boolean}>>`
            SELECT tnm_private.lesson_workflow_access(${learner.userId}::uuid,${id}::uuid) AS allowed`;
          expect(row.allowed).toBe(true);
        };
        const receiptInput = {...input, lessonId: id, action: 'review'};
        return withMutationReceipt(tx, {userId: learner.userId, kind: 'lesson.workflow',
          input: receiptInput}, authorize, async () => {
          await authorize();
          const [row] = await tx.$queryRaw<Array<{data: unknown}>>`
            SELECT tnm_private.confirm_lesson_teaching(${learner.userId}::uuid,${sessionId}::uuid,
              ${id}::uuid,${JSON.stringify(input)}::jsonb) AS data`;
          return row.data;
        });
      });
    }
    async function shifted<T>(run: (prisma: PrismaService, observer: Pool) => Promise<T>) {
      return withDisposableDatabaseTime(admin, target, async () => {
        const observer = new Pool({connectionString: operatorUrl});
        const prisma = new PrismaService(new ConfigService({DATABASE_URL: runtimeUrl}));
        try { await prisma.$connect(); return await run(prisma, observer); }
        finally { await prisma.$disconnect(); await observer.end(); }
      });
    }
    beforeAll(async () => {
      const clock = (await admin.query(`SELECT clock_timestamp() AS now,
        extract(isodow FROM ((clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh') + interval '1 day'))::int AS weekday`)).rows[0];
      const owner = await actor('tutor');
      const created = await api(owner, 'post', 'tutors/me/offerings', {
        operationId: randomUUID(), disciplineId, title: 'Disposable confirmation component fixture',
        feePerSessionMinor: '230000', sessionMinutes: 45, formats: ['online'], educationLevelIds: [educationLevelId],
        schedule: {timezone: 'Asia/Ho_Chi_Minh', slots: [
          {weekday: clock.weekday, startsAt: '09:00'}, {weekday: clock.weekday, startsAt: '10:00'},
        ]},
      }).expect(201);
      expect(created.body.status).toBe('active');
      const detail = await api(owner, 'get', `tutors/me/offerings/${resourceId(created.body)}`).expect(200);
      expect(detail.body.schedule.weeklySlots).toHaveLength(2);
      ids = [];
      for (const slot of detail.body.schedule.weeklySlots) {
        const proposed = await api(learner, 'post', 'requests', {operationId: randomUUID(), offeringId: created.body.id,
          scheduleSlotIds: [resourceId(slot)], format: 'online'}).expect(201);
        await api(owner, 'post', `requests/${proposed.body.id}/accept`, {operationId: randomUUID()}).expect(200);
        expect((await admin.query('SELECT id FROM public.lessons WHERE request_id=$1', [proposed.body.id])).rowCount).toBe(0);
        await api(learner, 'post', `requests/${proposed.body.id}/fund`, {operationId: randomUUID()}).expect(200);
        const lessons = await booked(proposed.body.id);
        if (!ids.length) cancelledId = resourceId(lessons[1]);
        ids.push(resourceId(lessons[0]));
      }
      // A later lesson is cancelled through the real notice and agreement flow.
      const notice = await api(learner, 'post', `lessons/${cancelledId}/absence-notices`,
        {operationId: randomUUID(), reasonCode: 'synthetic_test'}).expect(201);
      const reported = notice.body.notices[0];
      expect(reported).toMatchObject({actorRole: 'learner', revision: 1});
      const response = await api(owner, 'post', `lessons/${cancelledId}/absence-notices/${reported.noticeId}/respond`,
        {operationId: randomUUID(), expectedRevision: 1, agreed: true}).expect(200);
      expect(response.body.lessonStatus).toBe('cancelled');
      const found = (await admin.query(`SELECT lesson_id,opens_at,deadline_at,revision
        FROM tnm_private.lesson_completion_windows WHERE lesson_id=ANY($1::uuid[])`, [ids])).rows;
      expect(found).toHaveLength(2);
      windows = ids.map(id => found.find(w => w.lesson_id === id));
      revisions = ids.map(id => Number(found.find(w => w.lesson_id === id).revision));
      target = new Date(Math.max(...windows.map(w => w.opens_at.getTime())) + 60000);
      const session = (await admin.query(`SELECT session_id,expires_at FROM tnm_private.account_session_contexts
        WHERE account_id=$1 AND context_id=$2`, [learner.userId, learner.accountContext])).rows[0];
      expect(session).toBeTruthy(); sessionId = session.session_id;
      const tutorSession = (await admin.query(`SELECT session_id FROM tnm_private.account_session_contexts
        WHERE account_id=$1 AND context_id=$2`, [owner.userId, owner.accountContext])).rows[0];
      expect(tutorSession).toBeTruthy(); tutorSessionId = tutorSession.session_id;
      expect(target.getTime()).toBeGreaterThan(clock.now.getTime());
      expect(target.getTime() - clock.now.getTime()).toBeLessThan(5 * 86400000);
      expect(target.getTime() + 60000).toBeLessThan(session.expires_at.getTime());
      for (const window of windows) expect(target.getTime() + 60000).toBeLessThan(window.deadline_at.getTime());
      const tutorInput = {operationId: randomUUID(), report: 'Synthetic local test teaching report only', evidenceIds: [randomUUID()]};
      await api(owner, 'post', `lessons/${ids[0]}/complete`, tutorInput).expect(503);
      await api(learner, 'post', `lessons/${ids[0]}/complete`, tutorInput).expect(403);
      await api(otherTutor, 'post', `lessons/${ids[0]}/complete`, tutorInput).expect(503);
      await app.close(); app = undefined!;
    }, 120000);

    it('rejects early and unauthorized teaching confirmation with HTTP fail-closed', async () => {
      const client = await backend.connect();
      try {
        for (const [actorId, session, lesson, expected] of [
          [learner.userId, sessionId, ids[0], 'TF004'], [outsider.userId, sessionId, ids[0], 'TF003'],
          [learner.userId, tutorSessionId, ids[0], 'TF002'], [learner.userId, sessionId, cancelledId, 'TF004'],
        ]) {
          await client.query('BEGIN');
          await client.query("SELECT set_config('tnm.actor_user_id',$1,true)", [actorId]);
          await expect(client.query('SELECT tnm_private.confirm_lesson_teaching($1,$2,$3,$4::jsonb)',
            [actorId, session, lesson, JSON.stringify(body(revisions[0]))])).rejects.toMatchObject({code: expected});
          await client.query('ROLLBACK');
        }
      } finally { await client.query('ROLLBACK'); client.release(); }
      expect((await admin.query('SELECT * FROM tnm_private.lesson_teaching_outcomes WHERE lesson_id=$1', [ids[0]])).rowCount).toBe(0);
    });

    it('records one learner outcome and replays concurrent identical receipt on PostgreSQL', async () => {
      await shifted(async (prisma, observer) => {
        const input = body(revisions[0]), before = await money(observer);
        const snapshot = (await observer.query('SELECT fee_per_session_minor,currency,starts_at,ends_at FROM public.lessons WHERE id=$1', [ids[0]])).rows[0];
        const results = await Promise.all([1,2,3].map(() => runSql(prisma, 0, input)));
        expect(results[0]).toMatchObject({lessonId: ids[0], status: 'completed'});
        expect(results[1]).toEqual(results[0]); expect(results[2]).toEqual(results[0]);
        await expect(runSql(prisma, 0, {...input, assessment: 'A different synthetic assessment'})).rejects.toThrow();
        expect((await observer.query('SELECT outcome,learner_account_id FROM tnm_private.lesson_teaching_outcomes WHERE lesson_id=$1', [ids[0]])).rows)
          .toEqual([{outcome: 'completed', learner_account_id: learner.userId}]);
        expect((await observer.query('SELECT operation_id FROM public.core_api_mutation_receipts WHERE actor_user_id=$1 AND operation_id=$2',
          [learner.userId, input.operationId])).rowCount).toBe(1);
        expect((await observer.query('SELECT fee_per_session_minor,currency,starts_at,ends_at FROM public.lessons WHERE id=$1', [ids[0]])).rows[0]).toEqual(snapshot);
        expect(await money(observer)).toEqual(before);
      });
    }, 60000);

    it('rolls back learner outcome on receipt failure and retries on PostgreSQL', async () => {
      await shifted(async (prisma, observer) => {
        const input = body(revisions[1]), before = await money(observer);
        const constraint = `phase12_receipt_${randomUUID().replaceAll('-', '')}`;
        await observer.query(`ALTER TABLE public.core_api_mutation_receipts ADD CONSTRAINT ${constraint}
          CHECK(operation_id<>'${input.operationId}'::uuid) NOT VALID`);
        try {
          await expect(runSql(prisma, 1, input)).rejects.toThrow();
          expect((await observer.query('SELECT * FROM tnm_private.lesson_teaching_outcomes WHERE lesson_id=$1', [ids[1]])).rowCount).toBe(0);
          expect((await observer.query('SELECT * FROM public.core_api_mutation_receipts WHERE actor_user_id=$1 AND operation_id=$2',
            [learner.userId, input.operationId])).rowCount).toBe(0);
        } finally { await observer.query(`ALTER TABLE public.core_api_mutation_receipts DROP CONSTRAINT ${constraint}`); }
        expect(await runSql(prisma, 1, input)).toMatchObject({lessonId: ids[1], status: 'completed'});
        expect((await observer.query('SELECT * FROM tnm_private.lesson_teaching_outcomes WHERE lesson_id=$1', [ids[1]])).rowCount).toBe(1);
        expect((await observer.query('SELECT * FROM public.core_api_mutation_receipts WHERE actor_user_id=$1 AND operation_id=$2',
          [learner.userId, input.operationId])).rowCount).toBe(1);
        expect(await money(observer)).toEqual(before);
      });
    }, 60000);
  });
});
