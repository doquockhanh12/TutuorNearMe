import { expect, test } from '@playwright/test';
import { resetDemo, login, logout } from './demoHelpers.js';
import { DOMAIN_STORAGE_KEY } from '../../src/features/domain/demoDomain.js';

test.beforeEach(async ({ page }) => resetDemo(page));

async function expectNoPageOverflow(page, route) {
  await page.goto(route);
  await expect(page.locator('main')).toBeVisible();
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
  }));
  expect(dimensions.content, `horizontal page overflow at ${route}`).toBeLessThanOrEqual(dimensions.viewport);
}

test('Learner and Tutor screens avoid page overflow at mobile width', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, 'minhanh', '/learner/search');

  for (const route of [
    '/learner/search',
    '/tutors/mai-anh',
    '/requests',
    '/requests/demo-02',
    '/learner/dashboard',

  ]) {
    await expectNoPageOverflow(page, route);
  }

  await logout(page);
  await login(page, 'giabao', '/tutor/dashboard');

  for (const route of [
    '/tutor/dashboard',
    '/tutor/profile',
    '/tutor/timetable',
    '/tutor/requests',
    '/tutor/requests/req-3',
    '/tutor/find-students',

  ]) {
    await expectNoPageOverflow(page, route);
  }

  await page.goto('/tutor/timetable');
  await page.locator('.weekly-timeline-block.lesson button').first().click();
  await expect(page.getByRole('dialog', { name: 'Chi tiết lớp học' })).toBeVisible();
  await expect(page.getByLabel('Ghi chú cho lớp học')).toBeVisible();
});

test('Learner weekly calendar does not offer past dates as selectable sessions', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.clock.setSystemTime(new Date('2026-10-05T18:00:00+07:00'));
  await login(page, 'minhanh', '/learner/search');
  await page.goto('/tutors/gia-huy');
  await expect(page.getByRole('heading', { name: 'Lịch rảnh trong tuần' })).toBeVisible();
  const endedToday = page.getByRole('button', { name: /06\/10.*19:00–20:30/ });
  await expect(endedToday).toBeEnabled();

  await page.clock.setSystemTime(new Date('2026-10-06T20:31:00+07:00'));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Lịch rảnh trong tuần' })).toBeVisible();
  await expect(page.getByRole('button', { name: /06\/10.*19:00–20:30/ })).toBeDisabled();

  await page.getByRole('button', { name: 'Tuần trước', exact: true }).click();
  const pastWeekSessions = page.locator('.profile-session-table button');
  const pastLabels = await pastWeekSessions.evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')));
  expect(pastLabels.length).toBeGreaterThan(0);
  for (const button of await pastWeekSessions.all()) await expect(button).toBeDisabled();
});

test('Learner schedule counts future scheduled lessons and excludes cancelled lessons from upcoming', async ({ page }) => {
  await login(page, 'minhanh', '/learner/schedule');
  const proofTitles = await page.evaluate((key) => {
    const state = JSON.parse(localStorage.getItem(key));
    const baseLesson = state.lessons.find((lesson) => lesson.learnerId === 'demo-learner');
    if (!baseLesson) throw new Error('Expected an owned learner lesson in the demo fixture');
    const proofLessons = [
      ['scheduled-upcoming-proof', 17, 'scheduled', 'Buổi học đã lên lịch ngày mai'],
      ['confirmed-upcoming-proof', 18, 'confirmed', 'Buổi học đã xác nhận ngày mai'],
      ['upcoming-status-proof', 19, 'upcoming', 'Buổi học sắp tới ngày mai'],
      ['cancelled-upcoming-proof', 20, 'cancelled', 'Buổi học đã hủy'],
    ].map(([id, hour, status, subject]) => ({
      ...baseLesson,
      id,
      classPostId: null,
      requestId: null,
      date: '2026-10-06',
      start: hour * 60,
      end: hour * 60 + 45,
      startsAt: `2026-10-06T${String(hour).padStart(2, '0')}:00:00+07:00`,
      endsAt: `2026-10-06T${String(hour).padStart(2, '0')}:45:00+07:00`,
      sessionIndex: 1,
      totalSessions: 1,
      status,
      subject,
    }));
    state.lessons = state.lessons.filter((lesson) => lesson.learnerId !== 'demo-learner');
    state.lessons.push(...proofLessons);
    localStorage.setItem(key, JSON.stringify(state));
    return proofLessons.map((lesson) => lesson.subject);
  }, DOMAIN_STORAGE_KEY);
  await page.reload();

  const metrics = page.locator('.stitch-schedule-metrics > div');
  await expect(metrics.nth(0).locator('strong')).toHaveText('3');
  await expect(metrics.nth(1).locator('strong')).toHaveText('3');
  const upcomingItems = page.locator('.stitch-schedule-bottom .stitch-upcoming');
  await expect(upcomingItems).toHaveCount(3);
  for (const title of proofTitles.slice(0, 3)) await expect(upcomingItems.filter({ hasText: title })).toHaveCount(1);
  const timeline = page.locator('.weekly-timeline');
  for (const [index, title] of proofTitles.slice(0, 3).entries()) {
    const hour = 17 + index;
    await expect(timeline.getByRole('button', { name: new RegExp(`${title}.*2026-10-06 ${String(hour).padStart(2, '0')}:00`) })).toHaveCount(1);
  }
  await expect(timeline.getByRole('button', { name: /Buổi học đã hủy.*Đã hủy.*2026-10-06 20:00/ })).toHaveCount(1);
  await expect(upcomingItems.filter({ hasText: proofTitles[3] })).toHaveCount(0);
});
