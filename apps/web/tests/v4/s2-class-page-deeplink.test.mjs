import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const learnerId = '10000000-0000-4000-8000-000000000001';
const classId = '74000000-0000-4000-8000-000000000001';
const requestId = '74000000-0000-4000-8000-000000000002';
const classPost = { id: classId, request_id: requestId, status: 'matched', moderation_status: 'approved',
  title: 'Lớp tổng hợp nhiều buổi', format: 'online', feePerSessionMinor: '180000', disciplines: { name: 'Toán tổng hợp' } };
const matchedRequest = { id: requestId, learner_id: learnerId, status: 'accepted',
  fee_per_session_minor: '180000', disciplines: classPost.disciplines };
const lessons = Array.from({ length: 51 }, (_, index) => ({
  id: `74000000-0000-4000-8000-000000001${String(index + 1).padStart(3, '0')}`,
  request_id: requestId, learner_id: learnerId, status: 'scheduled', format: 'online', fee_per_session_minor: '180000',
  starts_at: new Date(Date.UTC(2026, 11, index + 1, 10)).toISOString(),
  ends_at: new Date(Date.UTC(2026, 11, index + 1, 10, 45)).toISOString(),
}));

let browser;
before(async () => { browser = await browserFixture(); });
after(async () => { await browser?.close(); });

test('LRN-29 detail opens Lesson 51 from page 2 and can pick Lesson 50 after reload', async () => {
  const { context, page } = await scenario(browser, { role: 'learner' });
  const pages = [];
  await page.route(`**/api/classes/${classId}`, route => route.fulfill({ json: classPost }));
  await page.route(`**/api/requests/${requestId}`, route => route.fulfill({ json: matchedRequest }));
  await page.route('**/api/lessons?*', route => {
    const query = new URL(route.request().url()).searchParams;
    assert.equal(query.get('requestId'), requestId);
    const page = Number(query.get('page'));
    const limit = Number(query.get('limit'));
    pages.push(page);
    const index = (page - 1) * limit;
    return route.fulfill({ json: { data: lessons.slice(index, index + limit), meta: {
      page, limit, hasMore: index + limit < lessons.length,
    } } });
  });
  try {
    await page.goto(`/learner/classes/${classId}?lesson=${lessons.at(-1).id}`);
    await expect(page.locator('.session-scrubber-badge')).toContainText('0 / 51 buổi hoàn tất');
    await expect(page.locator('.session-scrubber-current-label')).toContainText('Buổi 51 / 51');
    await page.reload();
    await expect(page.locator('.session-scrubber-current-label')).toContainText('Buổi 51 / 51');
    await page.getByRole('button', { name: 'Buổi 50', exact: true }).click();
    await expect(page.locator('.session-scrubber-current-label')).toContainText('Buổi 50 / 51');
    assert.deepEqual(pages, [1, 2, 1, 2]);
  } finally { await context.close(); }
});
