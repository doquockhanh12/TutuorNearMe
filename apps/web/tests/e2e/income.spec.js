import { test, expect } from '@playwright/test';
import { login, resetDemo } from './demoHelpers.js';
import { demoReferenceData } from '../../src/data/demoReferenceData.js';
import { createDemoState, updateDomainSystemSettings } from '../../src/features/domain/demoDomain.js';
import { makeDemoSettledClass } from '../demoCloseoutFixture.js';

test('INCOME-COMP-003 Tutor sidebar Income shows derived October summary, six-month values and exact eligible details', async ({ page }) => {
  await resetDemo(page);
  await login(page, 'giabao', '/tutor/dashboard');
  await expect(page.locator('#tutor-income')).toContainText('594.000đ');
  await expect(page.locator('#tutor-income')).toContainText('Tháng 10/2026');
  await page.locator('#tutor-income').getByRole('link', { name: 'Xem thêm' }).click();
  await expect(page).toHaveURL(/\/tutor\/wallet\?tab=income$/);
  await expect(page.getByRole('heading', { name: 'Thu nhập', exact: true })).toBeVisible();

  const summary = page.getByLabel('Tổng quan thu nhập tháng hiện tại');
  await expect(summary).toContainText('594.000 đ');
  await expect(summary).toContainText('Tiếng Anh');
  await expect(summary).toContainText('396.000 đ · 2 buổi');
  await expect(summary.locator('section').nth(1).getByText('3', { exact: true })).toBeVisible();

  const values = page.getByLabel('Giá trị thu nhập theo tháng').getByRole('listitem');
  await expect(values).toHaveCount(6);
  for (const [index, month, amount, tone] of [
    [0, '05/2026', '162.000 đ', 'minimum'], [1, '06/2026', '324.000 đ', 'normal'],
    [2, '07/2026', '360.000 đ', 'normal'], [3, '08/2026', '558.000 đ', 'normal'],
    [4, '09/2026', '792.000 đ', 'maximum'], [5, '10/2026', '594.000 đ', 'normal'],
  ]) {
    await expect(values.nth(index)).toHaveAccessibleName(new RegExp(`${month}: ${amount}`));
    await expect(values.nth(index)).toHaveAttribute('data-tone', tone);
  }

  for (const [tone, token] of [['normal', '--brand-tutor-blue'], ['maximum', '--brand-accent-red'], ['minimum', '--color-success']]) {
    const color = await page.evaluate(name => {
      const probe = document.createElement('span');
      probe.style.color = `var(${name})`;
      document.body.append(probe);
      const resolved = getComputedStyle(probe).color;
      probe.remove();
      return resolved;
    }, token);
    await expect(page.locator(`.income-chart__point[data-tone="${tone}"]`).first()).toHaveCSS('fill', color);
  }

  const rows = page.getByRole('table').locator('tbody tr');
  await expect(rows).toHaveCount(3);
  await expect(rows).toHaveText([
    '03/10/2026Lê Hoàng NamTiếng Anh09:00–09:45198.000 đ',
    '02/10/2026Lê Hoàng NamIELTS19:00–19:45198.000 đ',
    '01/10/2026Nguyễn Minh AnhTiếng Anh18:00–18:45198.000 đ',
  ]);

  await page.goto('/tutor/dashboard');
  await page.locator('#tutor-income').getByRole('link', { name: 'Xem thêm' }).click();
  await expect(page).toHaveURL(/\/tutor\/wallet\?tab=income$/);
});

test('Clicking a chart point switches the lesson table to that month and the same Lesson exists in timetable history', async ({ page }) => {
  await resetDemo(page);
  await login(page, 'giabao', '/tutor/income');

  const september = page.getByRole('button', { name: 'Xem chi tiết tháng 09/2026: 792.000 đ' });
  await september.click();
  await expect(september).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('4 buổi · Tháng 09/2026', { exact: true })).toBeVisible();

  const rows = page.getByRole('table').locator('tbody tr');
  await expect(rows).toHaveCount(4);
  await expect(rows).toHaveText([
    '27/09/2026Nguyễn Minh AnhIELTS19:00–19:45198.000 đ',
    '20/09/2026Nguyễn Minh AnhTiếng Anh18:00–18:45198.000 đ',
    '12/09/2026Lê Hoàng NamTiếng Anh18:00–18:45198.000 đ',
    '05/09/2026Lê Hoàng NamIELTS19:00–19:45198.000 đ',
  ]);

  await page.goto('/tutor/timetable');
  const previousWeek = page.getByRole('button', { name: 'Tuần trước', exact: true });
  await previousWeek.click();
  await previousWeek.click();
  await expect(page.getByRole('button', { name: /IELTS Nguyễn Minh Anh.*2026-09-27/ })).toBeVisible();
});

