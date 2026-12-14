import { test } from 'node:test';
import { expect } from '@playwright/test';
import { learner, responseFor } from './s2-learner-direct-fixture.mjs';

const inside = (a, b, eps = 1) => a.left >= b.left - eps && a.right <= b.right + eps && a.top >= b.top - eps && a.bottom <= b.bottom + eps;
const overlaps = (a, b, eps = 1) => a.left < b.right - eps && a.right > b.left + eps && a.top < b.bottom - eps && a.bottom > b.top + eps;

test('S4 wallet available actions stay inside controls and card without overlap', { timeout: 60_000 }, async () => {
  const { page } = learner;
  expect(page.viewportSize()).toEqual({ width: 1440, height: 900 });
  const walletLoaded = responseFor(page, 'GET', '/api/wallet/me');
  const txLoaded = responseFor(page, 'GET', '/api/wallet/me/transactions');
  await page.goto('/learner/wallet');
  expect((await walletLoaded).status()).toBe(200);
  expect((await txLoaded).status()).toBe(200);

  const card = page.locator('.wallet-card--available');
  const actions = card.locator('.wallet-card-actions');
  const depositBtn = actions.locator('button');
  const requestsLink = actions.locator('a[href="/requests"]');
  await expect(card).toBeVisible();
  await expect(card.locator('.wallet-card-amount')).toHaveText(/\d[\d.]*\s*đ/);
  await expect(depositBtn).toBeVisible();
  await expect(requestsLink).toBeVisible();

  const m = await page.evaluate(async () => {
    await document.fonts.ready;
    const cardEl = document.querySelector('.wallet-card--available');
    const actionsEl = cardEl?.querySelector('.wallet-card-actions');
    const btnEl = actionsEl?.querySelector('button');
    const linkEl = actionsEl?.querySelector('a[href="/requests"]');
    if (!cardEl || !actionsEl || !btnEl || !linkEl) return null;
    const snap = () => [cardEl, actionsEl, btnEl, linkEl].map(el => el.getBoundingClientRect().toJSON());
    for (let i = 0, prev = JSON.stringify(snap()); i < 10; i++) {
      await new Promise(r => requestAnimationFrame(r));
      const cur = JSON.stringify(snap());
      if (cur === prev) break;
      prev = cur;
    }
    const textRects = el => {
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), rects = [];
      for (let n; (n = w.nextNode()); ) {
        if (!n.textContent?.trim()) continue;
        const r = document.createRange();
        r.selectNodeContents(n);
        rects.push(...[...r.getClientRects()].filter(x => x.width > 0 && x.height > 0).map(x => x.toJSON()));
      }
      return rects;
    };
    const box = el => ({ ...el.getBoundingClientRect().toJSON(), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth });
    return {
      docScrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      card: box(cardEl),
      actions: box(actionsEl),
      deposit: { box: box(btnEl), textRects: textRects(btnEl) },
      link: { box: box(linkEl), textRects: textRects(linkEl) },
    };
  });

  expect(m).not.toBeNull();
  expect(m.docScrollWidth, 'page horizontal scroll').toBeLessThanOrEqual(m.innerWidth);
  expect(m.card.scrollWidth, 'card scrollWidth').toBeLessThanOrEqual(m.card.clientWidth + 1);
  expect(m.actions.scrollWidth, 'actions scrollWidth').toBeLessThanOrEqual(m.actions.clientWidth + 1);
  expect(overlaps(m.deposit.box, m.link.box), 'controls overlap').toBe(false);
  for (const [name, ctrl, neighbor] of [['deposit', m.deposit, m.link.box], ['requestsLink', m.link, m.deposit.box]]) {
    expect(ctrl.box.width, `${name} width`).toBeGreaterThan(0);
    expect(ctrl.box.height, `${name} height`).toBeGreaterThan(0);
    expect(ctrl.box.scrollWidth, `${name} scrollWidth`).toBeLessThanOrEqual(ctrl.box.clientWidth + 1);
    expect(inside(ctrl.box, m.card), `${name} inside card`).toBe(true);
    expect(ctrl.textRects.length, `${name} textRects`).toBeGreaterThan(0);
    for (const rect of ctrl.textRects) {
      expect(inside(rect, ctrl.box), `${name} text inside control`).toBe(true);
      expect(inside(rect, m.card), `${name} text inside card`).toBe(true);
      expect(overlaps(rect, neighbor), `${name} text overlaps neighbor`).toBe(false);
    }
  }

  const requestsLoaded = responseFor(page, 'GET', '/api/requests');
  await requestsLink.click();
  expect((await requestsLoaded).status()).toBe(200);
  await expect(page).toHaveURL(url => url.pathname === '/requests');
  await expect(page.getByRole('main')).toBeVisible();
});
