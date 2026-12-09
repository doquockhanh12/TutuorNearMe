import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const timetable = '/tutor/timetable';
const aliases = ['/tutor/schedule', '/tutor/availability', '/tutor/lessons'];
const activeProfile = '10000000-0000-4000-8000-000000000010';
const outsideProfile = '10000000-0000-4000-8000-000000000039';
const relationship = '10000000-0000-4000-8000-000000000040';
const fixedClock = new Date('2026-12-09T12:00:00+07:00');
const days = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'CN'];
function fixture(id, name, start, end, status = 'scheduled', tutorId = activeProfile) {
  return { id: `10000000-0000-4000-8000-0000000000${id}`, tutor_id: tutorId, request_id: relationship,
    learning_title_snapshot: name, users: { display_name: 'Học viên tổng hợp' }, fee_per_session_minor: '180000',
    starts_at: start, ends_at: end, format: 'online', status };
}
const adjacent = [
  fixture('42', 'Buổi đầu 06 giờ', '2026-12-07T06:00:00+07:00', '2026-12-07T06:45:00+07:00', 'completed'),
  fixture('43', 'Buổi kế ngay sau', '2026-12-07T06:45:00+07:00', '2026-12-07T07:30:00+07:00', 'in_progress'),
];
const final = fixture('44', 'Buổi kết thúc 24 giờ', '2026-12-13T23:15:00+07:00', '2026-12-14T00:00:00+07:00');
const previous = fixture('41', 'Buổi tuần trước', '2026-12-06T10:00:00+07:00', '2026-12-06T10:45:00+07:00');
const next = fixture('45', 'Buổi tuần sau', '2026-12-15T18:00:00+07:00', '2026-12-15T18:45:00+07:00');
const other = fixture('46', 'Buổi của Gia sư khác', '2026-12-08T12:00:00+07:00', '2026-12-08T12:45:00+07:00', 'scheduled', outsideProfile);
const rows = [previous, ...adjacent, final, next, other];

async function assertLayout(calendar) {
  await expect(calendar.locator('.weekly-timeline-day-head strong')).toHaveText(days);
  await expect(calendar.locator('.weekly-timeline-column')).toHaveCount(7);
  await expect(calendar.locator('.weekly-timeline-axis-band.is-lead-in .weekly-timeline-axis-main span').first()).toHaveText('05:00');
  await expect(calendar.locator('.weekly-timeline-axis-band:not(.is-lead-in) .weekly-timeline-axis-main span').first()).toHaveText('06:00');
  await expect(calendar.locator('.weekly-timeline-hour.is-lead-in')).toHaveCount(7);
  await expect(calendar.locator('.weekly-timeline-end')).toHaveText('24:00');
  const geometry = await calendar.evaluate(element => {
    const rects = selector => [...element.querySelectorAll(selector)].map(item => item.getBoundingClientRect());
    const heads = rects('.weekly-timeline-day-head');
    const columns = rects('.weekly-timeline-column');
    const buffer = element.querySelector('.weekly-timeline-axis-band.is-lead-in').getBoundingClientRect();
    const firstHour = element.querySelector('.weekly-timeline-axis-band:not(.is-lead-in)').getBoundingClientRect();
    const titles = [...element.querySelectorAll('.weekly-timeline-block-middle strong')];
    return { maximumOffset: Math.max(...heads.map((head, index) => Math.abs(head.left - columns[index].left))),
      sameLeadHeight: Math.abs(buffer.height - firstHour.height) <= 1,
      sameLeadEnd: Math.abs(buffer.bottom - firstHour.top) <= 1,
      titleSizes: titles.map(title => Number.parseFloat(getComputedStyle(title).fontSize)) };
  });
  assert.ok(geometry.maximumOffset <= 1 && geometry.sameLeadHeight && geometry.sameLeadEnd);
  assert.ok(geometry.titleSizes.length >= 2 && geometry.titleSizes.every(size => size >= 11));
  for (const selector of ['.weekly-timeline-day-head button', '.weekly-timeline-time-target', '.weekly-timeline-remove', '[draggable="true"]']) {
    await expect(calendar.locator(selector)).toHaveCount(0);
  }
  await expect(calendar.getByRole('button', { name: /thêm lịch|sửa lịch|kéo buổi|mở lịch rảnh/i })).toHaveCount(0);
  await expect(calendar.locator('.weekly-timeline-axis-main button')).toHaveCount(18);
  return geometry;
}

