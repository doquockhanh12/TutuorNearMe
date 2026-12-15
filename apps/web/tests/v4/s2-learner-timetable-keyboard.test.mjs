import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const timetable = '/learner/schedule';
const currentStart = '2026-12-06T17:00:00.000Z';
const nextStart = '2026-12-13T17:00:00.000Z';
const relationship = '10000000-0000-4000-8000-000000000093';
const heldDate = new Date('2026-12-09T12:00:00+07:00');
const days = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'CN'];

function row(number, title, start, end, label = 'Đã xác nhận', status = 'scheduled') {
  const id = `10000000-0000-4000-8000-0000000000${number}`;
  return { expected: { id, title, label, date: start.slice(0, 10), time: `${start.slice(11, 16)}–${start.slice(0, 10) === end.slice(0, 10) ? end.slice(11, 16) : '24:00'}` },
    body: { id, request_id: relationship, tutor_id: '10000000-0000-4000-8000-000000000091',
      starts_at: start, ends_at: end, learning_title_snapshot: title, fee_per_session_minor: '180000', status, format: 'online' } };
}
const rows = [
  row(71, 'Đại số lớp thứ Hai A', '2026-12-07T06:00:00+07:00', '2026-12-07T06:45:00+07:00', 'Hoàn tất', 'completed'),
  row(72, 'Đại số lớp thứ Hai B', '2026-12-07T06:00:00+07:00', '2026-12-07T06:45:00+07:00', 'Đang diễn ra', 'in_progress'),
  row(73, 'Vật lý lớp thứ Ba', '2026-12-08T09:00:00+07:00', '2026-12-08T09:45:00+07:00'),
  row(74, 'Lịch sử lớp thứ Tư', '2026-12-09T11:00:00+07:00', '2026-12-09T11:45:00+07:00'),
  row(75, 'Địa lý lớp thứ Năm', '2026-12-10T13:00:00+07:00', '2026-12-10T13:45:00+07:00'),
  row(76, 'Hóa học lớp thứ Sáu', '2026-12-11T15:00:00+07:00', '2026-12-11T15:45:00+07:00'),
  row(77, 'Sinh học lớp thứ Bảy', '2026-12-12T17:00:00+07:00', '2026-12-12T17:45:00+07:00'),
  row(78, 'Ngữ văn cuối Chủ Nhật', '2026-12-13T23:15:00+07:00', '2026-12-14T00:00:00+07:00'),
];
const following = row(79, 'Lịch thuộc tuần sau', '2026-12-15T08:00:00+07:00', '2026-12-15T08:45:00+07:00');
const figures = resolve(process.env.S2_LRN31_SCREENSHOTS || 'tmp/s2-request-route-agent/lrn31-desktop');
const captureVideo = process.env.S2_LRN31_CAPTURE_VIDEO === '1';

const intersects = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

async function inspectAlignment(calendar) {
  return calendar.evaluate(element => {
    const heads = [...element.querySelectorAll('.weekly-timeline-day-head')];
    const columns = [...element.querySelectorAll('.weekly-timeline-column')];
    const rect = node => node.getBoundingClientRect();
    const offsets = heads.map((head, index) => Math.abs(rect(head).left - rect(columns[index]).left));
    return { count: columns.length, maxHeadOffset: Math.max(...offsets), x: element.scrollLeft, y: element.scrollTop,
      right: element.scrollWidth - element.clientWidth, bottom: element.scrollHeight - element.clientHeight };
  });
}