test('Income chart point supports keyboard month selection', async ({ page }) => {
  await resetDemo(page);
  await login(page, 'giabao', '/tutor/income');

  const august = page.getByRole('button', { name: 'Xem chi tiết tháng 08/2026: 558.000 đ' });
  await august.focus();
  await page.keyboard.press('Enter');
  await expect(august).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('3 buổi · Tháng 08/2026', { exact: true })).toBeVisible();
  await expect(page.getByRole('table').locator('tbody tr')).toHaveCount(3);
});

test('Income route preserves auth redirect', async ({ page }) => {
  await resetDemo(page);
  await page.goto('/tutor/income');
  await expect(page).toHaveURL(/\/login\?redirect=/);
  await login(page, 'giabao', '/tutor/income');
  await expect(page.getByRole('heading', { name: 'Thu nhập', exact: true })).toBeVisible();
});

test('Income empty state has zero values with normal chart tones for an account without Lessons', async ({ page }) => {
  await resetDemo(page, { user: { ...demoReferenceData.accounts[1], id: 'income-isolation-tutor' } });
  await page.goto('/tutor/income');
  await expect(page.getByRole('heading', { name: 'Chưa có thu nhập trong tháng này' })).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(0);
  const values = page.getByLabel('Giá trị thu nhập theo tháng').getByRole('listitem');
  await expect(values).toHaveCount(6);
  for (const value of await values.all()) {
    await expect(value).toContainText('0 đ');
    await expect(value).toHaveAttribute('data-tone', 'normal');
  }
});

test('Income tied extrema receive their semantic state', async ({ page }) => {
  const lessons = demoReferenceData.historicalLessons.map((lesson) => ({ ...lesson, sessionFee: 0 }));
  lessons.find((lesson) => lesson.date.startsWith('2026-05')).sessionFee = 100000;
  lessons.find((lesson) => lesson.date.startsWith('2026-06')).sessionFee = 100000;
  await resetDemo(page, { lessons });
  await login(page, 'giabao', '/tutor/income');
  const values = page.getByLabel('Giá trị thu nhập theo tháng').getByRole('listitem');
  await expect(values.nth(0)).toHaveAttribute('data-tone', 'maximum');
  await expect(values.nth(1)).toHaveAttribute('data-tone', 'maximum');
  for (const index of [2, 3, 4, 5]) await expect(values.nth(index)).toHaveAttribute('data-tone', 'minimum');
});

test('INCOME-001 accepting and completing a Request uses its snapshot fee in both Income and Dashboard', async ({ page }) => {
  // Four lessons were funded at 200,000 per session and a 10% snapshot.
  // Their upload and Learner completion were made using Demo actions with a test clock.
  const fixture = makeDemoSettledClass(createDemoState(new Date('2026-10-01T00:00:00+07:00')), 800000, 'income-fixture');
  const closed = updateDomainSystemSettings(fixture.closedState, { platformFeePercent: 25 });
  const held = closed.escrowTransactions.find(item => item.id === fixture.escrowId);
  expect(held.platformFeePercent).toBe(10);
  expect(held.status).toBe('held');
  expect(closed.lessons.filter(item => item.courseId === 'income-fixture')).toHaveLength(4);
  await resetDemo(page, { state: closed });
  await login(page, 'giabao', '/tutor/income');
  await page.clock.setSystemTime(new Date('2026-10-27T19:00:00+07:00'));
  await page.clock.runFor(1200);
  const summary = page.getByLabel('Tổng quan thu nhập tháng hiện tại');
  await expect(summary).toContainText('495.000 đ');
  await expect(page.getByRole('table')).not.toContainText('Toán kiểm thử');
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem('tnm.demo.domain.v1')));
  expect(before.escrowTransactions.find(item => item.id === held.id).status).toBe('held');
  await page.clock.setSystemTime(new Date('2026-10-28T19:00:01+07:00'));
  await page.clock.runFor(61000);
  await expect.poll(async () => page.evaluate(id => JSON.parse(localStorage.getItem('tnm.demo.domain.v1')).escrowTransactions.find(item => item.id === id)?.status, held.id)).toBe('disbursed');
  await expect(summary).toContainText('1.215.000 đ');
  const rows = page.getByRole('table').locator('tbody tr').filter({hasText:'Toán kiểm thử'});
  await expect(rows).toHaveCount(4);
  for (const row of await rows.all()) await expect(row).toContainText('180.000 đ');
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem('tnm.demo.domain.v1')));
  expect(after.wallets['demo-tutor'].availableBalance - before.wallets['demo-tutor'].availableBalance).toBe(720000);
  expect(after.wallets['demo-tutor'].ledger.filter(tx => tx.type === 'lesson_disbursed' && tx.refId === held.id)).toHaveLength(1);
  await page.reload();
  await expect(summary).toContainText('1.215.000 đ');
  await page.goto('/tutor/dashboard');
  await expect(page.locator('#tutor-income')).toContainText('1.215.000');
});
