import { expect, test } from '@playwright/test';
import { resetDemo, login, logout } from './demoHelpers.js';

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
