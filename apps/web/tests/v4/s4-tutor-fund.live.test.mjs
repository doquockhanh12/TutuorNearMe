import assert from 'node:assert/strict';
import test from 'node:test';
import { expect } from '@playwright/test';
import { live, tutor } from './s2-learner-direct-fixture.mjs';

const BALANCE_API = '/api/charity-fund/balance';
const ROUTE_PATH = '/tutor/charity';
const BALANCE_KICKER = 'SỐ DƯ QUỸ TRẺ EM ĐÃ GHI SỔ';
const DEMO_KICKER = 'TỔNG SỐ TIỀN HỆ THỐNG ĐÃ ĐÓNG GÓP VÀO QUỸ TRẺ EM';
const GUEST_LOGIN_CTA = 'Đăng nhập để xem số dư quỹ';
const TUTOR_REWARDS_CTA = 'Sang trang Xét thưởng';
const UNAVAILABLE_COPY = 'Không tải được số dư quỹ.';
const FAULT_REQUEST_ID = 's4-tutor-fund-503';
const DESKTOP_VIEWPORT = { width: 1440, height: 900 };
const FORBIDDEN_UI_LEAK_RE = /\b(?:API-306|FIN-22|WEB-021|WEB-027|WEB-051|TEST MONEY|INTERNAL_DRAFT_NOTICE)\b/;
const PII_OR_SECRET_RE = /(?:[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|(?:\+84|0)(?:\d[\s.-]?){8,10}\d|\bBearer\s+[A-Za-z0-9._-]+)/i;

async function assertLive200Zero(response) {
  assert.equal(response.status(), 200);
  const cacheControl = response.headers()['cache-control'] ?? '';
  assert.match(cacheControl, /\bprivate\b/i);
  assert.match(cacheControl, /\bno-store\b/i);

  let payload;
  try {
    payload = JSON.parse(await response.text());
  } catch {
    assert.fail('Expected valid JSON response for charity fund balance');
  }
  assert.equal(
    payload !== null && typeof payload === 'object' && !Array.isArray(payload),
    true,
    'Expected JSON object response for charity fund balance',
  );
  const keys = Object.keys(payload).sort();
  assert.equal(
    keys.length === 2 && keys[0] === 'balanceExact' && keys[1] === 'currency',
    true,
    'Unexpected response keys in charity fund balance payload',
  );
  assert.equal(typeof payload.currency === 'string', true, 'Expected string currency in balance payload');
  assert.equal(payload.currency === 'VND', true, 'Expected VND currency in balance payload');
  assert.equal(typeof payload.balanceExact === 'string', true, 'Expected string balanceExact in balance payload');
  assert.equal(payload.balanceExact === '0.00', true, 'Expected 0.00 balanceExact in balance payload');
  assert.deepEqual(payload, { currency: 'VND', balanceExact: '0.00' });

  await expect(tutor.page).toHaveURL(url => url.pathname === ROUTE_PATH);
  await expect(tutor.page.getByText(BALANCE_KICKER, { exact: true })).toBeVisible();
  await expect(tutor.page.getByTestId('charity-total-allocated')).toHaveText('0 đ');
  await expect(tutor.page.getByRole('link', { name: GUEST_LOGIN_CTA, exact: true })).toHaveCount(0);

  const rewardsLink = tutor.page.getByRole('link', { name: TUTOR_REWARDS_CTA, exact: true });
  await expect(rewardsLink).toBeVisible();
  await expect(rewardsLink).toHaveAttribute('href', '/tutor/rewards');

  await expect(tutor.page.getByText(DEMO_KICKER, { exact: true })).toHaveCount(0);
}

async function assertNoOverflowOrLeak() {
  const layout = await tutor.page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    bodyText: document.body.innerText ?? '',
  }));
  assert.ok(layout.scrollWidth <= layout.innerWidth, `Horizontal overflow: ${layout.scrollWidth} > ${layout.innerWidth}`);
  assert.equal(FORBIDDEN_UI_LEAK_RE.test(layout.bodyText), false, 'Forbidden UI leak marker detected in page body');
  assert.equal(/\bdemo\b/i.test(layout.bodyText), false, 'Forbidden demo text detected in page body');
  assert.equal(PII_OR_SECRET_RE.test(layout.bodyText), false, 'PII or secret pattern detected in page body');
}

