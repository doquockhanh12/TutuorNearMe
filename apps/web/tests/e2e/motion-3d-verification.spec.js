import { test, expect } from '@playwright/test';
import { resetDemo, login } from './demoHelpers.js';
import path from 'node:path';

const ARTIFACT_DIR = 'C:/Users/dquoc/.gemini/antigravity/brain/951e9464-7961-443e-8c90-40bfbcd390f2';

test.describe('TutorNearMe vNext — Normal 2D Layout, Coral Blossom & Regression Verification', () => {
  test('MOTION-3D-01: Public Home renders normal 2D photo hero without 3D canvas, and #subjects stays crisp', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await resetDemo(page);
    await page.goto('/');

    await expect(page.locator('.tnm-route-enter').first()).toBeVisible();
    await expect(page.locator('.cinematic-hero-stage')).toHaveCount(0);
    await expect(page.locator('.public-hero__visual .public-hero__photo-main')).toBeVisible();

    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'motion-01-home-hero-3d.png') });

    await page.locator('#subjects').scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    const subjectOpacity = await page.locator('#subjects .public-subject-card').first().evaluate((el) => getComputedStyle(el).opacity);
    expect(subjectOpacity).toBe('1');

    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'motion-02-home-scroll-reveal.png') });

    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.waitForTimeout(200);
  });

  test('MOTION-3D-02: Learner Search TutorCard renders cleanly in 2D with neutral demo badge & Coral Bloom icons', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await resetDemo(page);
    await login(page, 'minhanh', '/learner/search');

    const firstCard = page.locator('.tutor-card').first();
    await expect(firstCard).toBeVisible();

    const statusBadgeIcon = firstCard.locator('.coral-badge-3d .tnm-icon, .tutor-card__verified .tnm-icon').first();
    await expect(statusBadgeIcon).toBeVisible();
    const badgeBox = await statusBadgeIcon.boundingBox();
    expect(badgeBox.width).toBeGreaterThanOrEqual(16);

    await page.evaluate(() => window.scrollTo({ top: 180, behavior: 'instant' }));
    await page.waitForTimeout(150);
    await firstCard.hover();
    await page.waitForTimeout(220);

    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'motion-03-learner-tutorcard-3d-hover-1440.png') });

    await page.setViewportSize({ width: 1024, height: 768 });
    await page.waitForTimeout(250);
    const overflow1024 = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(overflow1024).toBe(false);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'motion-04-learner-discovery-tablet-1024.png') });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(250);
    const overflow390 = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(overflow390).toBe(false);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'motion-05-learner-discovery-mobile-390.png') });
  });

  test('MOTION-3D-03: Normal 2D headers & cards on Learner Dashboard and Tutor Dashboard', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await resetDemo(page);
    await login(page, 'minhanh', '/learner/dashboard');

    await expect(page.locator('.tnm-route-enter').first()).toBeVisible();
    await expect(page.locator('main h1').first()).toBeVisible();
    await expect(page.locator('.stitch-workspace-hero-art')).toHaveCount(0);
    await expect(page.locator('.learner-stat-card-3d')).toHaveCount(0);
    const statCard = page.locator('.bento-kpi-strip .bento-kpi-pill').first();
    await expect(statCard).toBeVisible();
    await statCard.hover();
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'motion-06-learner-dashboard-3d.png') });

    await page.evaluate(() => {
      localStorage.removeItem('tutornearme.demo-auth.v1');
      sessionStorage.removeItem('tutornearme.demo-auth.v1');
    });
    await login(page, 'giabao', '/tutor/dashboard');
    await expect(page.locator('.tnm-route-enter').first()).toBeVisible();
    await expect(page.locator('main h1').first()).toBeVisible();
    await expect(page.locator('.tutor-3col-header').first()).toBeVisible();
    const tutorHeadHero = page.locator('.tutor-3col-header .coral-illustration-stage');
    await expect(tutorHeadHero).toHaveCount(0);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'motion-07-tutor-dashboard-3d.png') });
  });

  test('MOTION-3D-04: Learner Wallet Monthly Deposit 3D Bar Chart is rendered with pillars, values, and zero overflow', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await resetDemo(page);
    await login(page, 'minhanh', '/learner/wallet');

    const chartSection = page.locator('.stitch-wallet-chart');
    await expect(chartSection).toBeVisible();
    await chartSection.scrollIntoViewIfNeeded();

    const bars = chartSection.locator('.stitch-chart-bar-col');
    await expect(bars).toHaveCount(6);

    const activeBar = chartSection.locator('.stitch-chart-bar-col.is-active');
    await expect(activeBar).toBeVisible();
    await expect(activeBar).toContainText('3 Trđ');

    await activeBar.hover();
    await page.waitForTimeout(300);

    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'motion-08-learner-wallet-chart-1440.png') });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(250);
    const chartMobile = page.locator('.stitch-wallet-chart');
    await chartMobile.scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    const overflow390 = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(overflow390).toBe(false);

    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'motion-09-learner-wallet-chart-390.png') });
  });

  test('MOTION-3D-05: Tutor Timetable has 18 plus buttons (06:00-23:00) and no check-in/checkout panel', async ({ page }) => {
    await resetDemo(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await login(page, 'giabao', '/tutor/timetable');

    await expect(page.locator('.safety-shield-panel')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Check-in an toàn' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Check-out ra về' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Bắt đầu di chuyển' })).toHaveCount(0);

    const axisButtons = page.locator('.weekly-timeline-axis-main button');
    await expect(axisButtons).toHaveCount(18);

    const btn07 = page.getByRole('button', { name: 'Mở chi tiết 07:00' });
    await expect(btn07).toBeVisible();
    await btn07.click();
    await page.waitForTimeout(300);

    await expect(page.locator('.weekly-timeline-minor-label').filter({ hasText: '07:05' })).toBeVisible();

    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'motion-10-tutor-timetable-plus-buttons.png'), fullPage: false });
  });
});
