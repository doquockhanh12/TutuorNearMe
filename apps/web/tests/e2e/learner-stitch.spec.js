import { expect, test } from '@playwright/test';
import { createDemoState } from '../../src/features/domain/demoDomain.js';
import { login, resetDemo, fixedTime } from './demoHelpers.js';

test('Stitch search filters, empty state, keyboard dialog and blocked geography', async ({ page }) => {
  const seed = createDemoState(fixedTime);
  const approved = new Set(seed.profiles.filter(p => (p.moderationStatus || 'approved') === 'approved').map(p => p.id));
  const offerings = seed.tutorOfferings.filter(item => item.published !== false &&
    (item.moderationStatus || 'approved') === 'approved' && approved.has(item.tutorId));
  await resetDemo(page, {state:seed}); await login(page, 'minhanh', '/learner/search');
  await expect(page.locator('.tutor-results-grid .tutor-card')).toHaveCount(offerings.length);
  await expect(page.getByLabel('Bán kính')).toBeDisabled();
  await expect(page.locator('.tutor-map')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText('Đã xác minh');
  await page.locator('#tutor-search').fill('Trần Gia Bảo');
  await page.getByRole('button', { name: 'Tìm gia sư', exact: true }).click();
  await expect(page.locator('.tutor-card')).toHaveCount(offerings.filter(item => item.name === 'Trần Gia Bảo').length);
  for (const card of await page.locator('.tutor-card').all()) await expect(card).toContainText('Trần Gia Bảo');
  await page.locator('#tutor-search').fill('Thủ Đức');
  await page.getByRole('button', { name: 'Tìm gia sư', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Chưa tìm thấy gia sư phù hợp' })).toBeVisible();
  await page.getByRole('button', { name: 'Đặt lại bộ lọc' }).click();
  await page.getByRole('button', { name: 'Bộ lọc', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Bộ lọc gia sư' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Toán', { exact: true }).check();
  await dialog.getByLabel('Tiếng Anh', { exact: true }).check();
  await page.keyboard.press('Tab');
  expect(await dialog.evaluate(node => node.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(await page.locator('.tutor-card').count()).toBeGreaterThan(1);
});

test('Fixed-fee post confirmation persists an owned class and preserves form errors', async ({ page }) => {
  await resetDemo(page); await login(page, 'minhanh', '/learner/post-class');
  await page.getByTestId('autofill-student-profile-btn').click();
  await page.getByTestId('learner-guardian-consent-checkbox').check();
  await page.getByRole('button', { name: /Trực tuyến \(Online\)/ }).click();
  await page.locator('#class-goal').fill('Củng cố kiến thức và ôn tập cuối kỳ.');
  await page.locator('#class-budget').fill('250000');
  await expect(page.getByText('Thương lượng', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Tiếp tục: Kiểm tra & Đăng tin' }).click();
  const dialog = page.getByRole('dialog', { name: 'Kiểm tra thông tin trước khi đăng tin' });
  await expect(dialog.getByRole('button', { name: 'Xác nhận & Đăng tin ngay' })).toBeDisabled();
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Xác nhận & Đăng tin ngay' }).click();
  await expect(page).toHaveURL(/\/learner\/classes\/[^/]+$/);
  const id = new URL(page.url()).pathname.split('/').at(-1);
  const post = await page.evaluate(id => JSON.parse(localStorage.getItem('tnm.demo.domain.v1')).classPosts.find(post => post.id === id), id);
  expect(post.learnerId).toBe('demo-learner'); expect(post.budgetMode).toBe('fixed'); expect(post.budgetAmount).toBe(250000); expect(post.allowNegotiation).toBeFalsy();
  await page.reload();
  await expect(page.locator('main')).toContainText('250.000');
});

test('Learner wallet deposits are explicit local demo actions', async ({ page }) => {
  await resetDemo(page); await login(page, 'minhanh', '/learner/wallet');
  const balance = () => page.evaluate(() => JSON.parse(localStorage.getItem('tnm.demo.domain.v1')).wallets['demo-learner'].availableBalance);
  const before = await balance();
  await page.locator('.wallet-card-actions').getByRole('button', { name: 'Nạp tiền', exact: true }).click();
  await page.getByLabel('Số tiền nạp').fill('500000');
  await page.clock.fastForward(8000);
  expect(await balance()).toBe(before);
  await expect(page.getByRole('dialog')).not.toContainText('9704');
  await page.getByRole('button', { name: 'Xác nhận nạp tiền demo', exact: true }).click();
  expect(await balance()).toBe(before + 500000);
});

test('Applicant profile links resolve the canonical Tutor account to its public profile', async ({ page }) => {
  await resetDemo(page); await login(page,'minhanh','/learner/my-classes');
  await page.getByRole('button',{name:/hồ sơ ứng tuyển/}).first().click();
  const candidate=page.locator('.learner-application').filter({hasText:'Trần Gia Bảo'});
  await expect(candidate.getByRole('link',{name:'Xem hồ sơ chi tiết'})).toHaveAttribute('href',/^\/tutors\/quoc-bao\?classPost=/);
  await candidate.getByRole('link',{name:'Xem hồ sơ chi tiết'}).click();
  await expect(page.getByRole('heading',{name:'Trần Gia Bảo',exact:true})).toBeVisible();
  await expect(page.locator('main')).toContainText('Trang này chỉ là môi trường DEMO');
});

const state = createDemoState(fixedTime);
const ownedClass = state.classPosts.find(post => post.learnerId === 'demo-learner');
const routes = [
  ['search','/learner/search'], ['profile','/tutors/quoc-bao'], ['post','/learner/post-class'],
  ['classes','/learner/my-classes'], ['class-detail', `/learner/classes/${ownedClass.id}`],
  ['dashboard','/learner/dashboard'], ['schedule','/learner/schedule'], ['wallet','/learner/wallet'],
];
for (const width of [1440,1024,390,320]) {
  test(`Stitch learner screens fit ${width}px with reference captures`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 }); await resetDemo(page); await login(page, 'minhanh', '/learner/search');
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    for (const [name, route] of routes) {
      await page.goto(route); await expect(page.getByRole('main')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      if (name === 'search') {
        // Off-screen portraits are lazy on narrow screens. Verify every one before capture.
        const portraits = page.locator('.stitch-tutor-photo');
        await expect(portraits.first()).toBeVisible();
        const count = await portraits.count();
        for (let i = 0; i < count; i++) {
          const portrait = portraits.nth(i);
          await portrait.scrollIntoViewIfNeeded();
          await expect.poll(() => portrait.evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);
        }
        await expect(portraits).toHaveCount(count);
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      }
      await expect(page.locator('.learner-stitch')).toHaveCount(1);
      expect(await page.locator('.learner-stitch').evaluate(node => getComputedStyle(node).fontFamily)).toContain('Plus Jakarta Sans');
      const dimensions = await page.evaluate(() => ({ viewport: innerWidth, content: document.documentElement.scrollWidth }));
      expect(dimensions.content, `${route} overflows at ${width}px`).toBeLessThanOrEqual(dimensions.viewport);
      await page.screenshot({ path: testInfo.outputPath(`${name}-${width}.png`), fullPage: true, animations: 'disabled' });
      if (name === 'schedule') {
        const scroll = page.locator('.weekly-timeline-scroll');
        if (await scroll.count()) { await scroll.evaluate(node => { node.scrollTop = node.scrollHeight; node.scrollLeft = node.scrollWidth; }); await page.screenshot({ path: testInfo.outputPath(`schedule-evening-${width}.png`), fullPage: true }); }
      }
    }
    expect(errors).toEqual([]);
  });
}

test('Stitch does not style public, Auth or other role pages', async ({ page }) => {
  await resetDemo(page);
  for (const route of ['/','/learner','/tutor','/login','/register']) { await page.goto(route); await expect(page.locator('.learner-stitch')).toHaveCount(0); }
  await login(page, 'giabao', '/tutor/dashboard');
  for (const route of ['/tutor/dashboard','/tutor/profile','/tutor/wallet','/messages']) { await page.goto(route); await expect(page.locator('.learner-stitch')).toHaveCount(0); }
});
