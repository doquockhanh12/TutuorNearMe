import test from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const tutor = '10000000-0000-4000-8000-000000000010';
const learner = '10000000-0000-4000-8000-000000000001';
const requestId = '79000000-0000-4000-8000-000000000012';
const lessonId = '79000000-0000-4000-8000-000000000013';
const base = `/api/lessons/${lessonId}`;
const initial = 'Ghi chú riêng đang lưu.';
const updated = 'Chuẩn bị thêm bài ôn tập.';

test('LES-04 desktop uses the server note and revision, then reads the saved note after reload', { timeout: 30000 }, async () => {
  const browser = await browserFixture();
  try {
    const { page, context, pageErrors } = await scenario(browser, { role: 'tutor' });
    let note = initial;
    let revision = '7';
    const writes = [];
    const lesson = { id: lessonId, request_id: requestId, tutor_id: tutor, learner_id: learner,
      learning_title_snapshot: 'Buổi học trực tuyến', starts_at: '2030-12-09T03:00:00Z', ends_at: '2030-12-09T03:45:00Z',
      fee_per_session_minor: '180000', format: 'online', status: 'scheduled' };
    await context.route('**/api/**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const reply = json => route.fulfill({ json });
      if (request.method() === 'PATCH' && path === `${base}/notes`) {
        const body = request.postDataJSON();
        writes.push(body);
        if (body.expectedRevision !== revision) return route.fulfill({ status: 409, json: { code: 'CONFLICT' } });
        note = body.privateNote;
        revision = String(Number(revision) + 1);
        return reply({ lessonId, revision, updatedAt: '2030-12-01T00:00:00Z' });
      }
      if (request.method() !== 'GET') return route.fallback();
      if (path === '/api/lessons') return reply({ data: [lesson], meta: { page: 1, limit: 50, hasMore: false } });
      if (path === base) return reply(lesson);
      if (path === `${base}/notes`) return reply({ lessonId, privateNote: note, revision, updatedAt: '2030-12-01T00:00:00Z' });
      if (path === `/api/requests/${requestId}`) return reply({ id: requestId, tutor_id: tutor, learner_id: learner, status: 'accepted' });
      if (path === `${base}/completion`) return reply({ lessonId, status: 'scheduled', evidence: [], attendance: null });
      return route.fallback();
    });
    await page.goto(`/tutor/classes/${lessonId}`);
    const textarea = page.locator('textarea[placeholder*="ghi chú" i]');
    await expect(textarea).toHaveValue(initial);
    await textarea.fill(updated);
    await page.getByRole('button', { name: 'Lưu ghi chú riêng' }).click();
    await expect.poll(() => writes).toEqual([{ privateNote: updated, expectedRevision: '7',
      operationId: expect.stringMatching(/^[\da-f-]{36}$/i) }]);
    await expect(page.getByText('Phiên bản ghi chú: #8')).toBeVisible();
    await page.reload();
    await expect(textarea).toHaveValue(updated);
    expect(pageErrors).toEqual([]);
  } finally {
    await browser.close();
  }
});
