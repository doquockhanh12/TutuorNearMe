import 'reflect-metadata';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { ConfigService } from '@nestjs/config';
import { pool } from './runtime.mjs';
import { assertFixtureContext, fixtureId, readAccounts, seedVersion } from './accounts.mjs';

export const dataPath = ctx => `${ctx.artifactDir}/data.local.json`;
function save(ctx, state) {
  const path = dataPath(ctx);
  writeFileSync(`${path}.tmp`, JSON.stringify(state, (_, value) => typeof value === 'bigint' ? value.toString() : value, 2), { mode: 0o600 });
  renameSync(`${path}.tmp`, path);
}
export function readData(ctx) {
  const state = JSON.parse(readFileSync(dataPath(ctx), 'utf8'));
  assert.equal(state.environmentId, ctx.environmentId); assert.equal(state.seedVersion, seedVersion);
  return state;
}
export async function seedData(ctx) {
  await assertFixtureContext(ctx);
  const users = ctx.users ?? readAccounts(ctx), admin = pool(ctx);
  const { PrismaService } = await import('../../dist/prisma/prisma.service.js');
  const { ClassesService } = await import('../../dist/classes/classes.service.js');
  const { TutorsService } = await import('../../dist/tutors/tutors.service.js');
  const { MessagingService } = await import('../../dist/messaging/messaging.service.js');
  const { LessonsService } = await import('../../dist/lessons/lessons.service.js');
  const { SavedTutorsService } = await import('../../dist/learners/saved-tutors.service.js');
  const { LearnerClassCancellationService } = await import('../../dist/classes/learner-class-cancellation.service.js');
  const prisma = new PrismaService(new ConfigService({ DATABASE_URL: ctx.runtimeDatabaseUrl, NODE_ENV: 'production' }));
  await prisma.onModuleInit();
  const classes = new ClassesService(prisma), tutors = new TutorsService(prisma), messages = new MessagingService(prisma, classes);
  const notes = new LessonsService(prisma), saved = new SavedTutorsService(prisma), cancellation = new LearnerClassCancellationService(prisma);
  const base = new Date(); base.setUTCDate(base.getUTCDate() + 30); base.setUTCHours(0, 0, 0, 0);
  const state = existsSync(dataPath(ctx)) ? readData(ctx) : { namespace: ctx.namespace, environmentId: ctx.environmentId,
    seedVersion, baseDate: base.toISOString(), completed: {}, checkpointPolicy: 'Each real service mutation commits atomically; on failure preserve completed work and resume with the same operation IDs.',
    trustedSqlFixtures: ['KYC and moderation states unavailable through approved public API', 'Synthetic informational notifications'],
    limitations: ['No provider KYC/NFC/liveness is exercised.', 'No post-confirmation cancellation, settlement, refund or payout is seeded.'] };
  save(ctx, state);
  const op = key => fixtureId(ctx, `operation:${key}`);
  const actor = user => ({ userId: user.id, role: user.role, authUserId: user.authUserId });
  let currentStep = 'catalog';
  const step = async (key, work) => {
    currentStep = key;
    if (Object.hasOwn(state.completed, key)) return state.completed[key];
    const result = await work(); state.completed[key] = result ?? { done: true }; save(ctx, state); return state.completed[key];
  };
  const instant = (day, minute) => new Date(Date.parse(state.baseDate) + day * 86400000 + minute * 60000).toISOString();
  const interval = (day, minute, duration) => ({ startsAt: instant(day, minute), endsAt: instant(day, minute + duration) });
  try {
    const disciplines = (await admin.query(`SELECT id,name,slug FROM public.disciplines WHERE is_active
      AND level_scheme IN ('academic','mixed') ORDER BY CASE WHEN slug IN ('toan','math','mathematics') THEN 0
      WHEN slug IN ('tieng-anh','english') THEN 1 ELSE 2 END,sort_order,id`)).rows;
    const levels = (await admin.query('SELECT id,name FROM public.education_levels WHERE is_active AND is_selectable ORDER BY sort_order,id LIMIT 4')).rows;
    assert.ok(disciplines.length >= 2 && levels.length >= 2, 'Active academic catalog is required');
    state.catalog = { disciplines, levels }; save(ctx, state);
    const eligible = users.filter(user => user.role === 'tutor' && user.kyc === 'verified' && user.moderation === 'approved' && user.status === 'active');
    const learners = users.filter(user => user.role === 'learner' && user.kyc === 'verified' && user.status === 'active');
    assert.equal(eligible.length, 7); assert.ok(learners.length >= 6);
    const offeringSets = [], availabilitySets = [];
    for (const [index, tutor] of eligible.entries()) {
      const offerings = [];
      for (let n = 0; n < 2 + index % 3; n++) {
        const discipline = disciplines[(index + n) % disciplines.length];
        const duration = index === 0 ? [60, 120][n] : [45, 60, 75, 90, 120, 100][(index + n) % 6];
        const offering = await step(`offering:${tutor.email}:${n}`, () => classes.createOffering(tutor.id, {
          operationId: op(`offering:${tutor.email}:${n}`), disciplineId: discipline.id,
          title: `${discipline.name} — học chủ động ${duration} phút [TEST]`,
          description: 'Lớp tổng hợp local, học phí cố định theo buổi. TEST MONEY — NO REAL VALUE.',
          feePerSessionMinor: String(index === 0 ? [150000, 200000][n] : 100000 + ((index * 3 + n) % 11) * 25000),
          sessionMinutes: duration, formats: n % 2 ? ['online', 'in_person'] : ['online'],
          educationLevelIds: [levels[index % levels.length].id], status: 'active',
        }));
        offerings.push({ ...offering, disciplineId: discipline.id, sessionMinutes: duration, educationLevelIds: [levels[index % levels.length].id] });
      }
      offeringSets.push(offerings);
      const slots = [0, 1, 2].flatMap(day => [[60, 75], [150, 120], [360, 100], [660, 120]].map(([minute, duration]) => interval(day, minute, duration)));
      const result = await step(`availability:${tutor.email}`, async () => {
        const from = instant(0, 0), to = instant(3, 0);
        const existing = await tutors.getOwnAvailability(tutor.id, new Date(from), new Date(to));
        // Resume after a process interruption without replacing referenced historical slots.
        if (existing.slots.length && slots.every(slot => existing.slots.some(row => row.starts_at.toISOString() === slot.startsAt && row.ends_at.toISOString() === slot.endsAt))) return existing;
        return tutors.updateOwnAvailability(tutor.id, { from, to, expectedRevision: existing.availability_revision, slots });
      });
      availabilitySets.push(result.slots.map(slot => ({ ...slot, starts_at: new Date(slot.starts_at).toISOString(), ends_at: new Date(slot.ends_at).toISOString() })));
    }
    for (const tutor of users.filter(user => user.role === 'tutor' && user.status === 'active' && !eligible.includes(user))) {
      await step(`draft:${tutor.email}`, () => classes.createOffering(tutor.id, { operationId: op(`draft:${tutor.email}`),
        disciplineId: disciplines[0].id, title: 'Học phần đang chuẩn bị [LOCAL TEST]', feePerSessionMinor: '125000',
        sessionMinutes: 75, formats: ['online'], educationLevelIds: [levels[0].id], status: 'draft' }));
    }
    for (const [index, tutor] of eligible.entries()) {
      const learner = learners[index % learners.length], offering = offeringSets[index][0], slots = availabilitySets[index];
      for (const [n, status] of ['pending', 'accepted', 'rejected', 'cancelled'].entries()) {
        const slot = slots[[3, index === 6 ? 5 : 1, 6, 7][n]];
        // A duration-specific offering must fit its entire source free slot.
        const compatible = offeringSets[index].find(item => item.sessionMinutes <= (Date.parse(slot.ends_at) - Date.parse(slot.starts_at)) / 60000);
        assert.ok(compatible, 'Fixture has no offering fitting the chosen slot');
        const request = await step(`request:${tutor.email}:${status}`, () => classes.createRequest(learner.id, {
          operationId: op(`request:${tutor.email}:${status}`), offeringId: compatible.id,
          availabilitySlotIds: [slot.id], format: 'online', goal: `Yêu cầu ${status} — dữ liệu local tổng hợp`,
        }));
        if (status === 'accepted') {
          await step(`fund-request:${request.id}`, () => classes.fundPendingRequest(learner.id, request.id, op(`fund-request:${request.id}`)));
          await step(`accept-request:${request.id}`, () => classes.acceptRequest(tutor.id, request.id));
        }
        if (status === 'rejected') await step(`reject-request:${request.id}`, () => classes.terminateRequest(tutor.id, 'tutor', request.id));
        if (status === 'cancelled') await step(`cancel-request:${request.id}`, () => classes.terminateRequest(learner.id, 'learner', request.id));
      }
      const classSlot = interval(index === 6 ? 2 : 1, 690, 45);
      const post = await step(`class:${tutor.email}`, () => classes.createClass(learner.id, {
        operationId: op(`class:${tutor.email}`), disciplineId: offering.disciplineId,
        title: `Luyện tập ${disciplines.find(row => row.id === offering.disciplineId).name} — lịch cố định [TEST]`,
        learningGoal: 'Luyện kiến thức nền và giải bài từng bước. Dữ liệu tổng hợp local.',
        feePerSessionMinor: String(175000 + index * 10000), sessionMinutes: 45, format: 'online',
        educationLevelIds: offering.educationLevelIds, slots: [classSlot],
      }));
      await step(`moderate:${post.id}`, async () => {
        await admin.query("UPDATE public.class_posts SET moderation_status='approved',moderated_at=now(),moderation_note='LOCAL TEST FIXTURE' WHERE id=$1 AND moderation_status='pending'", [post.id]);
      });
      const application = await step(`application:${tutor.email}`, () => classes.apply(tutor.id, post.id, {
        operationId: op(`application:${tutor.email}`), offeringId: offering.id, coverNote: 'Tôi chấp nhận đúng lịch và học phí cố định đã đăng [TEST].',
      }));
      if (index % 4 === 0) await step(`accept-application:${application.id}`, () => classes.acceptApplication(learner.id, post.id, application.id,
        { operationId: op(`accept-application:${application.id}`), paymentConsent: true }));
      if (index % 4 === 1) await step(`reject-application:${application.id}`, () => classes.terminateApplication(learner.id, 'learner', post.id, application.id));
      if (index % 4 === 2) await step(`withdraw-application:${application.id}`, () => classes.terminateApplication(tutor.id, 'tutor', post.id, application.id));
      const extra = await step(`unmatched-class:${tutor.email}`, () => classes.createClass(learner.id, {
        operationId: op(`unmatched-class:${tutor.email}`), disciplineId: offering.disciplineId,
        title: 'Lớp chờ xét duyệt hoặc hủy trước ghép [TEST]', learningGoal: 'Ôn tập mục tiêu học tập tổng hợp.',
        feePerSessionMinor: '160000', sessionMinutes: 60, format: 'online', educationLevelIds: offering.educationLevelIds,
        slots: [interval(4 + index, 660, 60)],
      }));
      if (index % 2) await step(`cancel-class:${extra.id}`, () => cancellation.cancelOwnClass(learner.id, extra.id));
      await step(`saved:${learner.id}:${tutor.id}`, () => saved.save(learner.id, tutor.tutorId));
      const conversation = await step(`conversation:${tutor.email}`, () => messages.start(actor(learner), {
        operationId: op(`conversation:${tutor.email}`), counterpartyUserId: tutor.id,
      }));
      await step(`message:learner:${tutor.email}`, () => messages.send(actor(learner), conversation.id, {
        operationId: op(`message:learner:${tutor.email}`), text: 'Chào gia sư, tôi muốn tìm hiểu nội dung học đã niêm yết. [LOCAL TEST]',
      }));
      await step(`message:tutor:${tutor.email}`, () => messages.send(actor(tutor), conversation.id, {
        operationId: op(`message:tutor:${tutor.email}`), text: 'Chào bạn, học phí và lịch được giữ đúng theo lớp đã chọn. [LOCAL TEST]',
      }));
      await step(`invitation:${tutor.email}`, () => messages.invite(actor(tutor), conversation.id, {
        operationId: op(`invitation:${tutor.email}`), offeringId: offering.id, availabilitySlotIds: [slots[9].id], format: 'online',
      }));
      const lesson = (await admin.query('SELECT l.id FROM public.lessons l WHERE l.tutor_id=$1 ORDER BY l.starts_at LIMIT 1', [tutor.tutorId])).rows[0];
      if (lesson) await step(`note:${lesson.id}`, () => notes.updateNotes(actor(tutor), lesson.id, {
        operationId: op(`note:${lesson.id}`), expectedRevision: '0', privateNote: 'Ghi chú riêng tổng hợp: chuẩn bị bài tập và đánh giá mức độ hiểu bài. LOCAL TEST.',
      }));
    }
    // Competing pending requests deliberately share one real free slot across different offerings.
    const competitorSlot = availabilitySets[0][11];
    for (let n = 0; n < 2; n++) await step(`competing-request:${n}`, () => classes.createRequest(learners[n].id, {
      operationId: op(`competing-request:${n}`), offeringId: offeringSets[0][n].id,
      availabilitySlotIds: [competitorSlot.id], format: 'online', goal: 'Competing local request: acceptance must prevent double booking.',
    }));
    await step('notifications', async () => {
      const client = await admin.connect();
      try {
        await client.query('BEGIN');
        for (const user of users) await client.query(`INSERT INTO public.notifications(id,recipient_id,type,title,body,action_url)
          VALUES($1,$2,'local_test','Môi trường kiểm thử cục bộ','Dữ liệu tổng hợp. TEST MONEY — NO REAL VALUE.',NULL)
          ON CONFLICT(id) DO NOTHING`, [fixtureId(ctx, `notification:${user.email}`), user.id]);
        await client.query('COMMIT');
      } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
    });
    state.finishedAt ??= new Date().toISOString(); save(ctx, state); ctx.data = state;
    return await verifyData(ctx);
  } catch (error) {
    const status = typeof error?.getStatus === 'function' ? error.getStatus() : undefined;
    const message = error instanceof Error ? error.message : 'Unknown fixture failure';
    throw new Error(`Business fixture stopped at ${currentStep}${status ? ` (HTTP ${status})` : ''}: ${message}. Completed checkpoints are preserved; rerun resumes safely.`, { cause: error });
  } finally { await prisma.$disconnect(); await admin.end(); }
}

