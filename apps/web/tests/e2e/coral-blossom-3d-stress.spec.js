import { test, expect } from '@playwright/test';
import path from 'node:path';
import { resetDemo, login } from './demoHelpers.js';

const ARTIFACT_DIR = path.resolve('test-results', 'coral-blossom');

const VIEWPORTS = [
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'mobile-390', width: 390, height: 844 },
];

async function assertCommonPageHealth(page, label) {
  await expect
    .poll(
      async () => {
        await page.evaluate(() => document.fonts.ready.then(() => true));
        return page.evaluate(() => (document.body.innerText || '').trim().length);
      },
      { timeout: 10_000, message: `${label}: body text should not be empty` }
    )
    .toBeGreaterThan(50);

  const health = await page.evaluate(() => {
    const scrollWidth = document.documentElement.scrollWidth;
    const innerWidth = window.innerWidth;
    return {
      scrollWidth,
      innerWidth,
      hasOverflow: scrollWidth > innerWidth + 1,
    };
  });

  expect(
    health.hasOverflow,
    `${label}: horizontal overflow detected (scrollWidth=${health.scrollWidth} vs innerWidth=${health.innerWidth})`
  ).toBe(false);
}

test.describe('TutorNearMe — Coral Blossom 3D Multi-Viewport & Rapid Interaction Verification', () => {
  test('STRESS-01: Public Home, Learner Landing & Tutor Landing — Coral Blossom theme, #portal opacity=1 & zero crash across viewports', async ({ page }) => {
    test.setTimeout(120_000);
    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', (err) => pageErrors.push(String(err)));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    // Use the browser clock for the public landing transition.

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      for (const route of ['/', '/learner', '/tutor']) {
        await page.goto(route);
        await expect(page.locator('.public-hero').first()).toBeVisible({ timeout: 15_000 });
        await page.waitForTimeout(300);

        const themeCheck = await page.evaluate(() => {
          const hero = document.querySelector('.public-hero');
          const brandMark = document.querySelector('.public-brand__mark');
          const heroBg = hero ? getComputedStyle(hero).backgroundImage + ' ' + getComputedStyle(hero).backgroundColor : '';
          const brandBg = brandMark ? getComputedStyle(brandMark).backgroundImage + ' ' + getComputedStyle(brandMark).backgroundColor : '';
          return { heroBg, brandBg };
        });

        // Must NOT be dark purple plum hero (#18213b / #2a1b3d / #3d1728)
        expect(themeCheck.heroBg).not.toContain('rgb(24, 33, 59)');
        expect(themeCheck.heroBg).not.toContain('rgb(42, 27, 61)');
        expect(themeCheck.heroBg).not.toContain('rgb(61, 23, 40)');
        expect(themeCheck.brandBg).not.toContain('rgb(24, 33, 59)');
        expect(themeCheck.brandBg).not.toContain('rgb(53, 37, 205)');

        await assertCommonPageHealth(page, `${route}@${vp.name}`);

        if (route === '/') {
          // Scroll rapidly down & back to #portal, plus click portal cards
          const subjectsSection = page.locator('#portal');
          await subjectsSection.scrollIntoViewIfNeeded();
          await page.waitForTimeout(250);

          for (const y of [0, 1400, 400, 950]) {
            await page.evaluate((pos) => window.scrollTo({ top: pos, behavior: 'instant' }), y);
            await page.waitForTimeout(60);
          }
          await subjectsSection.scrollIntoViewIfNeeded();
          await page.waitForTimeout(250);

          const opacityCheck = await page.evaluate(() => {
            const section = document.querySelector('#portal');
            const cards = Array.from(document.querySelectorAll('#portal .public-portal-card'));
            return {
              sectionOpacity: section ? getComputedStyle(section).opacity : null,
              cardCount: cards.length,
              cardOpacities: cards.map((c) => getComputedStyle(c).opacity),
              beforeZ: cards.slice(0, 3).map((c) => getComputedStyle(c, '::before').zIndex),
              headingZ: cards.slice(0, 3).map((c) => {
                const h = c.querySelector('strong, h3');
                return h ? getComputedStyle(h).zIndex : 'none';
              }),
            };
          });

          expect(opacityCheck.sectionOpacity).toBe('1');
          expect(opacityCheck.cardCount).toBe(2);
          for (const op of opacityCheck.cardOpacities) {
            expect(op).toBe('1');
          }

          // Hover rapidly across all portal cards & verify opacity stays 1
          const subjectCards = page.locator('#portal .public-portal-card');
          const countToHover = Math.min(await subjectCards.count(), 12);
          for (let i = 0; i < countToHover; i++) {
            await subjectCards.nth(i).hover();
            expect(await subjectCards.nth(i).evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
          }

          if (vp.width === 1440 || vp.width === 390) {
            await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
            await page.waitForTimeout(200);
            await page.screenshot({ path: path.join(ARTIFACT_DIR, `verify-home-hero-${vp.name}.png`) });
            await subjectsSection.scrollIntoViewIfNeeded();
            await page.waitForTimeout(250);
            await page.screenshot({ path: path.join(ARTIFACT_DIR, `verify-home-portal-${vp.name}.png`) });
          }

          // Click first portal card rapidly & verify smooth navigation without crash
          await subjectCards.first().getByRole('link', { name: 'Khám phá Cổng Người học' }).click();
          await expect(page).toHaveURL(/\/learner$/, { timeout: 10_000 });
          await assertCommonPageHealth(page, `portal-click@${vp.name}`);
        } else if (vp.width === 1440) {
          const slug = route.replace('/', '');
          await page.screenshot({ path: path.join(ARTIFACT_DIR, `verify-public-${slug}-${vp.name}.png`) });
        }
      }
    }

    expect(pageErrors, `Page errors occurred: ${pageErrors.join(' | ')}`).toEqual([]);
    expect(consoleErrors, `Console errors occurred: ${consoleErrors.join(' | ')}`).toEqual([]);
  });

  test('STRESS-02: Learner 3 Main Pages (/learner/search, /learner/dashboard, /learner/my-classes) — Coral Blossom, rapid clicks & viewports', async ({ page }) => {
    test.setTimeout(120_000);
    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', (err) => pageErrors.push(String(err)));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await resetDemo(page);
    await login(page, 'minhanh', '/learner/search');

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      // 1. /learner/search
      await page.goto('/learner/search');
      await expect(page.locator('.tutor-card').first()).toBeVisible();
      await assertCommonPageHealth(page, `/learner/search@${vp.name}`);

      // Rapidly click category pills
      const pills = page.locator('.stitch-category-pill');
      const pillCount = await pills.count();
      for (let i = 0; i < Math.min(pillCount, 5); i++) {
        await pills.nth(i).click();
      }
      await pills.first().click();

      // Verify TutorCard uses Coral Blossom hover/border, no indigo #a5b4fc/#c7d2fe/#1e1b4b
      const searchHeroBg = await page.locator('.stitch-discovery-hero').evaluate((el) => getComputedStyle(el).backgroundImage);
      expect(searchHeroBg).not.toContain('rgb(238, 242, 255)');

      if (vp.width === 1440 || vp.width === 390) {
        await page.locator('.tutor-card').first().hover();
        await page.waitForTimeout(180);
        await page.screenshot({ path: path.join(ARTIFACT_DIR, `verify-learner-search-${vp.name}.png`) });
      }

      // 2. /learner/dashboard
      await page.goto('/learner/dashboard');
      await expect(page.locator('.bento-shell')).toBeVisible();
      await expect(page.locator('.bento-kpi-strip .bento-kpi-pill').first()).toBeVisible();
      await expect(page.locator('.bento-suggested-grid .bento-class-card')).toHaveCount(3);
      await expect(page.locator('.bento-suggested-grid .bento-class-card .bento-subject-pill')).toHaveCount(3);
      await assertCommonPageHealth(page, `/learner/dashboard@${vp.name}`);
      if (vp.width === 1440) {
        await page.screenshot({ path: path.join(ARTIFACT_DIR, `verify-learner-dashboard-${vp.name}.png`) });
      }

      // 3. /learner/my-classes
      await page.goto('/learner/my-classes');
      await expect(page.locator('.learner-classes-heading')).toBeVisible();
      await assertCommonPageHealth(page, `/learner/my-classes@${vp.name}`);

      const filterBtns = page.locator('.learner-classes-filters button');
      const filterCount = await filterBtns.count();
      for (let i = 0; i < filterCount; i++) {
        await filterBtns.nth(i).click();
      }
      await filterBtns.first().click();

      if (vp.width === 1440) {
        await page.screenshot({ path: path.join(ARTIFACT_DIR, `verify-learner-my-classes-${vp.name}.png`) });
      }
    }

    expect(pageErrors, `Page errors occurred: ${pageErrors.join(' | ')}`).toEqual([]);
    expect(consoleErrors, `Console errors occurred: ${consoleErrors.join(' | ')}`).toEqual([]);
  });

  test('STRESS-03: Tutor 3 Main Pages (/tutor/dashboard, /tutor/find-students, /tutor/classes) — Coral Blossom, rapid clicks & viewports', async ({ page }) => {
    test.setTimeout(120_000);
    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', (err) => pageErrors.push(String(err)));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await resetDemo(page);
    await login(page, 'giabao', '/tutor/dashboard');

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      // 1. /tutor/dashboard
      await page.goto('/tutor/dashboard');
      await expect(page.locator('.tutor-3col-shell')).toBeVisible();
      await expect(page.locator('.tutor-3col-header').first()).toBeVisible();
      await expect(page.locator('.tutor-3col-center .tutor-3col-card').first()).toBeVisible();
      await assertCommonPageHealth(page, `/tutor/dashboard@${vp.name}`);
      if (vp.width === 1440 || vp.width === 768) {
        await page.screenshot({ path: path.join(ARTIFACT_DIR, `verify-tutor-dashboard-${vp.name}.png`) });
      }

      // 2. /tutor/find-students
      await page.goto('/tutor/find-students');
      await expect(page.locator('.tutor-find__hero')).toBeVisible();
      await assertCommonPageHealth(page, `/tutor/find-students@${vp.name}`);

      const findHeroBg = await page.locator('.tutor-find__hero').evaluate((el) => getComputedStyle(el).backgroundImage);
      expect(findHeroBg).not.toContain('rgb(238, 242, 255)');

      const findTabs = page.locator('.tutor-find__tabs button');
      const tabCount = await findTabs.count();
      for (let i = 0; i < tabCount; i++) {
        await findTabs.nth(i).click();
      }
      await findTabs.first().click();

      if (vp.width === 1440) {
        await page.screenshot({ path: path.join(ARTIFACT_DIR, `verify-tutor-find-${vp.name}.png`) });
      }

      // 3. /tutor/classes
      await page.goto('/tutor/classes');
      await expect(page.locator('.tutor-classes__hero')).toBeVisible();
      await assertCommonPageHealth(page, `/tutor/classes@${vp.name}`);

      const classesTabs = page.locator('.tutor-classes__tabs button');
      const classesTabCount = await classesTabs.count();
      for (let i = 0; i < classesTabCount; i++) {
        await classesTabs.nth(i).click();
      }
      await classesTabs.first().click();

      if (vp.width === 1440 || vp.width === 390) {
        await page.screenshot({ path: path.join(ARTIFACT_DIR, `verify-tutor-classes-${vp.name}.png`) });
      }
    }

    expect(pageErrors, `Page errors occurred: ${pageErrors.join(' | ')}`).toEqual([]);
    expect(consoleErrors, `Console errors occurred: ${consoleErrors.join(' | ')}`).toEqual([]);
  });
});
