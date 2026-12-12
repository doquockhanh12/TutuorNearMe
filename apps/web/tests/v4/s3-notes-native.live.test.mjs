import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { seedAccount, signIn } from './s2-live/marketplace-fixture.mjs';
import { approve, create, db, deposit, expectBound, launchedOfferings, learner, live, pathFor, post, total, tutor } from './s2-learner-direct-fixture.mjs';

test('API-099 API-161 desktop notes preserve revisions, isolation and idempotency', { timeout: 120000 }, async () => {
  const requestId = await create(launchedOfferings[0], 'Kiểm tra ghi chú riêng của buổi học.');
  await approve(requestId);
  await deposit(total);
  await post(learner, pathFor(requestId, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(requestId);
  const lesson = lessons[0], path = `/api/lessons/${lesson.id}/notes`;
  const initial = 'Ghi chú tổng hợp ban đầu cho buổi học.';
  const updated = 'Nội dung tổng hợp đã cập nhật sau buổi học.';
  await db.query(`INSERT INTO public.lesson_learning_records(lesson_id,tutor_notes,note_revision,updated_by)
    VALUES ($1,$2,7,$3)`, [lesson.id, initial, tutor.id]);
  const read = await tutor.page.request.get(path, { headers: tutor.headers });
  expect(read.status()).toBe(200);
  expect(await read.json()).toMatchObject({ lessonId: lesson.id, privateNote: initial, revision: '7' });
  const browser = tutor.context.browser();
  const guest = await browser.newContext({ baseURL: live.origin });
  const other = await browser.newContext({ baseURL: live.origin });
  const csrf = async actor => (await (await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers })).json()).csrfToken;
  const patch = (actor, data, token) => actor.page.request.patch(path, { headers: { ...actor.headers, Origin: live.origin, ...(token ? { 'X-CSRF-Token': token } : {}) }, data });
  const valid = { privateNote: updated, expectedRevision: '7', operationId: randomUUID() };
  try {
    await other.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
    const otherPage = await other.newPage();
    const account = await seedAccount(db, 'tutor', 'Gia sư ngoài phạm vi ghi chú', 667);
    const otherActor = { page: otherPage, headers: await signIn(otherPage, account, 'tutor', '/tutor/requests') };
    expect((await guest.request.get(path)).status()).toBe(401);
    expect((await guest.request.patch(path, { data: valid })).status()).toBe(401);
    expect((await learner.page.request.get(path, { headers: learner.headers })).status()).toBe(403);
    expect((await patch(learner, valid, await csrf(learner))).status()).toBe(403);
    expect((await patch(tutor, valid)).status()).toBe(403);
    expect([403,404]).toContain((await otherPage.request.get(path, { headers: otherActor.headers })).status());
    expect([403,404]).toContain((await patch(otherActor, valid, await csrf(otherActor))).status());
    const token = await csrf(tutor);
    for (const invalid of [{ ...valid, expectedRevision: 7 }, { ...valid, expectedRevision: '-1' }, { ...valid, extra: true }]) {
      expect((await patch(tutor, invalid, token)).status()).toBe(400);
    }
    const page = tutor.page;
    await page.goto(`/tutor/classes/${lesson.id}`);
    const note = page.getByPlaceholder('Ghi chú kế hoạch bài dạy, nội dung cần củng cố buổi sau...');
    await expect(note).toHaveValue(initial);
    await note.fill(updated);
    const sent = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === path);
    await page.getByRole('button', { name: 'Lưu ghi chú riêng', exact: true }).click();
    const response = await sent;
    const body = response.request().postDataJSON();
    expect(body).toEqual({ privateNote: updated, expectedRevision: '7', operationId: expect.stringMatching(/^[a-f0-9-]{36}$/) });
    expect(response.status()).toBe(200);
    expect(await response.json()).toMatchObject({ lessonId: lesson.id, revision: '8' });
    await page.reload();
    await expect(note).toHaveValue(updated);
    expect((await patch(tutor, body, token)).status()).toBe(200);
    expect((await patch(tutor, { ...body, operationId: randomUUID() }, token)).status()).toBe(409);
    const changes = ['Bản ghi đồng thời thứ nhất.', 'Bản ghi đồng thời thứ hai.'].map(privateNote => ({ privateNote, expectedRevision:'8', operationId:randomUUID() }));
    const responses = await Promise.all(changes.map(data => patch(tutor, data, token)));
    expect(responses.map(result=>result.status()).sort()).toEqual([200,409]);
    const winner = responses.findIndex(result=>result.status()===200);
    const retry = await patch(tutor, changes[winner], token);
    expect(retry.status()).toBe(200);
    expect(await retry.json()).toMatchObject({ lessonId:lesson.id, revision:'9' });
    expect((await db.query('SELECT tutor_notes,note_revision::text AS revision FROM public.lesson_learning_records WHERE lesson_id=$1', [lesson.id])).rows)
      .toEqual([{ tutor_notes: changes[winner].privateNote, revision: '9' }]);
    const final = await tutor.page.request.get(path, { headers:tutor.headers });
    expect(await final.json()).toMatchObject({ privateNote:changes[winner].privateNote, revision:'9' });
    const conflictingDraft = 'Ghi chú chưa lưu khi cửa sổ này dùng phiên bản cũ.';
    await note.fill(conflictingDraft);
    const stale = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === path);
    await page.getByRole('button', { name: 'Lưu ghi chú riêng', exact: true }).click();
    expect((await stale).status()).toBe(409);
    await expect(page.getByText('Ghi chú đã được cập nhật ở phiên khác. Nội dung đang soạn vẫn được giữ.')).toBeVisible();
    await expect(note).toHaveValue(conflictingDraft);

    const outageId = '52c8b4f7-55c0-4ea7-a098-fa1d2733962e';
    await page.route(`**${path}`, route => route.request().method() === 'GET' ? route.fulfill({
      status: 500, headers: { 'X-Request-Id': outageId }, json: { code: 'INTERNAL_ERROR', requestId: outageId },
    }) : route.fallback());
    await page.reload();
    await expect(page.getByText(new RegExp(outageId))).toBeVisible();
    await expect(page.getByRole('button', { name: 'Lưu ghi chú riêng', exact: true })).toBeDisabled();
  } finally { await other.close(); await guest.close(); }
});