export async function verifyData(ctx) {
  await assertFixtureContext(ctx);
  const db = pool(ctx), users = ctx.users ?? readAccounts(ctx), ids = users.map(user => user.id);
  try {
    const counts = (await db.query(`SELECT
      (SELECT count(*)::int FROM public.tutor_offerings o JOIN public.tutor_profiles t ON t.id=o.tutor_id WHERE t.user_id=ANY($1::uuid[]) AND o.status='active') AS published_offerings,
      (SELECT count(*)::int FROM public.tutor_offerings o JOIN public.tutor_profiles t ON t.id=o.tutor_id WHERE t.user_id=ANY($1::uuid[]) AND o.status='draft') AS draft_offerings,
      (SELECT count(*)::int FROM public.tutor_availability_slots s JOIN public.tutor_profiles t ON t.id=s.tutor_id WHERE t.user_id=ANY($1::uuid[])) AS availability_slots,
      (SELECT count(*)::int FROM public.class_posts WHERE learner_id=ANY($1::uuid[])) AS classes,
      (SELECT count(*)::int FROM public.class_applications a JOIN public.tutor_profiles t ON t.id=a.tutor_id WHERE t.user_id=ANY($1::uuid[])) AS applications,
      (SELECT count(*)::int FROM public.tutoring_requests WHERE learner_id=ANY($1::uuid[])) AS requests,
      (SELECT count(*)::int FROM public.lessons WHERE learner_id=ANY($1::uuid[])) AS lessons,
      (SELECT count(*)::int FROM public.conversations WHERE learner_user_id=ANY($1::uuid[])) AS conversations,
      (SELECT count(*)::int FROM public.notifications WHERE recipient_id=ANY($1::uuid[])) AS notifications`, [ids])).rows[0];
    assert.ok(counts.published_offerings >= 20 && counts.draft_offerings >= 10 && counts.availability_slots >= 84);
    assert.ok(counts.classes >= 14 && counts.applications >= 7 && counts.requests >= 32 && counts.lessons >= 9);
    const checks = (await db.query(`SELECT
      NOT EXISTS(SELECT 1 FROM public.tutor_offerings o JOIN public.tutor_profiles t ON t.id=o.tutor_id JOIN public.users u ON u.id=t.user_id
        WHERE u.id=ANY($1::uuid[]) AND o.status='active' AND (u.status<>'active' OR u.identity_verification_status<>'verified' OR t.moderation_status<>'approved')) AS publication_eligibility,
      NOT EXISTS(SELECT 1 FROM public.tutor_offerings o JOIN public.tutor_profiles t ON t.id=o.tutor_id LEFT JOIN public.class_listing_prices p ON p.tutor_offering_id=o.id
        WHERE t.user_id=ANY($1::uuid[]) AND (p.id IS NULL OR p.fee_per_session_minor<=0 OR o.fee_minor IS NOT NULL)) AS creator_price_authority,
      NOT EXISTS(SELECT 1 FROM public.lessons a JOIN public.lessons b ON a.tutor_id=b.tutor_id AND a.id<b.id
        AND tstzrange(a.starts_at,a.ends_at,'[)') && tstzrange(b.starts_at,b.ends_at,'[)')
        WHERE a.learner_id=ANY($1::uuid[]) AND a.status IN('scheduled','completed') AND b.status IN('scheduled','completed')) AS no_double_booking,
      NOT EXISTS(SELECT 1 FROM public.lessons a JOIN public.lessons b ON a.learner_id=b.learner_id AND a.id<b.id
        AND tstzrange(a.starts_at,a.ends_at,'[)') && tstzrange(b.starts_at,b.ends_at,'[)')
        WHERE a.learner_id=ANY($1::uuid[]) AND a.status IN('scheduled','completed') AND b.status IN('scheduled','completed')) AS no_learner_double_booking,
      NOT EXISTS(SELECT 1 FROM public.tutor_availability_slots s JOIN public.lessons l ON l.tutor_id=s.tutor_id
        AND tstzrange(s.starts_at,s.ends_at,'[)') && tstzrange(l.starts_at,l.ends_at,'[)')
        WHERE l.learner_id=ANY($1::uuid[]) AND l.status IN('scheduled','completed') AND s.status='available') AS accepted_slots_invalidated,
      NOT EXISTS(SELECT 1 FROM public.lessons l JOIN public.tutoring_requests r ON r.id=l.request_id
        WHERE l.learner_id=ANY($1::uuid[]) AND (l.fee_per_session_minor<>r.fee_per_session_minor OR l.education_level_ids_snapshot IS NULL)) AS immutable_snapshots,
      NOT EXISTS(SELECT 1 FROM public.tutor_availability_slots a JOIN public.tutor_availability_slots b ON a.tutor_id=b.tutor_id AND a.id<b.id
        JOIN public.tutor_profiles t ON t.id=a.tutor_id WHERE t.user_id=ANY($1::uuid[]) AND a.status='available' AND b.status='available'
        AND tstzrange(a.starts_at,a.ends_at,'[)') && tstzrange(b.starts_at,b.ends_at,'[)')) AS no_available_overlap`, [ids])).rows[0];
    for (const [name, value] of Object.entries(checks)) assert.equal(value, true, `Business invariant failed: ${name}`);
    const states = {};
    for (const [table, owner] of [['tutoring_requests', 'learner_id'], ['class_posts', 'learner_id']]) {
      states[table] = (await db.query(`SELECT status,count(*)::int AS count FROM public.${table} WHERE ${owner}=ANY($1::uuid[]) GROUP BY status ORDER BY status`, [ids])).rows;
    }
    return { ...counts, invariants: checks, states, checkpointCount: Object.keys(readData(ctx).completed).length };
  } finally { await db.end(); }
}
