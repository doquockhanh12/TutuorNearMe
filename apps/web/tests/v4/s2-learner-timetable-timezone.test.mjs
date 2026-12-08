import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const now = new Date('2026-12-06T18:30:00.000Z'); // Monday 01:30 in Vietnam, Sunday 18:30 in UTC.
const current = { from: '2026-12-06T17:00:00.000Z', to: '2026-12-13T16:59:59.999Z' };
const next = { from: '2026-12-13T17:00:00.000Z', to: '2026-12-20T16:59:59.999Z' };
const fixtureRows = [
  { id: '10000000-0000-4000-8000-000000000021', name: 'Buổi cuối tuần trước', start: '2026-12-06T23:15:00+07:00', end: '2026-12-07T00:00:00+07:00' },
  { id: '10000000-0000-4000-8000-000000000022', name: 'Buổi đầu tuần tổng hợp', start: '2026-12-06T23:00:00.000Z', end: '2026-12-06T23:45:00.000Z' },
  { id: '10000000-0000-4000-8000-000000000023', name: 'Buổi cuối tuần tổng hợp', start: '2026-12-13T23:15:00+07:00', end: '2026-12-14T00:00:00+07:00' },
  { id: '10000000-0000-4000-8000-000000000024', name: 'Buổi đầu tuần kế tiếp', start: '2026-12-13T23:00:00.000Z', end: '2026-12-13T23:45:00.000Z' },
].map(({ id, name, start, end }) => ({ id, status: 'scheduled', starts_at: start, ends_at: end, disciplines: { name } }));

test('LRN-30 desktop timetable uses the Vietnam week, date and hour regardless of the browser timezone', { timeout: 80_000 }, async () => {
  const browser = await browserFixture();
  const differences = [];
  try {
    for (const timezone of ['UTC', 'Asia/Ho_Chi_Minh']) {
      const { context, page, pageErrors } = await scenario(browser, { role: 'learner' });
      try {
        const session = await context.newCDPSession(page);
        await session.send('Emulation.setTimezoneOverride', { timezoneId: timezone });
        await page.clock.setFixedTime(now);
        const queries = [];
        await page.route('**/api/lessons?*', route => {
          const url = new URL(route.request().url());
          const from = url.searchParams.get('from'), to = url.searchParams.get('to');
          queries.push({ from, to });
          const matches = fixtureRows.filter(row => Date.parse(row.starts_at) >= Date.parse(from) && Date.parse(row.starts_at) <= Date.parse(to));
          return route.fulfill({ json: { data: matches, meta: { page: 1, limit: 20, hasMore: false } } });
        });
        const readsSchedule = response => new URL(response.url()).pathname === '/api/lessons' && response.status() === 200;
        await Promise.all([page.waitForResponse(readsSchedule), page.goto('/learner/schedule')]);
        const minutesBehindUtc = await page.evaluate(() => new Date().getTimezoneOffset());
        assert.equal(minutesBehindUtc, timezone === 'UTC' ? 0 : -420);
        const timeline = page.locator('.weekly-timeline');
        await expect(timeline).toBeVisible();
        await expect(timeline.locator('.weekly-timeline-end')).toHaveText('24:00');
        await expect(timeline.getByRole('button', { name: /Buổi đầu tuần tổng hợp|Buổi cuối tuần trước/ }).first()).toBeVisible();
        const firstWeek = {
          start: await timeline.getByRole('button', { name: /Buổi đầu tuần tổng hợp.*2026-12-07.*06:00–06:45/ }).count(),
          end: await timeline.getByRole('button', { name: /Buổi cuối tuần tổng hợp.*2026-12-13.*23:15–24:00/ }).count(),
          previous: await timeline.getByRole('button', { name: /Buổi cuối tuần trước/ }).count(),
          following: await timeline.getByRole('button', { name: /Buổi đầu tuần kế tiếp/ }).count(),
        };
        const currentQueries = queries.splice(0);
        await Promise.all([page.waitForResponse(readsSchedule), page.getByRole('button', { name: 'Tuần sau', exact: true }).click()]);
        await expect(timeline.getByRole('button', { name: /Buổi đầu tuần kế tiếp/ })).toBeVisible();
        const nextWeek = {
          start: await timeline.getByRole('button', { name: /Buổi đầu tuần kế tiếp.*2026-12-14.*06:00–06:45/ }).count(),
          previous: await timeline.getByRole('button', { name: /Buổi cuối tuần tổng hợp/ }).count(),
        };
        console.log(`LRN-30 ${timezone} desktop 1440×900 ${JSON.stringify({ currentQueries, firstWeek, nextQueries: queries, nextWeek })}`);
        if (!currentQueries.some(query => query.from === current.from && query.to === current.to)) differences.push(`${timezone}: current week query differs from Vietnam`);
        if (!queries.some(query => query.from === next.from && query.to === next.to)) differences.push(`${timezone}: next week query differs from Vietnam`);
        if (firstWeek.start !== 1 || firstWeek.end !== 1 || firstWeek.previous !== 0 || firstWeek.following !== 0) differences.push(`${timezone}: current week lesson labels or membership differ from Vietnam`);
        if (nextWeek.start !== 1 || nextWeek.previous !== 0) differences.push(`${timezone}: next week lesson labels or membership differ from Vietnam`);
        assert.deepEqual(pageErrors, []);
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
  assert.deepEqual(differences, [], 'Official lesson requests and calendar labels must use the same Vietnam week in both browser timezones');
});
