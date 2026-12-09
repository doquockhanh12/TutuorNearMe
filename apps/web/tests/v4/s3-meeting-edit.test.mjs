import test from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const tutor = '10000000-0000-4000-8000-000000000010';
const learner = '10000000-0000-4000-8000-000000000001';
const requestId = '79000000-0000-4000-8000-000000000012';
const lessonId = '79000000-0000-4000-8000-000000000013';
const initial = 'https://example.test/old-room';
const updated = 'https://example.test/new-room';
const list = data => ({ data, meta: { page: 1, limit: 50, hasMore: false } });

test('Tutor updates the selected online lesson room and sees the saved link after reload', { timeout: 30000 }, async () => {
  const browser = await browserFixture();
  try {
    const { page, context, pageErrors } = await scenario(browser, { role: 'tutor' });
    let meeting = initial;
    const writes = [];
    const lesson = () => ({ id: lessonId, request_id: requestId, tutor_id: tutor, learner_id: learner,
      learning_title_snapshot: 'Buổi học trực tuyến', starts_at: '2030-12-09T03:00:00.000Z', ends_at: '2030-12-09T03:45:00.000Z',
      fee_per_session_minor: '180000', format: 'online', status: 'scheduled', meeting_url: meeting });
    await context.route('**/api/**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (request.method() === 'PATCH' && path === `/api/lessons/${lessonId}/meeting-url`) {
        const body = request.postDataJSON();
        writes.push({ path, body });
        meeting = body.meetingUrl;
        return route.fulfill({ json: { lessonId, updatedAt: '2030-12-01T00:00:00.000Z' } });
      }
      if (request.method() !== 'GET') return route.fallback();
      const reply = json => route.fulfill({ json });
      if (path === '/api/lessons') return reply(list([lesson()]));
      if (path === `/api/lessons/${lessonId}`) return reply(lesson());
      if (path === `/api/requests/${requestId}`) return reply({ id: requestId, tutor_id: tutor, learner_id: learner, status: 'accepted', fee_per_session_minor: '180000' });
      if (path === `/api/lessons/${lessonId}/completion`) return reply({ lessonId, status: 'scheduled', completionWindow: null, teachingOutcome: { outcome: null }, attendance: null });
      return route.fallback();
    });
    await page.goto(`/tutor/classes/${lessonId}`);
    await expect(page.getByRole('link', { name: initial, exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Cập nhật liên kết phòng học' }).click({ timeout: 5000 });
    await page.getByLabel('Liên kết phòng học').fill(updated);
    await page.getByRole('button', { name: 'Lưu liên kết' }).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]).toEqual({ path: `/api/lessons/${lessonId}/meeting-url`, body: { meetingUrl: updated, operationId: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i) } });
    await page.reload();
    await expect(page.getByRole('link', { name: updated, exact: true })).toBeVisible();
    expect(pageErrors).toEqual([]);
  } finally {
    await browser.close();
  }
});
