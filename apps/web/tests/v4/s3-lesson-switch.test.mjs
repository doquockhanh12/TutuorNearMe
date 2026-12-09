import test from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

test('LES-26 a late note save for the first lesson cannot change the second lesson revision', { timeout: 30000 }, async () => {
  const browser = await browserFixture();
  const pending = Promise.withResolvers();
  try {
    const { page, context, pageErrors } = await scenario(browser, { role: 'tutor' });
    const tutor = '10000000-0000-4000-8000-000000000010';
    const learner = '10000000-0000-4000-8000-000000000001';
    const requestId = '79000000-0000-4000-8000-000000000040';
    const lessons = [41, 42].map((suffix, index) => ({
      id: `79000000-0000-4000-8000-0000000000${suffix}`,
      request_id: requestId,
      tutor_id: tutor,
      learner_id: learner,
      learning_title_snapshot: 'Kiểm tra ghi chú theo từng buổi',
      starts_at: `2030-12-${9 + index}T03:00:00Z`.replace('-9T', '-09T'),
      ends_at: `2030-12-${9 + index}T03:45:00Z`.replace('-9T', '-09T'),
      fee_per_session_minor: '180000',
      format: 'online',
      status: 'scheduled',
    }));
    const firstNote = 'Ghi chú riêng buổi thứ nhất.';
    const secondNote = 'Ghi chú riêng buổi thứ hai.';
    const writes = [];
    await context.route('**/api/**', async route => {
      const request = route.request();
      const { pathname } = new URL(request.url());
      if (pathname === '/api/lessons') return route.fulfill({ json: { data: lessons, meta: { page: 1, hasMore: false } } });
      if (pathname === `/api/requests/${requestId}`) return route.fulfill({ json: { id: requestId, tutor_id: tutor, learner_id: learner, status: 'accepted' } });
      for (const [index, lesson] of lessons.entries()) {
        const path = `/api/lessons/${lesson.id}`;
        if (pathname === path) return route.fulfill({ json: lesson });
        if (pathname === `${path}/completion`) return route.fulfill({ json: { lessonId: lesson.id, status: 'scheduled', evidence: [] } });
        if (pathname !== `${path}/notes`) continue;
        const revision = index === 0 ? '7' : '12';
        if (request.method() === 'GET') return route.fulfill({ json: { lessonId: lesson.id, privateNote: index === 0 ? firstNote : secondNote, revision } });
        if (request.method() !== 'PATCH') continue;
        const body = request.postDataJSON();
        writes.push({ id: lesson.id, ...body });
        if (index === 0) await pending.promise;
        if (body.expectedRevision !== revision) return route.fulfill({ status: 409, json: { code: 'CONFLICT' } });
        return route.fulfill({ json: { lessonId: lesson.id, revision: String(Number(revision) + 1) } });
      }
      return route.fallback();
    });

    await page.goto(`/tutor/classes/${lessons[0].id}`);
    const textarea = page.locator('textarea[placeholder*="ghi chú" i]');
    const save = page.getByRole('button', { name: 'Lưu ghi chú riêng' });
    await expect(textarea).toHaveValue(firstNote);
    await textarea.fill('Bản nháp riêng cho buổi thứ nhất.');
    await save.click();
    await expect.poll(() => writes.length).toBe(1);

    await page.getByRole('tab', { name: 'Buổi 2' }).click();
    await expect(textarea).toHaveValue(secondNote);
    await expect(page.getByText('Phiên bản ghi chú: #12')).toBeVisible();

    const response = page.waitForResponse(res => res.request().method() === 'PATCH' && new URL(res.url()).pathname === `/api/lessons/${lessons[0].id}/notes`);
    pending.resolve();
    await response;
    await textarea.fill('Bản nháp riêng cho buổi thứ hai.');
    await save.click();
    await expect.poll(() => writes[1]).toMatchObject({ id: lessons[1].id, privateNote: 'Bản nháp riêng cho buổi thứ hai.', expectedRevision: '12' });
    await expect(page.getByText('Phiên bản ghi chú: #13')).toBeVisible();
    expect(pageErrors).toEqual([]);
  } finally {
    pending.resolve();
    await browser.close();
  }
});