test('WEB-051: Tutor /tutor/charity desktop shows live 0.00 balance, explicit 503 unavailable state, and restores 0 after unroute', { timeout: 45_000 }, async () => {
  assert.equal(process.env.TNM_S4_SIMULATED, '1', 'TNM_S4_SIMULATED=1 is required');
  assert.equal(new URL(live.origin).hostname, '127.0.0.1', 'live.origin must be 127.0.0.1 loopback');

  const pageErrors = [];
  const mutatingRequests = [];
  const onPageError = error => pageErrors.push(error.message);
  const onRequest = request => {
    const reqUrl = new URL(request.url());
    if (reqUrl.origin === live.origin && reqUrl.pathname.startsWith('/api/charity-fund') && request.method() !== 'GET') {
      mutatingRequests.push(`${request.method()} ${reqUrl.pathname}`);
    }
  };
  const balanceMatcher = url => url.origin === live.origin && url.pathname === BALANCE_API;
  const faultHandler = route => {
    if (route.request().method() !== 'GET') return route.fallback();
    return route.fulfill({
      status: 503,
      contentType: 'application/json',
      headers: {
        'Cache-Control': 'private, no-store',
        'X-Request-Id': FAULT_REQUEST_ID,
      },
      body: JSON.stringify({
        code: 'CHARITY_FUND_BALANCE_UNAVAILABLE',
        message: 'Charity fund balance is unavailable',
      }),
    });
  };

  tutor.page.on('pageerror', onPageError);
  tutor.page.on('request', onRequest);

  try {
    await tutor.page.setViewportSize(DESKTOP_VIEWPORT);

    const initialResponsePromise = tutor.page.waitForResponse(response => (
      response.request().method() === 'GET' && new URL(response.url()).pathname === BALANCE_API
    ));
    await tutor.page.goto(ROUTE_PATH);
    await assertLive200Zero(await initialResponsePromise);
    await assertNoOverflowOrLeak();

    await tutor.page.route(balanceMatcher, faultHandler);
    const faultResponsePromise = tutor.page.waitForResponse(response => (
      response.request().method() === 'GET' && new URL(response.url()).pathname === BALANCE_API
    ));
    await tutor.page.reload();
    const faultResponse = await faultResponsePromise;
    assert.equal(faultResponse.status(), 503);

    const hero = tutor.page.getByTestId('charity-gift-hero');
    await expect(hero.getByText(BALANCE_KICKER, { exact: true })).toBeVisible();
    await expect(hero.getByRole('status')).toContainText(UNAVAILABLE_COPY);
    await expect(hero.getByRole('status')).toContainText(`Mã yêu cầu ${FAULT_REQUEST_ID}.`);
    await expect(tutor.page.getByTestId('charity-total-allocated')).toHaveCount(0);
    await expect(hero).not.toContainText('0 đ');
    const heroText = await hero.innerText();
    assert.doesNotMatch(heroText, /\d[\d.,]*\s*(?:đ|₫|VND)\b/i);
    await assertNoOverflowOrLeak();

    await tutor.page.unroute(balanceMatcher, faultHandler);
    const restoredResponsePromise = tutor.page.waitForResponse(response => (
      response.request().method() === 'GET' && new URL(response.url()).pathname === BALANCE_API
    ));
    await tutor.page.reload();
    await assertLive200Zero(await restoredResponsePromise);
    await assertNoOverflowOrLeak();

    assert.deepEqual(mutatingRequests, []);
    assert.deepEqual(pageErrors, []);
  } finally {
    await tutor.page.unroute(balanceMatcher, faultHandler).catch(() => {});
    tutor.page.off('request', onRequest);
    tutor.page.off('pageerror', onPageError);
  }
});
