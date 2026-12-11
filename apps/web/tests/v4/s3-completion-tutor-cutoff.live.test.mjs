import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { expect, request } from '@playwright/test';
import { seedAccount, signIn } from './s2-live/marketplace-fixture.mjs';
const sharp = createRequire(new URL('../../../api/package.json', import.meta.url))('sharp');
process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE = '1';
const direct = await import('./s2-learner-direct-fixture.mjs');
delete process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE;

test('Tutor completion submission is rejected after its established deadline', { timeout: 150_000 }, async () => {
  const { approve, booking, create, db, deposit, expectBound, hold, launchedOfferings, learner, pathFor, post, responseFor, total, tutor } = direct;
  const id = await create(launchedOfferings[0], 'Kiểm tra báo cáo sau buổi học và học phí tạm giữ.');
  await approve(id); await deposit(total);
  await post(learner, pathFor(id, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(id);
  const first = lessons[0], path = `/api/lessons/${first.id}`;
  // Disposable historical snapshot; normal immutable schedule triggers are not changed.
  await db.query('BEGIN');
  try {
    await db.query('SET LOCAL session_replication_role = replica');
    await db.query("UPDATE public.confirmed_schedule_slots SET starts_at=starts_at-interval '14 days', ends_at=ends_at-interval '14 days' WHERE id=(SELECT confirmed_schedule_slot_id FROM public.lessons WHERE id=$1)", [first.id]);
    await db.query("UPDATE public.lessons SET starts_at=starts_at-interval '14 days', ends_at=ends_at-interval '14 days' WHERE id=$1", [first.id]);
    await db.query("UPDATE tnm_private.lesson_completion_windows SET opens_at=opens_at-interval '14 days' WHERE lesson_id=$1", [first.id]);
    await db.query('COMMIT');
  } catch (error) { await db.query('ROLLBACK'); throw error; }
  const outsiderContext = await learner.context.browser().newContext({ baseURL: direct.live.origin });
  await outsiderContext.route('**/*', route => new URL(route.request().url()).origin === direct.live.origin ? route.continue() : route.abort());
  const outsiderPage = await outsiderContext.newPage();
  const outsider = { page: outsiderPage, headers: await signIn(outsiderPage, await seedAccount(db, 'tutor', 'Gia sư ngoài lớp', 704), 'tutor', '/tutor/requests') };
  const guest = await request.newContext({ baseURL: direct.live.origin });
  const oldFetch = globalThis.fetch, objects = new Map();
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== '127.0.0.1') throw new Error('Blocked outbound request');
    const prefix = '/storage/v1/object/lesson-evidence-private/';
    if (!url.pathname.startsWith(prefix)) return oldFetch(input, options);
    const key = url.pathname.slice(prefix.length);
    if (options.method === 'POST') { if (objects.has(key)) return new Response(null, { status: 409 }); objects.set(key, Buffer.from(options.body)); return new Response(null, { status: 200 }); }
    return oldFetch(input, options);
  };
  try {
    const page = tutor.page;
    await page.goto(`/tutor/classes/${first.id}`);
    const panel = page.getByRole('region', { name: 'Xác nhận hoàn thành và minh chứng' });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('alert')).toHaveCount(0);
    const image = await sharp({ create: { width: 128, height: 64, channels: 3, background: '#789abc' } }).png().toBuffer();
    const ready = responseFor(page, 'POST', `${path}/evidence/upload-intent`);
    await panel.getByLabel('Ảnh minh chứng cuối buổi').setInputFiles({ name: 'evidence.png', mimeType: 'image/png', buffer: image });
    const intentResponse = await ready;
    expect(intentResponse.status()).toBe(201);
    const { evidenceId } = await intentResponse.json();
    await expect(panel.getByRole('button', { name: 'Gửi Learner xác nhận' })).toBeEnabled({ timeout: 20_000 });
    const report = 'Buổi học đã hoàn thành nội dung và giao bài tập ôn luyện cho học viên.';
    const input = { operationId: randomUUID(), report, evidenceIds: [evidenceId] };
    const { rows: [{ deadline_at: deadline }] } = await db.query(
      'SELECT deadline_at FROM tnm_private.lesson_completion_windows WHERE lesson_id=$1', [first.id]);
    // Freeze workflow clock reads in the disposable DB, leaving the schedule and deadline intact.
    const { rows: definitions } = await db.query(`SELECT pg_get_functiondef(p.oid) AS sql
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='tnm_private' AND p.proname LIKE 'lesson_workflow%'
        AND p.prokind='f' AND pg_get_functiondef(p.oid) LIKE '%clock_timestamp()%'`);
    expect(definitions.length).toBeGreaterThan(0);
    const freeze = async instant => {
      for (const { sql } of definitions) await db.query(sql.replaceAll('clock_timestamp()', `TIMESTAMPTZ '${instant.toISOString()}'`));
    };
    const before = await booking(id);
    const escrow = async () => (await db.query(`SELECT o.id,o.status,o.final_transaction_id
      FROM tnm_private.wallet_sandbox_operations o JOIN tnm_private.request_tuition_allocations a ON a.escrow_id=o.id
      WHERE a.request_id=$1 ORDER BY o.id`, [id])).rows;
    const beforeEscrow = await escrow();
    const attendance = async () => (await db.query('SELECT id FROM tnm_private.lesson_attendance_events WHERE lesson_id=$1 ORDER BY id', [first.id])).rows;
    const beforeAttendance = await attendance();
    try {
      for (const instant of [deadline, new Date(deadline.getTime() + 1)]) {
        await freeze(instant);
        const csrf = await tutor.page.request.get('/api/auth/csrf/session', { headers: tutor.headers });
        expect(csrf.status()).toBe(200);
        const { csrfToken } = await csrf.json();
        const response = await tutor.page.request.post(`${path}/completion-submit`, {
          headers: { ...tutor.headers, Origin: direct.live.origin, 'X-CSRF-Token': csrfToken },
          data: { ...input, operationId: randomUUID() },
        });
        const payload = await response.json();
        const reports = (await db.query('SELECT lesson_id FROM tnm_private.lesson_completions WHERE lesson_id=$1', [first.id])).rows;
        console.log(JSON.stringify({ instant: instant.toISOString(), deadline: deadline.toISOString(), status: response.status(), code: payload.code ?? null,
          reportCount: reports.length, ledgerUnchanged: JSON.stringify(await booking(id)) === JSON.stringify(before),
          escrowUnchanged: JSON.stringify(await escrow()) === JSON.stringify(beforeEscrow) }));
        expect(response.status()).toBe(409);
        expect(reports).toEqual([]);
        expect(await booking(id)).toEqual(before);
        expect(await escrow()).toEqual(beforeEscrow);
        expect(await attendance()).toEqual(beforeAttendance);
        expect((await db.query('SELECT lesson_id FROM tnm_private.lesson_teaching_outcomes WHERE lesson_id=$1', [first.id])).rows).toEqual([]);
      }
      await freeze(new Date(deadline.getTime() - 1));
      const accepted = { ...input, operationId: randomUUID() };
      const compatibilityPath = `${path}/complete`;
      expect((await guest.post(compatibilityPath, { data: accepted })).status()).toBe(401);
      await post(learner, compatibilityPath, accepted, 403);
      await post(outsider, compatibilityPath, accepted, 404);
      expect((await tutor.page.request.post(compatibilityPath, { headers: { ...tutor.headers, Origin: direct.live.origin }, data: accepted })).status()).toBe(403);
      const invalid = await post(tutor, compatibilityPath, { ...accepted, evidenceIds: [] }, 400);
      expect(invalid).toMatchObject({ statusCode: 400, code: 'INVALID_INPUT', requestId: expect.any(String) });
      const receipt = await post(tutor, compatibilityPath, accepted, 200);
      expect(receipt).toMatchObject({ lessonId: first.id, status: 'awaiting_learner_confirmation' });
      await freeze(deadline);
      expect(await post(tutor, `${path}/completion-submit`, accepted, 200)).toEqual(receipt);
      expect(await post(tutor, compatibilityPath, accepted, 200)).toEqual(receipt);
      await post(tutor, compatibilityPath, { ...accepted, operationId: randomUUID() }, 409);
      expect((await db.query('SELECT report FROM tnm_private.lesson_completions WHERE lesson_id=$1', [first.id])).rows).toEqual([{ report }]);
      expect(await booking(id)).toEqual(before);
      expect(await escrow()).toEqual(beforeEscrow);
      expect(await attendance()).toEqual(beforeAttendance);
    } finally {
      for (const { sql } of definitions) await db.query(sql);
    }
  } finally { globalThis.fetch = oldFetch; await guest.dispose(); await outsiderContext.close(); }
});
