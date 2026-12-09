import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { seedAccount, signIn } from './s2-live/marketplace-fixture.mjs';
import { approve, booking, create, db, deposit, expectBound, launchedOfferings, learner, live, pathFor, post, total, tutor } from './s2-learner-direct-fixture.mjs';

test('API-160 tutor updates a bound online lesson and guards ownership, CSRF and replay', { timeout: 120_000 }, async () => {
  const requestId = await create(launchedOfferings[0], 'Kiểm tra liên kết phòng học trực tuyến.');
  await approve(requestId);
  await deposit(total);
  await post(learner, pathFor(requestId, 'fund'), { operationId: randomUUID() }, 200);
  const before = await expectBound(requestId);
  const lesson = before.lessons[0];
  const path = `/api/lessons/${lesson.id}/meeting-url`;
  const room = 'https://room.example.test/first';
  const audit = async () => (await db.query("SELECT count(*)::int AS count FROM public.audit_logs WHERE entity_id=$1 AND action='lesson.meeting_url.updated'", [lesson.id])).rows[0].count;
  const stored = async () => (await db.query('SELECT meeting_url FROM public.lessons WHERE id=$1', [lesson.id])).rows[0].meeting_url;
  const csrf = async actor => (await (await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers })).json()).csrfToken;
  const patch = (actor, payload, token) => actor.page.request.patch(path, { headers: { ...actor.headers, Origin: live.origin, ...(token ? { 'X-CSRF-Token': token } : {}) }, data: payload });
  const valid = { operationId: randomUUID(), meetingUrl: 'https://room.example.test/rejected' };
  const browser = tutor.context.browser();
  const guest = await browser.newContext({ baseURL: live.origin });
  const other = await browser.newContext({ baseURL: live.origin });
  try {
    await other.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
    const otherPage = await other.newPage();
    const account = await seedAccount(db, 'tutor', 'Gia sư khác kiểm tra quyền', 667);
    const otherHeaders = await signIn(otherPage, account, 'tutor', '/tutor/requests');
    const otherTutor = { page: otherPage, headers: otherHeaders };
    const initialAudit = await audit();
    expect((await guest.request.patch(path, { data: valid })).status()).toBe(401);
    expect((await patch(tutor, valid)).status()).toBe(403);
    expect((await patch(learner, valid, await csrf(learner))).status()).toBe(403);
    expect([403, 404]).toContain((await patch(otherTutor, valid, await csrf(otherTutor))).status());
    const token = await csrf(tutor);
    expect((await tutor.page.request.patch(`/api/lessons/${randomUUID()}/meeting-url`, { headers: { ...tutor.headers, Origin: live.origin, 'X-CSRF-Token': token }, data: valid })).status()).toBe(404);
    expect((await patch(tutor, { ...valid, meetingUrl: 'invalid-url' }, token)).status()).toBe(400);
    expect((await patch(tutor, { ...valid, unexpected: true }, token)).status()).toBe(400);
    expect(await audit()).toBe(initialAudit);

    await tutor.page.goto(`/tutor/classes/${lesson.id}`);
    await expect(tutor.page.getByRole('alert')).toHaveCount(0);
    await tutor.page.getByRole('button', { name: 'Cập nhật liên kết phòng học' }).click();
    await tutor.page.getByLabel('Liên kết phòng học').fill(room);
    const mutation = tutor.page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === path);
    await tutor.page.getByRole('button', { name: 'Lưu liên kết' }).click();
    const result = await mutation;
    expect(result.status(), JSON.stringify({ body: await result.json(), owner: (await db.query('SELECT tutor_id FROM public.lessons WHERE id=$1', [lesson.id])).rows[0], tutorId: tutor.tutorId })).toBe(200);
    await expect(tutor.page.getByRole('status').filter({ hasText: 'Đã lưu liên kết phòng học' })).toBeVisible();
    expect(await stored()).toBe(room);
    const tutorRead = await tutor.page.request.get(`/api/lessons/${lesson.id}`, { headers: tutor.headers });
    expect(tutorRead.status()).toBe(200);
    expect((await tutorRead.json()).meeting_url).toBeNull();
    const learnerRead = await learner.page.request.get(`/api/lessons/${lesson.id}`, { headers: learner.headers });
    expect(learnerRead.status()).toBe(200);
    expect((await learnerRead.json()).meeting_url).toBe(room);

    const replay = { operationId: randomUUID(), meetingUrl: 'https://room.example.test/replayed' };
    const auditBeforeReplay = await audit();
    const responses = await Promise.all([patch(tutor, replay, token), patch(tutor, replay, token)]);
    expect(responses.map(response => response.status())).toEqual([200, 200]);
    expect((await patch(tutor, replay, token)).status()).toBe(200);
    expect(await stored()).toBe(replay.meetingUrl);
    expect(await audit()).toBe(auditBeforeReplay + 1);
    expect((await booking(requestId)).ledger).toEqual(before.ledger);
  } finally {
    await other.close();
    await guest.close();
  }
});
