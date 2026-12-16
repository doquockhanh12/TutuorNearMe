import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { expect, request } from '@playwright/test';
import { seedAccount, signIn } from './s2-live/marketplace-fixture.mjs';
const sharp = createRequire(new URL('../../../api/package.json', import.meta.url))('sharp');
process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE = '1';
const direct = await import('./s2-learner-direct-fixture.mjs');
delete process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE;

test('API-253 desktop report admission, replay, and stale-state guards', { timeout: 150_000 }, async () => {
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
    const stateBefore = await booking(id);
    expect((await guest.post(`${path}/completion-submit`, { data: input })).status()).toBe(401);
    await post(learner, `${path}/completion-submit`, input, 403);
    await post(outsider, `${path}/completion-submit`, input, 404);
    const invalid = [{ extraneous: true }, { report: 'ngắn' }, { report: 'x'.repeat(5001) }, { report: undefined }, { evidenceIds: [] }, { evidenceIds: 'sai kiểu' }];
    for (const fields of invalid) {
      const error = await post(tutor, `${path}/completion-submit`, { ...input, ...fields }, 400);
      expect(error).toMatchObject({ statusCode: 400, code: 'INVALID_INPUT', requestId: expect.stringMatching(/^[\da-f-]{36}$/i) });
      const messages = Array.isArray(error.message) ? error.message : [error.message];
      expect(messages.length).toBeGreaterThan(0);
      expect(messages.every(message => typeof message === 'string' && message.trim())).toBe(true);
    }
    const noCsrf = await page.request.post(`${path}/completion-submit`, { headers: { ...tutor.headers, Origin: direct.live.origin }, data: input });
    expect(noCsrf.status()).toBe(403);
    expect(await booking(id)).toEqual(stateBefore);
    await panel.getByLabel('Báo cáo kết quả buổi học').fill(report);
    const completionRequests = [];
    page.on('request', request => {
      const pathname = new URL(request.url()).pathname;
      if (request.method() === 'POST' && [`${path}/completion-submit`, `${path}/complete`].includes(pathname)) completionRequests.push(pathname);
    });
    const submitUrl = url => url.pathname === `${path}/completion-submit`;
    await page.route(submitUrl, route => route.continue({ postData: JSON.stringify({ ...route.request().postDataJSON(), extraneous: true }) }), { times: 1 });
    const invalidWeb = responseFor(page, 'POST', `${path}/completion-submit`);
    await panel.getByRole('button', { name: 'Gửi Learner xác nhận' }).click();
    expect((await invalidWeb).status()).toBe(400);
    const alert = panel.getByRole('alert');
    await expect(alert).toContainText(/Thông tin .*chưa hợp lệ/);
    await expect(alert).not.toContainText(/extraneous|property/);
    expect((await db.query('SELECT lesson_id FROM tnm_private.lesson_completions WHERE lesson_id=$1', [first.id])).rows).toEqual([]);

    let duplicateResponses;
    await page.route(submitUrl, async route => {
      const responses = await Promise.all([route.fetch(), route.fetch()]);
      duplicateResponses = await Promise.all(responses.map(async result => ({ status: result.status(), value: await result.json() })));
      await route.fulfill({ response: responses[0] });
    }, { times: 1 });
    const sent = responseFor(page, 'POST', `${path}/completion-submit`);
    await panel.getByRole('button', { name: 'Gửi Learner xác nhận' }).click();
    const submitted = await sent; expect(submitted.status(), JSON.stringify(await submitted.json())).toBe(200);
    const receipt = submitted.request().postDataJSON();
    expect(receipt).toMatchObject({ report, evidenceIds: [evidenceId] });
    const result = await submitted.json();
    expect(completionRequests).toEqual([`${path}/completion-submit`, `${path}/completion-submit`]);
    expect(duplicateResponses).toEqual([{ status: 200, value: result }, { status: 200, value: result }]);
    expect((await db.query('SELECT lesson_id,report FROM tnm_private.lesson_completions WHERE lesson_id=$1', [first.id])).rows).toEqual([{ lesson_id: first.id, report }]);
    const replay = await post(tutor, `${path}/completion-submit`, receipt, 200);
    expect(replay).toEqual(result);
    await post(tutor, `${path}/completion-submit`, { ...receipt, report: report + ' Bổ sung.' }, 409);
    await post(tutor, `${path}/completion-submit`, { ...receipt, operationId: randomUUID() }, 409);
    const { rows: evidence } = await db.query('SELECT status,purpose FROM tnm_private.lesson_evidence WHERE id=$1', [evidenceId]);
    expect(evidence).toEqual([{ status: 'ready', purpose: 'completion' }]);
    const student = learner.page;
    await student.goto(`/learner/classes/${id}?lesson=${first.id}`);
    const review = student.getByRole('region', { name: 'Xác nhận hoàn thành và minh chứng' });
    await expect(review).toContainText(report);
    await student.reload();
    await expect(review).toContainText(report);
    await review.getByLabel('Đánh giá việc hoàn thành').fill('Buổi học đầy đủ và có bài tập phù hợp.');
    await review.getByRole('checkbox', { name: 'Tôi xác nhận buổi học đã hoàn thành.', exact: true }).check();
    await review.getByRole('group', { name: 'Gia sư có đi dạy đúng giờ không?' }).getByRole('radio', { name: 'Có', exact: true }).check();
    await review.getByRole('group', { name: 'Gia sư có dạy đủ thời lượng buổi học không?' }).getByRole('radio', { name: 'Có', exact: true }).check();
    const confirming = responseFor(student, 'POST', `${path}/completion-review`);
    await review.getByRole('button', { name: 'Xác nhận hoàn thành', exact: true }).click();
    const confirmed = await confirming; expect(confirmed.status(), JSON.stringify(await confirmed.json())).toBe(200);
    const { rows: outcome } = await db.query('SELECT outcome,tutor_on_time,tutor_taught_full_duration FROM tnm_private.lesson_teaching_outcomes WHERE lesson_id=$1', [first.id]);
    expect(outcome).toEqual([{ outcome: 'completed', tutor_on_time: true, tutor_taught_full_duration: true }]);
    expect((await booking(id)).ledger).toEqual([hold]);
    const { rows: escrows } = await db.query(`SELECT o.status,o.final_transaction_id FROM tnm_private.wallet_sandbox_operations o JOIN tnm_private.request_tuition_allocations a ON a.escrow_id=o.id WHERE a.request_id=$1`, [id]);
    expect(escrows).toHaveLength(4); expect(escrows.every(x => x.status === 'held' && x.final_transaction_id === null)).toBe(true);
  } finally { globalThis.fetch = oldFetch; await guest.dispose(); await outsiderContext.close(); }
});
