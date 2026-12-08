import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, firefox, webkit } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const engine = process.env.S2_PUBLIC_ENGINE || 'chromium';
const output = resolve('tmp/s2-request-route-agent/public-desktop', engine);
const home = { path: '/', action: page => page.getByRole('button', { name: 'Bắt đầu ngay', exact: true }) };
const learner = { path: '/learner', action: page => page.locator('.public-hero__actions').getByRole('link', { name: 'Tìm gia sư ngay', exact: true }) };
const tutor = { path: '/tutor', action: page => page.locator('.public-hero__actions').getByRole('link', { name: 'Đăng ký làm Gia sư ngay', exact: true }) };
const help = { path: '/help', action: page => page.getByRole('textbox', { name: 'Tìm kiếm trợ giúp' }) };
const legal = { path: '/policies', action: page => page.getByRole('tab').first() };
let browser;

before(async () => {
  await mkdir(output, { recursive: true });
  browser = engine === 'firefox' ? await firefox.launch()
    : engine === 'webkit' ? await webkit.launch() : await browserFixture();
  console.log(`Desktop ${engine} ${browser.version()}, guest API fixture, Web artifact ${process.env.S0_WEB_DIST}`);
});
after(() => browser?.close());

const nameFor = path => path === '/' ? 'home' : path.slice(1);
const documentWidth = page => page.evaluate(() => ({ viewport: document.documentElement.clientWidth, body: document.documentElement.scrollWidth }));

async function inspectFocus(page) {
  await page.evaluate(() => {
    window.describeFocusStyle = element => {
      const style = getComputedStyle(element);
      const after = getComputedStyle(element, '::after');
      return [style.outline, style.boxShadow, style.backgroundColor, style.textDecoration, style.border,
        after.content, after.opacity, after.transform, after.backgroundColor].join('|');
    };
    window.focusStyle = new WeakMap();
    window.focusOrder = new WeakMap();
    document.querySelectorAll('a[href], button, input, textarea, select, [tabindex], summary').forEach((element, index) => {
      window.focusStyle.set(element, window.describeFocusStyle(element));
      window.focusOrder.set(element, index);
    });
  });
  const current = () => page.evaluate(() => {
    const element = document.activeElement;
    const rect = element.getBoundingClientRect();
    const left = Math.max(0, rect.left), right = Math.min(innerWidth, rect.right);
    const top = Math.max(0, rect.top), bottom = Math.min(innerHeight, rect.bottom);
    const hit = [0.2, 0.5, 0.8].flatMap(x => [0.2, 0.5, 0.8].map(y =>
      document.elementFromPoint(left + (right - left) * x, top + (bottom - top) * y)));
    const exposed = hit.some(node => element.contains(node));
    return {
      index: window.focusOrder.get(element) ?? -1,
      label: (element.getAttribute('aria-label') || element.textContent.trim() || element.getAttribute('placeholder') || element.tagName).slice(0, 80),
      inViewport: rect.width > 0 && rect.height > 0 && rect.right > 0 && rect.left < innerWidth && rect.bottom > 0 && rect.top < innerHeight,
      exposed,
      occluder: exposed ? null : hit[4]?.className?.toString().slice(0, 100),
      styled: element.matches(':focus-visible') && window.focusStyle.get(element) !== window.describeFocusStyle(element),
    };
  });
  const trail = [];
  for (let index = 0; index < 8; index += 1) {
    await page.keyboard.press('Tab');
    const focused = await current();
    trail.push(focused);
  }
  await page.keyboard.press('Shift+Tab');
  return { trail, backward: (await current()).index === trail.at(-2).index };
}

for (const target of [home, learner, tutor, help, legal]) {
  test(`PUB-05 ${target.path} desktop readability, action, and keyboard order`, { timeout: 85_000 }, async () => {
    const problems = [];
    for (const theme of ['light', 'dark']) {
      const settings = [{ width: 1440, height: 900, zoom: '100%' }, { width: 1024, height: 900, zoom: '100%' }];
      if (target === help || target === legal) settings.push({ width: 720, height: 450, zoom: '200% reflow at 1440×900' });
      for (const { width, height, zoom } of settings) {
        const caseName = `${target.path} ${theme} ${width}×${height} ${zoom}`;
        const { page, context, pageErrors } = await scenario(browser, { role: 'guest' }, { width, theme });
        try {
          await page.setViewportSize({ width, height });
          await page.goto(target.path, { waitUntil: 'domcontentloaded' });
          await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
          const heading = page.getByRole('heading', { level: 1 });
          await expect(heading).toBeVisible();
          await expect(page.getByTestId('book-intro-overlay')).toHaveCount(0);
          await expect(page.getByText('Tài khoản đang mở đã thay đổi.', { exact: false })).toHaveCount(0);
          await page.evaluate(() => document.fonts.ready);
          const title = await heading.boundingBox();
          const layout = await documentWidth(page);
          const action = target.action(page);
          await expect(action).toBeVisible();
          const actionBox = await action.boundingBox();
          if (layout.body > layout.viewport) problems.push(`${caseName}: horizontal document overflow ${layout.body - layout.viewport}px`);
          if (title.x < -1 || title.x + title.width > width + 1) problems.push(`${caseName}: heading clipped horizontally`);
          if (actionBox.x < -1 || actionBox.x + actionBox.width > width + 1) problems.push(`${caseName}: primary control clipped horizontally`);
          await page.evaluate(() => window.scrollTo(0, 0));
          const { trail, backward } = await inspectFocus(page);
          const missed = trail.filter(step => step.index < 0 || !step.inViewport || !step.exposed || !step.styled);
          if (missed.length) problems.push(`${caseName}: focus ${JSON.stringify(missed)}`);
          if (!backward || !trail.every((step, index) => index === 0 || step.index > trail[index - 1].index)) {
            problems.push(`${caseName}: keyboard focus order does not follow the page or Shift+Tab did not return to the previous control`);
          }
          if (width === 1440 || missed.length) await page.screenshot({ path: resolve(output, `pub-05-${nameFor(target.path)}-${theme}-${width}.png`) });
          await action.click({ trial: true, timeout: 3000 });
          if (target === help) {
            const toggle = page.locator('main button[aria-expanded="false"]').first();
            await toggle.click();
            await expect(page.locator('main button[aria-expanded="true"]').first()).toBeVisible();
          } else if (target === legal) {
            const nextTab = page.getByRole('tab').nth(1);
            await nextTab.click();
            await expect(nextTab).toHaveAttribute('aria-selected', 'true');
          }
          expect(pageErrors, caseName).toEqual([]);
          console.log(`PUB-05 ${caseName} heading=${await heading.innerText()} controls=${trail.map(step => step.label).join(' > ')}`.replaceAll('\n', ' '));
        } catch (error) {
          problems.push(`${caseName}: ${error.message}`);
          console.log(`PUB-05 ${caseName}: ${error.message.split('\n')[0]}`);
        } finally {
          await context.close();
        }
      }
    }
    expect(problems, target.path).toEqual([]);
  });
}

