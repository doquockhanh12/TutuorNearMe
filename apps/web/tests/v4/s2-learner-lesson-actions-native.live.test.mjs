import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { approve, create, deposit, expectBound, launchedOfferings, learner, pathFor, post, total } from './s2-learner-direct-fixture.mjs';

test('LRN-35 native desktop reports absence for its scheduled lesson through the real API', { timeout: 100_000 }, async () => {
  const requestId = await create(launchedOfferings[0], 'Kiểm tra báo vắng cho một buổi học đã được xếp lịch.');
  await approve(requestId);
  await deposit(total);
  await post(learner, pathFor(requestId, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(requestId);
  const lesson = lessons[lessons.length - 1];
  expect(new Date(lesson.ends_at).getTime()).toBeGreaterThan(Date.now());
  const path = `/api/lessons/${lesson.id}/absence-notices`;
  const page = learner.page;
  await page.goto(`/learner/classes/${requestId}?lesson=${lesson.id}`);
  const panel = page.getByRole('region', { name: 'Báo vắng buổi học' });
  await expect(panel).toBeVisible();
  await panel.getByRole('button', { name: 'Báo vắng', exact: true }).click();
  const note = 'Có việc gia đình đột xuất nên không thể tham gia buổi học này.';
  await panel.getByLabel('Lý do báo vắng').fill(note);
  const sent = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === path);
  await panel.getByRole('button', { name: 'Gửi báo vắng' }).click();
  const response = await sent;
  expect(response.status()).toBe(201);
  expect(response.request().postDataJSON()).toMatchObject({ reasonCode: 'other', note, operationId: expect.any(String) });
  const result = await response.json();
  expect(result.lessonId).toBe(lesson.id);
  expect(result.notices).toEqual(expect.arrayContaining([expect.objectContaining({ actorRole: 'learner', status: 'reported', note })]));
  await expect(panel).toContainText('Đã gửi');
  await page.reload();
  await expect(panel).toContainText(note);
  await expect(panel.getByRole('button', { name: 'Báo vắng', exact: true })).toHaveCount(0);
  const read = await page.request.get(path, { headers: learner.headers });
  expect(read.status()).toBe(200);
  expect(await read.json()).toMatchObject({ lessonId: lesson.id, notices: expect.arrayContaining([
    expect.objectContaining({ actorRole: 'learner', status: 'reported', note }),
  ]) });
});