test('TUT-14 desktop Tutor has a read-only seven-day schedule and keyboard class-detail navigation', { timeout: 90_000 }, async () => {
  const browser = await browserFixture();
  const missingLinks = [];
  try {
    for (const { width, theme } of [{ width: 1440, theme: 'light' }, { width: 1024, theme: 'dark' }]) {
      const { context, page, pageErrors } = await scenario(browser, { role: 'tutor' }, { width, theme });
      try {
        const session = await context.newCDPSession(page);
        await session.send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Ho_Chi_Minh' });
        await page.clock.setFixedTime(fixedClock);
        const requests = [], writes = [];
        page.on('request', request => {
          const path = new URL(request.url()).pathname;
          if (/\/api\/(?:lessons|tutors\/me\/availability)(?:\/|$)/.test(path) && request.method() !== 'GET') writes.push({ path, method: request.method() });
        });
        await page.route('**/api/lessons?*', route => {
          const request = route.request();
          const url = new URL(request.url());
          const from = url.searchParams.get('from'), to = url.searchParams.get('to'), relationshipId = url.searchParams.get('relationshipId');
          requests.push({ from, to, relationshipId, scoped: Boolean(request.headers()['x-account-id'] && request.headers()['x-account-context']) });
          const data = from && to ? rows.filter(row => Date.parse(row.starts_at) >= Date.parse(from) && Date.parse(row.starts_at) < Date.parse(to))
            : rows.filter(row => [row.id, row.request_id].includes(relationshipId) && row.tutor_id === activeProfile);
          return route.fulfill({ json: { data, meta: { page: 1, limit: 20, hasMore: false } } });
        });
        await page.route('**/api/lessons/*/notes', route => route.fulfill({ json: { privateNote: '', revision: 1 } }));
        const calendar = page.getByRole('region', { name: /Lịch dạy chính thức của gia sư/ });
        const event = row => calendar.getByRole('button', { name: new RegExp(row.learning_title_snapshot) });
        for (const path of [timetable, ...aliases]) {
          await page.goto(path);
          await expect(page).toHaveURL(url => url.pathname === timetable);
          await expect(event(adjacent[0])).toBeVisible();
          await page.reload();
          await expect(page).toHaveURL(url => url.pathname === timetable);
          await expect(event(adjacent[0])).toBeVisible();
        }
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        const geometry = await assertLayout(calendar);
        await expect(event(other)).toHaveCount(0);
        await expect(event(adjacent[0])).toHaveAccessibleName(/Hoàn tất.*2026-12-07.*06:00–06:45/);
        await expect(event(adjacent[1])).toHaveAccessibleName(/Đang diễn ra.*2026-12-07.*06:45–07:30/);
        await expect(event(final)).toHaveAccessibleName(/2026-12-13.*23:15–24:00/);
        const nextWeek = page.getByRole('button', { name: 'Tuần sau', exact: true });
        await nextWeek.click();
        await expect(event(next)).toBeVisible();
        await expect(event(final)).toHaveCount(0);
        await page.getByRole('button', { name: 'Trở về hiện tại', exact: true }).click();
        await expect(event(final)).toBeVisible();
        await page.getByRole('button', { name: 'Tuần trước', exact: true }).click();
        await expect(event(previous)).toBeVisible();
        await page.getByRole('button', { name: 'Trở về hiện tại', exact: true }).click();
        await expect(event(final)).toBeVisible();
        await calendar.focus();
        await page.keyboard.press('End');
        await expect.poll(() => calendar.evaluate(element => element.scrollHeight - element.scrollTop - element.clientHeight)).toBeLessThanOrEqual(2);
        await expect(calendar.locator('.weekly-timeline-end')).toBeInViewport();
        await expect(event(final)).toBeInViewport();

        for (const row of [...adjacent, final]) {
          const block = event(row);
          await block.focus();
          await page.keyboard.press('Enter');
          const detail = page.getByRole('dialog', { name: 'Chi tiết lớp học' });
          await expect(detail).toBeVisible();
          await expect(detail.getByText(row.learning_title_snapshot, { exact: true })).toBeVisible();
          const detailLink = detail.getByRole('link', { name: /chi tiết lớp/i });
          if (await detailLink.count() === 0) missingLinks.push({ width, theme, lesson: row.learning_title_snapshot });
          else await expect(detailLink).toHaveAttribute('href', `/tutor/classes/${row.id}`);
          await page.keyboard.press('Escape');
          await expect(detail).toHaveCount(0);
          await expect(block).toBeFocused();
        }
        if (!missingLinks.some(failure => failure.width === width)) {
          await event(final).focus();
          await page.keyboard.press('Enter');
          const detail = page.getByRole('dialog', { name: 'Chi tiết lớp học' });
          const link = detail.getByRole('link', { name: /chi tiết lớp/i });
          await link.focus();
          await page.keyboard.press('Enter');
          await expect(page).toHaveURL(url => url.pathname === `/tutor/classes/${final.id}`);
          await expect(page.locator('.tutor-lesson-milestones').getByRole('tab')).toHaveCount(5);
          await expect(page.getByRole('tab', { name: 'Buổi 4', exact: true })).toHaveAttribute('aria-selected', 'true');
          await expect(page.getByRole('heading', { name: /Buổi 4: Buổi kết thúc 24 giờ/ })).toBeVisible();
          expect(requests.some(read => read.relationshipId === final.id)).toBe(true);
          expect(requests.some(read => read.relationshipId === relationship)).toBe(true);
          await page.goBack();
          await expect(page).toHaveURL(url => url.pathname === timetable);
          await expect(event(final)).toBeVisible();
        }
        expect(requests.length).toBeGreaterThan(3);
        expect(requests.every(read => read.scoped)).toBe(true);
        expect(requests.some(read => read.from === '2026-11-29T17:00:00.000Z')).toBe(true);
        expect(requests.some(read => read.from === '2026-12-06T17:00:00.000Z')).toBe(true);
        expect(requests.some(read => read.from === '2026-12-13T17:00:00.000Z')).toBe(true);
        expect(writes).toEqual([]);
        expect(pageErrors).toEqual([]);
        console.log(`TUT-14 ${width}×900 ${theme} ${JSON.stringify({ geometry, aliases: aliases.length, scopedReads: requests.length, writes: writes.length,
          openedLessons: 3, missingLinks: missingLinks.filter(failure => failure.width === width).length })}`);
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
  assert.deepEqual(missingLinks, [], 'Every Tutor timetable lesson dialog must expose a keyboard-accessible link to its class');
});
