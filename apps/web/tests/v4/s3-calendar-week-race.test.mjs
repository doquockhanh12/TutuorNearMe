import test from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const week = [7, 14, 21, 28].map(day => new Date(`2026-12-${String(day).padStart(2, '0')}T00:00:00+07:00`).toISOString());
const tutorId = '10000000-0000-4000-8000-000000000010';
const learnerId = '10000000-0000-4000-8000-000000000001';
const requestId = '73000000-0000-4000-8000-000000000040';
const lesson = (ordinal, title, date, hour) => ({
  id: `73000000-0000-4000-8000-00000000004${ordinal}`,
  request_id: requestId,
  tutor_id: tutorId,
  learner_id: learnerId,
  learning_title_snapshot: title,
  disciplines: { name: title },
  starts_at: new Date(`${date}T${hour}:00:00+07:00`).toISOString(),
  ends_at: new Date(`${date}T${hour}:45:00+07:00`).toISOString(),
  fee_per_session_minor: '180000',
  format: 'online',
  status: 'scheduled',
});

for (const [role, path] of [['tutor', '/tutor/timetable'], ['learner', '/learner/schedule']]) {
  test(`TF-CAL-03 ${role} cancels a superseded week read and renders each boundary lesson once`, { timeout: 30_000 }, async () => {
    const browser = await browserFixture();
    const held = Promise.withResolvers();
    const original = lesson(1, 'Ôn tập tuần hiện tại', '2026-12-13', '21');
    const obsolete = lesson(2, 'Ôn tập tuần đã chuyển qua', '2026-12-14', '06');
    const next = [lesson(3, 'Đại số đầu tuần', '2026-12-21', '06'), lesson(4, 'Hình học cuối tuần', '2026-12-27', '21')];
    try {
      const { page, context, pageErrors } = await scenario(browser, { role });
      const session = await context.newCDPSession(page);
      await session.send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Ho_Chi_Minh' });
      await page.clock.setFixedTime(new Date('2026-12-08T09:00:00+07:00'));
      const reads = [];
      const requestedWeek = url => {
        const parsed = new URL(url);
        return parsed.pathname === '/api/lessons' ? parsed.searchParams.get('from') : null;
      };
      await context.route('**/api/lessons?*', async route => {
        const url = new URL(route.request().url());
        const from = requestedWeek(url);
        reads.push({ from, to: url.searchParams.get('to') });
        const data = from === week[1] ? [obsolete] : from === week[2] ? next : [original];
        if (from === week[1]) await held.promise;
        await route.fulfill({ json: { data, meta: { page: 1, limit: 20, hasMore: false } } }).catch(error => {
          if (!/closed|abort/i.test(error.message)) throw error;
        });
      });

      await page.goto(path);
      const timeline = page.locator('.weekly-timeline');
      await expect(timeline.getByRole('button', { name: /Ôn tập tuần hiện tại/ })).toHaveCount(1);
      const following = page.getByRole('button', { name: 'Tuần sau' });
      await following.click();
      await expect.poll(() => reads.some(query => query.from === week[1])).toBe(true);
      const cancelled = page.waitForEvent('requestfailed', { predicate: request => requestedWeek(request.url()) === week[1], timeout: 7_000 });
      const settled = cancelled.then(result => result, () => null);
      await following.click();
      await expect(timeline.getByRole('button', { name: /Đại số đầu tuần.*2026-12-21 06:00/ })).toHaveCount(1);
      await expect(timeline.getByRole('button', { name: /Hình học cuối tuần.*2026-12-27 21:00/ })).toHaveCount(1);
      expect((await settled)?.failure()?.errorText ?? 'The old week request was still pending').toMatch(/ERR_ABORTED/i);
      held.resolve();
      await expect(timeline.getByRole('button', { name: /Ôn tập tuần đã chuyển qua|Ôn tập tuần hiện tại/ })).toHaveCount(0);
      await expect(timeline.locator('.weekly-timeline-axis-band.is-lead-in').first()).toContainText('05:00');
      const selected = reads.find(query => query.from === week[2]);
      expect(Date.parse(selected.to)).toBe(Date.parse(week[3]) - (role === 'learner' ? 1 : 0));
      expect(pageErrors).toEqual([]);
    } finally {
      held.resolve();
      await browser.close();
    }
  });
}
