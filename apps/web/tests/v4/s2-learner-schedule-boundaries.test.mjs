import assert from 'node:assert/strict';
import test from 'node:test';
import { expect } from '@playwright/test';
import { canPlaceWeeklySlot, emptyWeeklySchedule, weeklyScheduleError } from '../../src/features/scheduling/weeklySchedule.js';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const schedule = (slots) => ({ ...emptyWeeklySchedule(), slots });

test('LRN-13 Learner can start at 06:00 and finish at 24:00 without crossing into the next day', () => {
  const fixtures = [
    { startsAt: '05:00', minute: 300, duration: 45, error: /06:00/ },
    { startsAt: '05:59', minute: 359, duration: 45, error: /06:00/ },
    { startsAt: '06:00', minute: 360, duration: 45, error: null },
    { startsAt: '23:15', minute: 1395, duration: 45, error: null },
    { startsAt: '23:45', minute: 1425, duration: 15, error: null },
    { startsAt: '23:46', minute: 1426, duration: 15, error: /24:00/ },
    { startsAt: '23:59', minute: 1439, duration: 15, error: /24:00/ },
    { startsAt: '24:00', minute: 1440, duration: 15, error: /giờ bắt đầu hợp lệ/ },
  ];

  for (const { startsAt, minute, duration, error } of fixtures) {
    const label = `${startsAt}, ${duration} phút`;
    const result = weeklyScheduleError(schedule([{ weekday: 7, startsAt }]), duration);
    if (error) assert.match(result, error, label);
    else assert.equal(result, '', label);
    assert.equal(canPlaceWeeklySlot([], 7, minute, duration), error === null, label);
  }
});

test('LRN-13 Learner accepts adjacent slots and independent weekdays and rejects a one-minute overlap', () => {
  const slots = Array.from({ length: 7 }, (_, index) => ({ weekday: index + 1, startsAt: '06:00' }));
  const adjacent = { weekday: 1, startsAt: '06:45' };
  const overlap = { weekday: 1, startsAt: '06:44' };

  assert.equal(weeklyScheduleError(schedule(slots), 45), '');
  assert.equal(weeklyScheduleError(schedule([...slots, adjacent]), 45), '');
  assert.match(weeklyScheduleError(schedule([...slots, overlap]), 45), /trùng nhau/);
  assert.equal(canPlaceWeeklySlot(slots, 1, 405, 45), true);
  assert.equal(canPlaceWeeklySlot(slots, 1, 404, 45), false);
  assert.equal(canPlaceWeeklySlot([slots[0]], 2, 404, 45), true);
});

test('LRN-13 desktop shows the lead-in band without creating a 05:00 slot', { timeout: 20000 }, async () => {
  const browser = await browserFixture();
  try {
    const { context, page, pageErrors, consoleErrors } = await scenario(browser, { role: 'learner' });
    await context.route('**/api/catalog/{disciplines,education-levels,skill-levels}', route => route.fulfill({ json: [] }));
    await page.goto('/learner/post-class');
    await page.getByRole('button', { name: 'Chỉnh sửa buổi học' }).click({ timeout: 5000 });
    const scheduleEditor = page.getByRole('dialog', { name: 'Thời khóa biểu học tập' });
    await expect(scheduleEditor.getByText('05:00', { exact: true })).toBeVisible();
    await expect(scheduleEditor.getByText('24:00', { exact: true })).toBeAttached();
    const leadInHours = scheduleEditor.locator('.weekly-timeline-hour.is-lead-in');
    await expect(leadInHours).toHaveCount(7);
    await expect(leadInHours.getByRole('button')).toHaveCount(0);
    const selections = scheduleEditor.getByRole('button', { name: /^Xóa buổi / });
    const before = await selections.count();
    const lane = leadInHours.first();
    await lane.scrollIntoViewIfNeeded({ timeout: 5000 });
    const area = await lane.boundingBox();
    assert.ok(area, '05:00 band has a desktop layout box');
    await page.mouse.click(area.x + area.width / 2, area.y + area.height / 2);
    await expect(selections).toHaveCount(before);
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(consoleErrors, []);
  } finally {
    await browser.close();
  }
});
