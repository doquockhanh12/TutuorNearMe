import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

test('TUT-13 desktop Tutor timetable distinguishes source failure from an empty official week', async () => {
  const browser = await browserFixture();
  const { page, context, pageErrors } = await scenario(browser, { role: 'tutor' });
  const calls = [];
  const title = 'Buổi học tổng hợp từ API';
  const lessonId = 'a1300000-0000-4000-8000-000000000001';
  let unavailable = false;
  try {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Ho_Chi_Minh' });
    await page.clock.setFixedTime(new Date('2026-12-09T12:00:00+07:00'));
    page.on('request', request => {
      const { pathname } = new URL(request.url());
      if (/^\/api\/(?:lessons|tutors\/me\/availability)(?:\/|$)/.test(pathname)) calls.push({ pathname, method: request.method() });
    });
    await context.route('**/api/lessons?*', route => {
      const request = route.request();
      const url = new URL(request.url());
      assert.equal(request.method(), 'GET');
      assert.ok(url.searchParams.has('from') && url.searchParams.has('to'));
      if (unavailable) return route.fulfill({ status: 503, json: { message: 'Nguồn lịch chính thức tạm thời không phản hồi.' } });
      return route.fulfill({ json: { data: [{ id: lessonId, request_id: 'a1300000-0000-4000-8000-000000000002',
        tutor_id: '10000000-0000-4000-8000-000000000010', status: 'scheduled', format: 'online',
        starts_at: '2026-12-09T10:00:00Z', ends_at: '2026-12-09T10:45:00Z', learning_title_snapshot: title,
      }], meta: { page: 1, limit: 20, hasMore: false } } });
    });

    await page.goto('/tutor/timetable');
    const onlyLesson = page.getByRole('button', { name: new RegExp(title) });
    await expect(onlyLesson).toHaveCount(1);
    unavailable = true;
    await page.reload();
    await expect(page.getByRole('alert')).toContainText('Nguồn lịch chính thức tạm thời không phản hồi.');
    await expect(onlyLesson).toHaveCount(0);
    await expect(page.locator('.weekly-timeline-block')).toHaveCount(0);
    unavailable = false;
    await page.reload();
    await expect(onlyLesson).toHaveCount(1);
    await expect(page.getByRole('alert')).toHaveCount(0);
    assert.ok(calls.length >= 3);
    assert.ok(calls.every(call => call.pathname === '/api/lessons' && call.method === 'GET'));
    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
    await browser.close();
  }
});
