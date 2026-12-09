import { test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const learnerId = '10000000-0000-4000-8000-000000000001';
const tutorId = '10000000-0000-4000-8000-000000000010';
const requestId = '74000000-0000-4000-8000-000000000070';
const lessons = [1, 2].map(index => ({
  id: `74000000-0000-4000-8000-00000000007${index}`,
  request_id: requestId, learner_id: learnerId, tutor_id: tutorId,
  learning_title_snapshot: `Buổi học tổng hợp ${index}`, format: 'online', status: 'scheduled',
  starts_at: `2030-12-${10 + index}T10:00:00Z`, ends_at: `2030-12-${10 + index}T10:45:00Z`,
}));

for (const role of ['learner', 'tutor']) {
  test(`LES-26 ${role} aborts both reads for the previous lesson and recovers each panel independently`, { timeout: 35_000 }, async () => {
    const browser = await browserFixture();
    const oldReplies = Promise.withResolvers();
    try {
      const { page, context, pageErrors } = await scenario(browser, { role });
      const [first, second] = lessons;
      const initialReads = [];
      const cancelled = [];
      let invalid = true;
      const pathFor = (id, suffix) => `/api/lessons/${id}/${suffix}`;
      const pendingPaths = ['materials', 'completion'].map(suffix => pathFor(first.id, suffix));
      page.on('requestfailed', request => {
        const path = new URL(request.url()).pathname;
        if (pendingPaths.includes(path) && /ERR_ABORTED/i.test(request.failure()?.errorText || '')) cancelled.push(path);
      });
      await context.route('**/api/**', async route => {
        const { pathname } = new URL(route.request().url());
        const reply = json => route.fulfill({ json });
        if (pathname === '/api/lessons') return reply({ data: lessons, meta: { page: 1, limit: 50, hasMore: false } });
        if (pathname === `/api/classes/${requestId}`) return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
        if (pathname === `/api/requests/${requestId}`) return reply({ id: requestId, learner_id: learnerId, tutor_id: tutorId,
          status: 'accepted', fee_per_session_minor: '180000', disciplines: { name: 'Toán học' } });
        for (const [index, row] of lessons.entries()) {
          const base = `/api/lessons/${row.id}`;
          if (pathname === base) return reply(row);
          if (pathname === `${base}/notes`) return reply({ lessonId: row.id, privateNote: `Ghi chú buổi ${index + 1}`, revision: '1' });
          if (pathname === `${base}/no-show`) return reply({ lessonId: row.id, decisions: [], appeals: [] });
          if (pathname === `${base}/materials/${row.id}/submissions`) return reply({ items: [], page: 1, limit: 20,
            hasMore: false, submissionState: { canSubmit: false } });
          const suffix = pathname === `${base}/materials` ? 'materials' : pathname === `${base}/completion` ? 'completion' : null;
          if (!suffix) continue;
          if (row === first) {
            initialReads.push(pathname);
            await oldReplies.promise;
          }
          let data = suffix === 'materials'
            ? { items: [{ id: row.id, kind: 'homework', originalName: `Bài riêng buổi ${index + 1}.pdf`, submissionDeadlineAt: '2031-01-01T00:00:00Z' }] }
            : { lessonId: row.id, status: 'scheduled', evidence: [], attendance: null,
              teachingOutcome: { outcome: 'completed', assessment: `Nhận xét buổi ${index + 1}.` } };
          if (row === second && invalid) data = {};
          return reply(data).catch(error => {
            if (row !== first || !/abort|closed/i.test(error.message)) throw error;
          });
        }
        return route.fallback();
      });

      await page.goto(role === 'tutor' ? `/tutor/classes/${first.id}` : `/learner/classes/${requestId}?lesson=${first.id}`);
      await expect.poll(() => [...new Set(initialReads)].sort()).toEqual([...pendingPaths].sort());
      const secondButton = page.getByRole(role === 'tutor' ? 'tab' : 'button', { name: 'Buổi 2', exact: true });
      await secondButton.click();
      await expect.poll(() => [...new Set(cancelled)].sort()).toEqual([...pendingPaths].sort());
      const materials = page.locator(role === 'tutor' ? '.tutor-homework-panel' : '.session-block--homework');
      const completion = page.getByRole('region', { name: 'Xác nhận hoàn thành và minh chứng' });
      await expect(materials.getByRole('alert')).toContainText(/không hợp lệ/);
      await expect(completion.getByRole('alert')).toContainText(/không hợp lệ/);
      await expect(page.getByRole('main')).toBeVisible();
      await expect(secondButton).toBeVisible();

      invalid = false;
      await materials.getByRole('button', { name: 'Tải lại', exact: true }).click();
      await completion.getByRole('button', { name: 'Tải lại xác nhận', exact: true }).click();
      await expect(materials.getByText('Bài riêng buổi 2.pdf', { exact: true })).toBeVisible();
      await expect(completion).toContainText('Nhận xét buổi 2.');
      oldReplies.resolve();
      await expect(materials.getByText('Bài riêng buổi 1.pdf', { exact: true })).toHaveCount(0);
      await expect(materials.getByRole('alert')).toHaveCount(0);
      await expect(completion.getByRole('alert')).toHaveCount(0);
      expect(pageErrors).toEqual([]);
    } finally {
      oldReplies.resolve();
      await browser.close();
    }
  });
}
