import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { approve, create, db, deposit, expectBound, launchedOfferings, learner, live, pathFor, post, responseFor,
  total, tutor } from './s2-learner-direct-fixture.mjs';
import { seedAccount, signIn } from './s2-live/marketplace-fixture.mjs';

test('API-111 desktop reads the scoped scheduling receipt and recovers after an isolated 503', { timeout: 120000 }, async () => {
  const id = await create(launchedOfferings[0], 'Kiểm tra xem trạng thái xếp lịch trên Website.');
  await approve(id);
  await deposit(total);
  const url = pathFor(id, 'scheduling');
  const page = learner.page;
  const fixtureRequestId = '3e2cd851-8ee1-4b0e-844a-6a3a484def72';
  const guest = await learner.context.browser().newContext({ baseURL: live.origin });
  const outsider = await learner.context.browser().newContext({ baseURL: live.origin,
    viewport: { width: 1440, height: 900 }, timezoneId: 'Asia/Ho_Chi_Minh' });
  await live.scheduling.pause();
  try {
    const funded = await post(learner, pathFor(id, 'fund'), { operationId: randomUUID() }, 200);
    const read = (actor, endpoint = url) => actor.page.request.get(endpoint, { headers: actor.headers });
    for (const actor of [learner, tutor]) {
      const result = await read(actor);
      expect(result.status()).toBe(200);
      const receipt = await result.json();
      expect(receipt).toMatchObject({ requestId: id, batchId: funded.scheduling.batchId, status: 'queued' });
      expect(Date.parse(receipt.closesAt) - Date.parse(receipt.openedAt)).toBe(1000);
    }
    expect((await guest.request.get(url)).status()).toBe(401);
    await outsider.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
    const other = await seedAccount(db, 'tutor', 'Gia sư không thuộc yêu cầu kiểm thử', 701);
    const otherPage = await outsider.newPage();
    const otherHeaders = await signIn(otherPage, other, 'tutor', '/tutor/requests');
    expect((await read({ page: otherPage, headers: otherHeaders })).status()).toBe(404);
    expect((await read(learner, pathFor(randomUUID(), 'scheduling'))).status()).toBe(404);

    const handleOutage = route => route.fulfill({ status: 503, headers: { 'X-Request-Id': fixtureRequestId },
      json: { statusCode: 503, code: 'SERVICE_UNAVAILABLE', requestId: fixtureRequestId } });
    await page.route(`**${url}`, handleOutage);
    const outage = responseFor(page, 'GET', url);
    await page.goto(`/requests/${id}`);
    expect((await outage).status()).toBe(503);
    await expect(page.getByText(new RegExp(fixtureRequestId))).toBeVisible();
    await expect(page.getByRole('link', { name: 'Mở chi tiết lớp học', exact: true })).toHaveCount(0);
    await page.unroute(`**${url}`, handleOutage);
    const recovered = responseFor(page, 'GET', url);
    await page.getByRole('button', { name: 'Kiểm tra kết quả ghép lớp' }).click();
    expect(await (await recovered).json()).toMatchObject({ requestId: id, status: 'queued' });
    await expect(page.getByText(new RegExp(fixtureRequestId))).toHaveCount(0);
  } finally {
    await live.scheduling.resume();
    await outsider.close();
    await guest.close();
  }
  const { lessons } = await expectBound(id);
  await expect(page.getByRole('link', { name: 'Mở chi tiết lớp học', exact: true })).toHaveAttribute('href', `/learner/classes/${id}`, { timeout: 12000 });
  await expect(page.getByRole('link', { name: 'Xem buổi học' })).toHaveCount(lessons.length);
});
