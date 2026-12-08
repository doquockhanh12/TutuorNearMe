import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expect, firefox, webkit } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

test('PUB-05 a visible landing reveal never scrolls the desktop document sideways', { timeout: 120_000 }, async () => {
  const engine = process.env.S2_PUBLIC_ENGINE || 'firefox';
  const browser = engine === 'firefox' ? await firefox.launch()
    : engine === 'webkit' ? await webkit.launch() : await browserFixture();
  const overflows = [];
  try {
    for (const path of ['/', '/learner', '/tutor']) {
      for (const width of [1024, 1440]) {
        const { page, context } = await scenario(browser, { role: 'guest' }, { width });
        try {
          await page.emulateMedia({ reducedMotion: 'no-preference' });
          await page.goto(`${path}?introAt=7900`, { waitUntil: 'commit' });
          const overlay = page.getByTestId('book-intro-overlay');
          await expect(overlay).toHaveAttribute('data-intro-phase', 'portal_enter');
          const shell = page.locator('[data-portal-landing] > div').last();
          await expect.poll(() => shell.evaluate(element => getComputedStyle(element).transform)).not.toBe('none');
          const sample = await shell.evaluate(element => {
            const { clientWidth, scrollWidth } = document.documentElement;
            const focus = document.activeElement;
            window.scrollTo({ left: clientWidth, behavior: 'instant' });
            const reached = window.scrollX;
            window.scrollTo({ left: 0, behavior: 'instant' });
            return { clientWidth, scrollWidth, reached, reset: window.scrollX, focusPreserved: focus === document.activeElement,
              transform: getComputedStyle(element).transform };
          });
          console.log(`PUB-05 ${engine} ${path} ${width}×900 active reveal ${JSON.stringify(sample)}`);
          assert.equal(sample.clientWidth, width);
          assert.equal(sample.reset, 0);
          assert.equal(sample.focusPreserved, true);
          if (sample.scrollWidth !== width || sample.reached !== 0) overflows.push({ path, width, ...sample });

          await overlay.getByRole('button', { name: 'Bỏ qua phần mở đầu', exact: true }).press('Enter');
          await expect(overlay).toHaveCount(0);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
          await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
  assert.deepEqual(overflows, [], 'The reveal must fit the desktop document throughout the intro');
});