test('LRN-31 desktop Learner timetable preserves overlap lanes, keyboard details, and the 24:00 end', { timeout: 105_000 }, async () => {
  const browser = await browserFixture();
  await mkdir(figures, { recursive: true });
  const defects = [];
  try {
    for (const { width, theme } of [{ width: 1440, theme: 'light' }, { width: 1024, theme: 'dark' }]) {
      const fixtureBrowser = captureVideo ? { newContext: options => browser.newContext({
        ...options, recordVideo: { dir: figures, size: { width: 1024, height: 640 } },
      }) } : browser;
      const { page, context, pageErrors } = await scenario(fixtureBrowser, { role: 'learner' }, { width, theme });
      const video = page.video();
      try {
        const clock = await context.newCDPSession(page);
        await clock.send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Ho_Chi_Minh' });
        await page.clock.setFixedTime(heldDate);
        const network = [], writes = [];
        page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/api/lessons') && request.method() !== 'GET') writes.push(request.method()); });
        await page.route('**/api/lessons?*', route => {
          const request = route.request();
          const url = new URL(request.url());
          const from = url.searchParams.get('from'), to = url.searchParams.get('to');
          network.push({ from, to });
          const data = [...rows, following].map(row => row.body).filter(row => Date.parse(row.starts_at) >= Date.parse(from) && Date.parse(row.starts_at) <= Date.parse(to));
          return route.fulfill({ json: { data, meta: { page: 1, limit: 20, hasMore: false } } });
        });
        await page.route('**/api/lessons/*/completion', route => {
          const id = new URL(route.request().url()).pathname.split('/').at(-2);
          const lesson = rows.find(row => row.body.id === id)?.body;
          assert.ok(lesson, `Expected a completion read for a scheduled fixture lesson`);
          return route.fulfill({ json: { status: lesson.status === 'completed' ? 'completion_confirmed' : 'scheduled', evidence: [] } });
        });
        await page.goto(timetable);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        const calendar = page.locator('.weekly-timeline-scroll');
        const event = ({ expected }) => calendar.getByRole('button', { name: new RegExp(expected.title) });
        await expect(event(rows[0])).toBeVisible();
        await expect(calendar.locator('.weekly-timeline-day-head strong')).toHaveText(days);
        await expect(calendar.locator('.weekly-timeline-block-content')).toHaveCount(rows.length);
        const [first, second] = rows;
        const geometry = await inspectAlignment(calendar);
        assert.equal(geometry.count, 7);
        assert.ok(geometry.maxHeadOffset <= 1);
        await event(first).scrollIntoViewIfNeeded();
        await page.screenshot({ path: resolve(figures, `${theme}-${width}-overlap.png`) });
        const firstBox = await event(first).boundingBox(), secondBox = await event(second).boundingBox();
        assert.ok(!intersects(firstBox, secondBox) && Math.min(firstBox.width, secondBox.width) >= 110);
        assert.equal(firstBox.y, secondBox.y);
        const showMinutes = calendar.getByRole('button', { name: 'Mở chi tiết 06:00', exact: true });
        await showMinutes.click();
        assert.ok(!intersects(await event(first).boundingBox(), await event(second).boundingBox()));
        await calendar.getByRole('button', { name: 'Thu gọn 06:00', exact: true }).click();

        await page.getByRole('button', { name: 'Tuần sau', exact: true }).click();
        await expect(event(following)).toBeVisible();
        await expect(event(first)).toHaveCount(0);
        await page.getByRole('button', { name: 'Tuần trước', exact: true }).click();
        await expect(event(first)).toBeVisible();
        await expect(event(following)).toHaveCount(0);
        assert.ok(network.some(read => read.from === currentStart) && network.some(read => read.from === nextStart));

        await calendar.hover({ position: { x: 150, y: 150 } });
        await page.mouse.wheel(0, 4500);
        await expect.poll(async () => { const a = await inspectAlignment(calendar); return a.bottom - a.y; }).toBeLessThanOrEqual(2);
        await page.mouse.wheel(4500, 0);
        await expect.poll(async () => { const a = await inspectAlignment(calendar); return a.right - a.x; }).toBeLessThanOrEqual(2);
        await expect(calendar.getByText('CN', { exact: true })).toBeInViewport();
        await calendar.locator('.weekly-timeline-end').scrollIntoViewIfNeeded();
        await expect(calendar.locator('.weekly-timeline-end')).toHaveText('24:00');
        await expect(calendar.locator('.weekly-timeline-end')).toBeInViewport();
        await expect(event(rows.at(-1))).toBeInViewport();
        const after = await inspectAlignment(calendar);
        assert.ok(after.maxHeadOffset <= 1);

        await calendar.focus();
        const visited = [];
        for (let steps = 0; steps < 42 && visited.length < rows.length; steps += 1) {
          await page.keyboard.press('Tab');
          const focusedTitle = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') || '');
          const fixture = rows.find(({ expected }) => focusedTitle.startsWith(expected.title));
          if (!fixture) continue;
          const { expected } = fixture;
          assert.ok(focusedTitle.includes(expected.label) && focusedTitle.includes(expected.date) && focusedTitle.includes(expected.time), focusedTitle);
          await page.keyboard.press('Enter');
          const detail = page.getByRole('dialog', { name: expected.title, exact: true });
          await expect(detail).toBeVisible();
          await expect(detail.getByText(expected.label, { exact: true }).first()).toBeVisible();
          await expect(detail.locator('.lesson-info-meta')).toContainText(expected.time.replace('–', ' – '));
          await expect(detail.getByText(fixture.body.status === 'completed' ? 'Đã xác nhận hoàn thành' : 'Chưa có thông tin về thời hạn phản hồi', { exact: true })).toBeVisible();
          const close = detail.getByRole('button', { name: 'Đóng cửa sổ' });
          const title = detail.getByRole('heading', { name: expected.title });
          if (intersects(await close.boundingBox(), await title.boundingBox())) defects.push(`${theme} ${width}: close button overlaps the ${expected.title} heading`);
          if (visited.length === 0) await page.screenshot({ path: resolve(figures, `${theme}-${width}-modal.png`) });
          await page.keyboard.press('Escape');
          await expect(detail).toHaveCount(0);
          await expect(event(fixture)).toBeFocused();
          visited.push(expected.title);
        }
        assert.deepEqual(visited, rows.map(row => row.expected.title));
        expect(pageErrors).toEqual([]);
        expect(writes).toEqual([]);
        console.log(`LRN-31 ${width}×900 ${theme} ${JSON.stringify({ geometry, after, overlapWidths: [firstBox.width, secondBox.width], keyboardVisited: visited.length, clips: defects.filter(defect => defect.includes(theme)).length })}`);
      } finally {
        await context.close();
        if (video) await video.saveAs(resolve(figures, `${theme}-${width}-keyboard.webm`));
      }
    }
  } finally {
    await browser.close();
  }
  assert.deepEqual(defects, [], 'The detail close control must leave the lesson title readable');
});
