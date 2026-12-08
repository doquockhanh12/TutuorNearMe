import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expect, firefox, webkit } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

test('PUB-05 desktop portal keeps tab focus visible until its landing is available', { timeout: 120_000 }, async () => {
  const engine = process.env.S2_PUBLIC_ENGINE || 'chromium';
  const browser = engine === 'firefox' ? await firefox.launch()
    : engine === 'webkit' ? await webkit.launch() : await browserFixture();
  const covered = [];
  try {
    for (const path of ['/', '/learner', '/tutor']) {
      for (const width of [1024, 1440]) {
        const { page, context } = await scenario(browser, { role: 'guest' }, { width });
        try {
          const overlay = page.getByTestId('book-intro-overlay');
          const skip = overlay.getByRole('button', { name: 'Bỏ qua phần mở đầu', exact: true });
          await page.emulateMedia({ reducedMotion: 'no-preference' });
          await page.goto(`${path}?introAt=7900`);
          await expect(overlay).toHaveAttribute('data-intro-phase', 'portal_enter');
          await expect(skip).toBeVisible();

          const trail = [];
          for (let index = 0; index < 4; index += 1) {
            await page.keyboard.press('Tab');
            trail.push(await page.evaluate(() => {
              const focused = document.activeElement;
              const overlay = document.querySelector('[data-testid="book-intro-overlay"]');
              const background = overlay.nextElementSibling;
              return {
                label: focused.getAttribute('aria-label') || focused.textContent.trim().slice(0, 70),
                background: background.contains(focused),
                portal: overlay.contains(focused),
              };
            }));
          }
          console.log(`PUB-05 ${engine} ${path} ${width}×900 portal focus ${JSON.stringify(trail)}`);
          assert.ok(trail.some(step => step.portal && step.label === 'Bỏ qua phần mở đầu'), `${path}: skip is available by keyboard`);
          for (const step of trail.filter(item => item.background)) covered.push({ path, width, label: step.label });

          await skip.press('Enter');
          await expect(overlay).toHaveCount(0);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
          await page.keyboard.press('Tab');
          const homeLink = page.getByRole('link', { name: 'TutorNearMe — trang chủ', exact: true });
          await expect(homeLink).toBeFocused();
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
  assert.deepEqual(covered, [], 'Keyboard focus must stay out of the covered landing while the intro is active');
});