const introCases = [home, learner, tutor].flatMap(target => [1024, 1440].map(width => ({ target, width })));
for (const { target, width } of introCases) {
  test(`PUB-06 ${target.path} ${width}×900 reduced motion and unavailable media`, { timeout: 45_000 }, async () => {
    const reduced = await scenario(browser, { role: 'guest' }, { theme: 'light', width });
    try {
      await reduced.page.goto(target.path, { waitUntil: 'domcontentloaded' });
      const overlay = reduced.page.getByTestId('book-intro-overlay');
      await expect(overlay).toHaveAttribute('data-portal-mode', 'reduced-motion');
      await expect(overlay.locator('video')).toHaveCount(0);
      await expect(overlay).toHaveCount(0, { timeout: 5000 });
      await expect(reduced.page.getByRole('heading', { level: 1 })).toBeVisible();
      await target.action(reduced.page).click({ trial: true });
      expect(reduced.pageErrors).toEqual([]);
      console.log(`PUB-06 ${target.path} ${width}×900 reduced motion completed and primary action hit-tested`);
    } finally {
      await reduced.context.close();
    }

    const missing = await scenario(browser, { role: 'guest' }, { theme: 'light', width });
    const mode = target === learner ? 'automatic fallback' : 'skip while playing';
    let releaseVideo;
    const videoPending = new Promise(resolve => { releaseVideo = resolve; });
    try {
      const failures = [];
      await missing.page.emulateMedia({ reducedMotion: 'no-preference' });
      await missing.page.route('**/portal/book-portal-*', async route => {
        const path = new URL(route.request().url()).pathname;
        if (path.endsWith('.webm')) await Promise.all([videoPending, delay(850)]);
        else await delay(300);
        failures.push(path);
        await route.fulfill({ status: 404 });
      });
      await missing.page.goto(target.path, { waitUntil: 'domcontentloaded' });
      const overlay = missing.page.getByTestId('book-intro-overlay');
      const supportsVideo = await missing.page.evaluate(() => {
        const video = document.createElement('video');
        return video.canPlayType('video/webm; codecs="vp9"') !== '' || video.canPlayType('video/webm') !== '';
      });
      if (supportsVideo) await expect(overlay).toHaveAttribute('data-portal-mode', 'cinema-video');
      releaseVideo();
      await expect(overlay).toHaveAttribute('data-portal-mode', 'poster-fallback', { timeout: 6000 });
      await expect.poll(() => failures.some(path => path.endsWith('-door.jpg'))).toBe(true);
      expect(failures.some(path => path.endsWith('.webm'))).toBe(supportsVideo);
      await missing.page.screenshot({ path: resolve(output, `pub-06-${nameFor(target.path)}-${width}-fallback.png`) });
      const skip = overlay.getByRole('button', { name: 'Bỏ qua phần mở đầu', exact: true });
      await expect(skip).toBeVisible();
      if (target !== learner) await skip.click();
      await expect(overlay).toHaveCount(0, { timeout: 12000 });
      await expect(missing.page.getByRole('heading', { level: 1 })).toBeVisible();
      await target.action(missing.page).click({ trial: true });
      if (target === home) {
        await target.action(missing.page).click();
        await missing.page.getByRole('link', { name: /cổng người học/i }).first().click();
        await expect(missing.page).toHaveURL(/\/learner$/);
      } else if (target === learner) {
        await target.action(missing.page).click();
        await expect(missing.page).toHaveURL(/#finder$/);
      } else {
        await target.action(missing.page).click();
        await expect(missing.page).toHaveURL(url => url.pathname === '/register/start' && url.searchParams.get('role') === 'tutor');
        await expect(missing.page.getByRole('heading', { name: 'Bạn đã từng đăng ký tài khoản với TutorNearMe chưa?' })).toBeVisible();
      }
      expect(missing.pageErrors).toEqual([]);
      console.log(`PUB-06 ${target.path} ${width}×900 ${mode}; ${supportsVideo ? 'failed WebM + stills' : 'native static mode + failed still'}; main navigation works`);
    } finally {
      releaseVideo();
      await missing.context.close();
    }
  });
}
