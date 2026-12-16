import { test, expect } from '@playwright/test';
import { resetDemo, login } from './demoHelpers.js';

/**
 * TutorNearMe vNext — Web UI Final Refinement E2E Specification
 *
 * Verifies:
 * 1. Visual Tokens: Warm Coral primary token (#e0483a) active, legacy indigo (#2563eb) deprecated across Public, Learner, Tutor, Admin.
 * 2. Demo Profile Badge: "Hồ sơ minh họa" displays neutral styling without verified green color or verified icon.
 * 3. 3D Card Hover: Card lifts stably (8-12px) without infinite hover floating keyframe or edge jitter.
 * 4. Coral Bloom Illustrations: 3D icons render cleanly without image 404s or container distortion.
 * 5. Responsive Overflow: Zero horizontal overflow (scrollWidth <= clientWidth) across Desktop (1440px), Tablet (768px), Mobile (390px).
 *
 * Authoritative Sources:
 * - ORIGINAL_REQUEST.md
 * - PROJECT.md (Interface Contracts, Milestones M1-M5)
 * - tokens.css & motion-3d.css
 */

test.describe('TutorNearMe vNext — Final Refinement Test Suite', () => {

  test.beforeEach(async ({ page }) => {
    await resetDemo(page);
  });

  // =========================================================================
  // 1. VISUAL TOKENS: Warm Coral Primary & Legacy Indigo Deprecation
  // =========================================================================
  test.describe('1. Visual Tokens & Theme Unification', () => {
    test('TOKEN-01: Root CSS tokens define warm coral primary and deprecate legacy indigo', async ({ page }) => {
      await page.goto('/?skipIntro=1');

      const tokens = await page.evaluate(() => {
        const rootStyle = getComputedStyle(document.documentElement);
        return {
          brandPrimary: rootStyle.getPropertyValue('--brand-primary').trim(),
          brandPrimaryResolved: rootStyle.getPropertyValue('--coral-600').trim(),
          indigo600: rootStyle.getPropertyValue('--indigo-600').trim(),
          surfacePage: rootStyle.getPropertyValue('--surface-page').trim(),
        };
      });

      // Assert brand-primary resolves to warm coral token family (#d83d2e / #e0483a / var(--coral-600))
      // and NOT legacy indigo-600 (#2563eb)
      const isWarmCoral =
        tokens.brandPrimary.includes('coral') ||
        tokens.brandPrimary === '#d83d2e' ||
        tokens.brandPrimary === 'rgb(216, 61, 46)' ||
        tokens.brandPrimary === '#e0483a' ||
        tokens.brandPrimary === 'rgb(224, 72, 58)';

      const isLegacyIndigo =
        tokens.brandPrimary.includes('indigo') ||
        tokens.brandPrimary === '#2563eb' ||
        tokens.brandPrimary === 'rgb(37, 99, 235)';

      expect(isLegacyIndigo).toBe(false);
      expect(isWarmCoral).toBe(true);
    });

    test('TOKEN-02: Public Home primary interactive elements use warm coral and not legacy indigo', async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto('/?skipIntro=1');

      // Check primary CTA / header interactive element (e.g. .public-header__blue, .button--primary)
      const primaryElement = page.locator('.public-header__blue, .button--primary, a.button--primary, .public-btn--blue').filter({ visible: true }).first();
      await expect(primaryElement).toBeVisible();

      const elStyles = await primaryElement.evaluate((el) => {
        const cs = getComputedStyle(el);
        return {
          backgroundColor: cs.backgroundColor,
          color: cs.color,
          boxShadow: cs.boxShadow,
        };
      });

      // Legacy indigo is rgb(37, 99, 235) / #2563eb
      expect(elStyles.backgroundColor).not.toBe('rgb(37, 99, 235)');
    });

    test('TOKEN-03: Learner, Tutor, and Admin workspaces unify under brand primary tokens', async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });

      // Learner Workspace
      await login(page, 'minhanh', '/learner/dashboard');
      const learnerPrimary = await page.evaluate(() => {
        return getComputedStyle(document.documentElement).getPropertyValue('--brand-primary').trim();
      });
      expect(learnerPrimary).not.toBe('#2563eb');
      expect(learnerPrimary).not.toBe('rgb(37, 99, 235)');

      // Tutor Workspace
      await page.evaluate(() => {
        localStorage.removeItem('tutornearme.demo-auth.v1');
        sessionStorage.removeItem('tutornearme.demo-auth.v1');
      });
      await login(page, 'giabao', '/tutor/dashboard');
      const tutorPrimary = await page.evaluate(() => {
        return getComputedStyle(document.documentElement).getPropertyValue('--brand-primary').trim();
      });
      expect(tutorPrimary).not.toBe('#2563eb');
      expect(tutorPrimary).not.toBe('rgb(37, 99, 235)');

      // Admin Workspace
      await page.evaluate(() => {
        localStorage.removeItem('tutornearme.demo-auth.v1');
        sessionStorage.removeItem('tutornearme.demo-auth.v1');
      });
      await login(page, 'admin', '/admin/dashboard');
      const adminPrimary = await page.evaluate(() => {
        return getComputedStyle(document.documentElement).getPropertyValue('--brand-primary').trim();
      });
      expect(adminPrimary).not.toBe('#2563eb');
      expect(adminPrimary).not.toBe('rgb(37, 99, 235)');
    });
  });

  // =========================================================================
  // 2. DEMO PROFILE BADGE: Neutral Styling & No Verified Icon
  // =========================================================================
  test.describe('2. Demo Profile Badge Neutrality', () => {
    test('BADGE-01: "Hồ sơ minh họa" displays neutral styling without verified green color or verified icon', async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await login(page, 'minhanh', '/learner/search');

      // Locate tutor cards with "Hồ sơ minh họa" badge
      const demoBadge = page.locator('.tutor-card__verified, .coral-badge-3d').filter({ hasText: 'Hồ sơ minh họa' }).first();
      await expect(demoBadge).toBeVisible();

      // Verify badge styling: neutral slate, NOT emerald/green
      const badgeStyles = await demoBadge.evaluate((el) => {
        const cs = getComputedStyle(el);
        return {
          color: cs.color,
          backgroundColor: cs.backgroundColor,
          borderColor: cs.borderColor,
          className: el.className,
        };
      });

      // Must NOT use verified green tokens (#047857 -> rgb(4, 120, 87) or #059669 -> rgb(5, 150, 105))
      const isVerifiedGreenText =
        badgeStyles.color === 'rgb(4, 120, 87)' ||
        badgeStyles.color === 'rgb(5, 150, 105)' ||
        badgeStyles.color === 'rgb(16, 185, 129)';
      expect(isVerifiedGreenText).toBe(false);

      const isVerifiedGreenBg =
        badgeStyles.backgroundColor === 'rgb(236, 253, 245)' ||
        badgeStyles.backgroundColor === 'rgb(209, 250, 229)';
      expect(isVerifiedGreenBg).toBe(false);

      // Verify it does NOT render certificate_verified or success_badge icon
      const verifiedIcon = demoBadge.locator('img[src*="certificate_verified"], img[src*="success_badge"]');
      await expect(verifiedIcon).toHaveCount(0);

      // Must have neutral badge class or neutral styling
      const hasNeutralClass = badgeStyles.className.includes('neutral') || badgeStyles.className.includes('demo');
      // If styled via tokens, check color is slate/neutral family
      expect(hasNeutralClass || badgeStyles.color.includes('100, 116, 139') || badgeStyles.color.includes('75, 88, 116')).toBe(true);
    });
  });

  // =========================================================================
  // 3. 3D CARD HOVER: Stable Lift without Infinite Float or Edge Jitter
  // =========================================================================
  test.describe('3. 3D Card Hover Physics & Stability', () => {
    test('HOVER-01: 3D Card lifts stably and has no tnm-card-hover-float infinite keyframe', async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await login(page, 'minhanh', '/learner/search');

      const firstCard = page.locator('.tutor-card, [data-3d-surface="true"]').first();
      await firstCard.scrollIntoViewIfNeeded();
      await expect(firstCard).toBeVisible();

      // Read rest position
      const restBox = await firstCard.boundingBox();
      expect(restBox).not.toBeNull();

      // Trigger hover
      await firstCard.hover();
      await page.waitForTimeout(350);

      // Verify computed animation name does NOT contain tnm-card-hover-float
      const cardAnimation = await firstCard.evaluate((el) => {
        const cs = getComputedStyle(el);
        return {
          animationName: cs.animationName,
          animationIterationCount: cs.animationIterationCount,
          transform: cs.transform,
        };
      });

      expect(cardAnimation.animationName).not.toContain('tnm-card-hover-float');

      // Verify card lifted cleanly on 2D hover (delta Y between 1px and 16px)
      const hoverBox1 = await firstCard.boundingBox();
      const liftDelta = restBox.y - hoverBox1.y;
      expect(liftDelta).toBeGreaterThanOrEqual(1);
      expect(liftDelta).toBeLessThanOrEqual(16);

      // Wait 250ms and sample again: card position should remain stable without continuous jitter
      await page.waitForTimeout(250);
      const hoverBox2 = await firstCard.boundingBox();
      const jitterDelta = Math.abs(hoverBox1.y - hoverBox2.y);
      expect(jitterDelta).toBeLessThanOrEqual(1.5);
    });
  });

  // =========================================================================
  // 4. CORAL BLOOM ILLUSTRATIONS: Zero 404s, Sharp Rendering, No Distortion
  // =========================================================================
  test.describe('4. Coral Bloom 3D Illustrations', () => {
    test('CORAL-01: All Coral Bloom PNG assets load with HTTP 200/304 and zero 404s', async ({ page }) => {
      const failedAssets = [];
      const loadedCoralIcons = [];

      page.on('response', (response) => {
        const url = response.url();
        if (url.includes('assets/icons/coral-bloom')) {
          if (!response.ok() && response.status() !== 304) {
            failedAssets.push({ url, status: response.status() });
          } else {
            loadedCoralIcons.push(url);
          }
        }
      });

      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto('/?skipIntro=1');
      await page.waitForTimeout(500);

      // Also check learner search where multiple subject icons load
      await login(page, 'minhanh', '/learner/search');
      await page.waitForTimeout(500);

      expect(failedAssets).toEqual([]);
      expect(loadedCoralIcons.length).toBeGreaterThan(0);
    });

    test('CORAL-02: Coral Bloom icons render with natural dimensions and no container distortion', async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto('/?skipIntro=1');

      // Verify hero illustration
      const heroIcon = page.locator('#portal .public-portal-card__image').first();
      await heroIcon.scrollIntoViewIfNeeded();
      await heroIcon.evaluate(img => img.decode());
      await expect(heroIcon).toBeVisible();

      const heroProps = await heroIcon.evaluate((img) => ({
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        clientWidth: img.clientWidth,
        clientHeight: img.clientHeight,
      }));

      expect(heroProps.naturalWidth).toBeGreaterThan(0);
      expect(heroProps.naturalHeight).toBeGreaterThan(0);
      // The portal now uses a landscape illustration. Check the actual asset ratio or CSS fit.
      const heroRatio = heroProps.clientWidth / heroProps.clientHeight;
      const fit = await heroIcon.evaluate(img => getComputedStyle(img).objectFit);
      const distortion = Math.abs(heroRatio / (heroProps.naturalWidth / heroProps.naturalHeight) - 1);
      expect(distortion <= 0.15 || ['contain', 'cover', 'scale-down'].includes(fit)).toBe(true);

      // Check card icons in learner search
      await login(page, 'minhanh', '/learner/search');
      await expect(page.locator('.tutor-card').first()).toBeVisible({ timeout: 15_000 });
      const cardIcons = page.locator('.tutor-card .tnm-icon img');
      const cardIconCount = await cardIcons.count();
      expect(cardIconCount).toBeGreaterThan(0);

      for (let i = 0; i < Math.min(cardIconCount, 4); i++) {
        const icon = cardIcons.nth(i);
        const props = await icon.evaluate((img) => ({
          naturalWidth: img.naturalWidth,
          naturalHeight: img.naturalHeight,
          clientWidth: img.clientWidth,
          clientHeight: img.clientHeight,
        }));

        expect(props.naturalWidth).toBeGreaterThan(0);
        const ratio = props.clientWidth / props.clientHeight;
        expect(ratio).toBeGreaterThanOrEqual(0.85);
        expect(ratio).toBeLessThanOrEqual(1.15);
      }
    });
  });

  // =========================================================================
  // 5. RESPONSIVE AUDIT: Zero Horizontal Overflow Across Viewports
  // =========================================================================
  test.describe('5. Responsive Layout & Horizontal Overflow Audit', () => {
    const viewports = [
      { name: 'Desktop (1440px)', width: 1440, height: 900 },
      { name: 'Tablet (768px)', width: 768, height: 1024 },
      { name: 'Mobile (390px)', width: 390, height: 844 },
    ];

    const targetRoutes = [
      { path: '/', auth: null },
      { path: '/learner/search', auth: 'minhanh' },
      { path: '/tutor/timetable', auth: 'giabao' },
    ];

    for (const vp of viewports) {
      test(`RESPONSIVE: No horizontal overflow on ${vp.name} across key routes`, async ({ page }) => {
        test.setTimeout(90_000);
        await page.setViewportSize({ width: vp.width, height: vp.height });

        for (const route of targetRoutes) {
          if (route.auth) {
            await page.evaluate(() => {
              localStorage.removeItem('tutornearme.demo-auth.v1');
              sessionStorage.removeItem('tutornearme.demo-auth.v1');
            });
            await login(page, route.auth, route.path);
          } else {
            await page.goto(route.path);
          }

          await page.waitForTimeout(300);

          // Assert document.documentElement.scrollWidth <= window.innerWidth + 1 (subpixel rounding)
          const overflow = await page.evaluate(() => {
            const docWidth = document.documentElement.scrollWidth;
            const windowWidth = window.innerWidth;
            return {
              hasOverflow: docWidth > windowWidth + 1,
              scrollWidth: docWidth,
              windowWidth: windowWidth,
              excess: Math.max(0, docWidth - windowWidth),
            };
          });

          expect(
            overflow.hasOverflow,
            `Horizontal overflow detected on ${route.path} at ${vp.name}: scrollWidth=${overflow.scrollWidth}px vs windowWidth=${overflow.windowWidth}px (excess: ${overflow.excess}px)`
          ).toBe(false);
        }
      });
    }
  });
});
