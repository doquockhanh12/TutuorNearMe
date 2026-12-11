import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { expect } from '@playwright/test';
import { db, learner, live, tutor } from './s2-learner-direct-fixture.mjs';

const BALANCE_API = '/api/charity-fund/balance';
const LEGACY_BALANCE_API = '/api/public/charity-fund/balance';
const FUND_NAME = 'Quỹ Quyên Góp Trẻ Em Nghèo Học Tập';
const BALANCE_KICKER = 'SỐ DƯ QUỸ TRẺ EM ĐÃ GHI SỔ';
const DEMO_KICKER = 'TỔNG SỐ TIỀN HỆ THỐNG ĐÃ ĐÓNG GÓP VÀO QUỸ TRẺ EM';
const GUEST_LOGIN_CTA = 'Đăng nhập để xem số dư quỹ';
const TUTOR_REWARDS_CTA = 'Sang trang Xét thưởng';
const UNAVAILABLE_COPY = 'Không tải được số dư quỹ.';
const DESKTOP_VIEWPORT = { width: 1440, height: 900 };
const BALANCE_DECIMAL_RE = /^-?\d+\.\d{2}$/;
const FORBIDDEN_UI_LEAK_RE = /\b(?:API-306|FIN-22|WEB-021|WEB-027|WEB-051|TEST MONEY|INTERNAL_DRAFT_NOTICE)\b/;

function formatExpectedCharityVnd(balanceExact) {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(balanceExact);
  assert.ok(match, `Expected exact 2-decimal VND string, got: ${balanceExact}`);
  const [, sign, whole, fraction = ''] = match;
  const integer = BigInt(whole);
  const decimal = Number(fraction) ? `,${fraction.padEnd(2, '0')}` : '';
  const prefix = integer || decimal ? sign : '';
  return `${prefix}${new Intl.NumberFormat('vi-VN').format(integer)}${decimal} đ`;
}

async function openGuestPage() {
  const browser = learner.context.browser();
  assert.ok(browser, 'Expected shared Playwright browser from s2-learner-direct-fixture');
  const context = await browser.newContext({
    baseURL: live.origin,
    viewport: DESKTOP_VIEWPORT,
    timezoneId: 'Asia/Ho_Chi_Minh',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  await context.route('**/*', route => (
    new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort()
  ));
  const page = await context.newPage();
  return { context, page };
}

async function readCharityLedgerOracle() {
  const { rows: [raw] } = await db.query(`
    SELECT round(
      coalesce(sum(le.amount_minor::numeric + le.fraction_hundredths::numeric * 0.01), 0::numeric),
      2
    )::text AS balance_exact
    FROM public.financial_accounts fa
    JOIN public.ledger_entries le ON le.financial_account_id = fa.id
    JOIN public.ledger_transactions lt ON lt.id = le.transaction_id
    WHERE fa.account_type = 'tutor_reward_sandbox_donation'
      AND fa.owner_user_id IS NULL
      AND fa.currency = 'VND'
      AND lt.status = 'posted'
  `);
  const { rows: [view] } = await db.query(`
    SELECT round(coalesce(sum(balance_exact), 0::numeric), 2)::text AS balance_exact
    FROM public.financial_account_balances
    WHERE account_type = 'tutor_reward_sandbox_donation'
      AND owner_user_id IS NULL
      AND currency = 'VND'
  `);
  assert.match(raw.balance_exact, BALANCE_DECIMAL_RE);
  assert.equal(view.balance_exact, raw.balance_exact, 'financial_account_balances view must equal raw posted ledger sum');
  return raw.balance_exact;
}

async function expectBalanceResponse200(response, expectedExact) {
  const bodyText = await response.text();
  assert.equal(response.status(), 200, `Expected 200 from ${BALANCE_API}, got ${response.status()}: ${bodyText}`);
  assert.equal(response.headers()['cache-control'], 'private, no-store');
  const body = JSON.parse(bodyText);
  assert.deepEqual(Object.keys(body).sort(), ['balanceExact', 'currency']);
  assert.equal(body.currency, 'VND');
  assert.match(body.balanceExact, BALANCE_DECIMAL_RE);
  assert.equal(body.balanceExact, expectedExact);
  return body;
}

async function expectNoDemoOrLeak(page) {
  const main = page.getByRole('main');
  await expect(main).toBeVisible();
  await expect(page.getByTestId('charity-accounting-breakdown')).toHaveCount(0);
  await expect(page.getByText(DEMO_KICKER)).toHaveCount(0);
  await expect(main.getByRole('alert')).toHaveCount(0);
  const mainText = await main.innerText();
  assert.doesNotMatch(mainText, FORBIDDEN_UI_LEAK_RE);
  const noHorizontalOverflow = await page.evaluate(() => (
    document.documentElement.scrollWidth <= window.innerWidth
  ));
  assert.equal(noHorizontalOverflow, true, 'Expected zero horizontal overflow at desktop 1440x900');
}

async function expectCharityCoreSections(page) {
  await expect(page.getByTestId('charity-fund-page')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: FUND_NAME, exact: true })).toBeVisible();
  await expect(page.getByText('QUỸ QUYÊN GÓP DO HỆ THỐNG TỰ CHI TRẢ', { exact: true })).toBeVisible();
  await expect(page.getByTestId('charity-gift-hero')).toBeVisible();
  await expect(page.getByTestId('giant-toy-giftbox')).toBeVisible();
  await expect(page.getByTestId('charity-gratitude-message')).toBeVisible();
  await expect(page.getByTestId('charity-policy-section')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Xem đầy đủ thể lệ' })).toHaveAttribute('href', '/policies?tab=rewards');
}

async function expectLiveCharityRoute(actor, routePath, expectedExact, { expectTutorRewardsLink }) {
  const pageErrors = [];
  const onPageError = error => pageErrors.push(error.message);
  actor.page.on('pageerror', onPageError);
  try {
    const balanceResponsePromise = actor.page.waitForResponse(response => (
      response.request().method() === 'GET' && new URL(response.url()).pathname === BALANCE_API
    ));
    await actor.page.goto(routePath);
    const balanceResponse = await balanceResponsePromise;
    const reqHeaders = balanceResponse.request().headers();
    assert.equal(reqHeaders['x-account-id'], actor.headers['X-Account-Id']);
    assert.equal(reqHeaders['x-account-context'], actor.headers['X-Account-Context']);
    await expectBalanceResponse200(balanceResponse, expectedExact);

    await expect(actor.page).toHaveURL(url => url.pathname === routePath);
    await expectCharityCoreSections(actor.page);
    await expect(actor.page.getByText(BALANCE_KICKER, { exact: true })).toBeVisible();
    await expect(actor.page.getByTestId('charity-total-allocated')).toHaveText(formatExpectedCharityVnd(expectedExact));
    await expect(actor.page.getByRole('link', { name: GUEST_LOGIN_CTA, exact: true })).toHaveCount(0);

    const rewardsLink = actor.page.getByRole('link', { name: TUTOR_REWARDS_CTA, exact: true });
    if (expectTutorRewardsLink) {
      await expect(rewardsLink).toBeVisible();
      await expect(rewardsLink).toHaveAttribute('href', '/tutor/rewards');
    } else {
      await expect(rewardsLink).toHaveCount(0);
    }

    await expectNoDemoOrLeak(actor.page);
    assert.deepEqual(pageErrors, []);
  } finally {
    actor.page.off('pageerror', onPageError);
  }
}

test('WEB-021 / WEB-027 / WEB-051 / API-306: guest /charity shows intro and login CTA with zero balance requests; guest API returns 401 and legacy path 404', { timeout: 45_000 }, async () => {
  const { context, page } = await openGuestPage();
  const apiRequests = [];
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('request', req => {
    const url = new URL(req.url());
    if (url.origin === live.origin && url.pathname.startsWith('/api/')) {
      apiRequests.push({ method: req.method(), path: url.pathname });
    }
  });

  try {
    const authProbe = page.waitForResponse(response => (
      response.request().method() === 'GET' && new URL(response.url()).pathname === '/api/auth/me'
    ));
    await page.goto('/charity');
    assert.equal((await authProbe).status(), 401);
    await page.waitForLoadState('networkidle');

    await expectCharityCoreSections(page);
    const loginCta = page.getByRole('link', { name: GUEST_LOGIN_CTA, exact: true });
    await expect(loginCta).toBeVisible();
    await expect(loginCta).toHaveAttribute('href', '/login?redirect=%2Fcharity');
    await expect(page.getByTestId('charity-total-allocated')).toHaveCount(0);
    await expect(page.getByText(BALANCE_KICKER)).toHaveCount(0);
    await expect(page.getByRole('link', { name: TUTOR_REWARDS_CTA, exact: true })).toHaveCount(0);
    await expectNoDemoOrLeak(page);

    assert.deepEqual(
      apiRequests.filter(entry => entry.path.includes('charity-fund')),
      [],
      'Guest /charity must never call charity-fund balance APIs',
    );

    await loginCta.click();
    await expect(page).toHaveURL(url => (
      url.pathname === '/login' && url.searchParams.get('redirect') === '/charity'
    ));

    await page.goto('/learner/charity');
    await expect(page).toHaveURL(url => (
      url.pathname === '/login' && url.searchParams.get('redirect') === '/learner/charity'
    ), { timeout: 10_000 });
    await page.goto('/tutor/charity');
    await expect(page).toHaveURL(url => (
      url.pathname === '/login' && url.searchParams.get('redirect') === '/tutor/charity'
    ), { timeout: 10_000 });
    assert.deepEqual(
      apiRequests.filter(entry => entry.path.includes('charity-fund')),
      [],
      'Guest redirects on protected charity routes must never call charity-fund balance APIs',
    );

    const guestBalance = await page.request.get(BALANCE_API);
    assert.equal(guestBalance.status(), 401);
    const guestBalanceBody = await guestBalance.json();
    assert.equal(guestBalanceBody.code, 'AUTH_SESSION_INVALID');
    assert.equal('balanceExact' in guestBalanceBody, false);

    const forgedContext = await page.request.get(BALANCE_API, { headers: learner.headers });
    assert.equal(forgedContext.status(), 401);
    assert.equal((await forgedContext.json()).code, 'AUTH_SESSION_INVALID');

    const legacyGuest = await page.request.get(LEGACY_BALANCE_API);
    assert.equal(legacyGuest.status(), 404);

    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test('API-306 / FIN-22: authenticated learner and tutor read exact 0.00 VND from isolated ledger with private, no-store and strict context/query rejection', { timeout: 45_000 }, async () => {
  const expectedInitial = await readCharityLedgerOracle();
  assert.equal(expectedInitial, '0.00', 'Fresh isolated loopback ledger must start at 0.00 VND');
  assert.equal(formatExpectedCharityVnd(expectedInitial), '0 đ');

  const learnerRes = await learner.page.request.get(BALANCE_API, { headers: learner.headers });
  await expectBalanceResponse200(learnerRes, expectedInitial);

  const tutorRes = await tutor.page.request.get(BALANCE_API, { headers: tutor.headers });
  await expectBalanceResponse200(tutorRes, expectedInitial);

  const authRejectionCases = [
    ['missing both context headers', undefined],
    ['missing X-Account-Context', { 'X-Account-Id': learner.headers['X-Account-Id'] }],
    ['missing X-Account-Id', { 'X-Account-Context': learner.headers['X-Account-Context'] }],
    ['malformed X-Account-Id UUID', { 'X-Account-Id': 'not-a-uuid', 'X-Account-Context': learner.headers['X-Account-Context'] }],
    ['stale X-Account-Context UUID', { 'X-Account-Id': learner.headers['X-Account-Id'], 'X-Account-Context': randomUUID() }, 409, 'AUTH_ACCOUNT_CONTEXT_CHANGED'],
    ['cross-account signed headers', tutor.headers, 409, 'AUTH_ACCOUNT_CONTEXT_CHANGED'],
    ['conflicting cookie and bearer transport', { ...learner.headers, Authorization: 'Bearer conflicting-transport-token' }],
  ];
  for (const [label, headers, expectedStatus = 401, expectedCode = 'AUTH_SESSION_INVALID'] of authRejectionCases) {
    const res = await learner.page.request.get(BALANCE_API, headers ? { headers } : undefined);
    assert.equal(res.status(), expectedStatus, `Unexpected status for ${label}`);
    const body = await res.json();
    assert.equal(body.code, expectedCode, `Unexpected code for ${label}`);
    assert.equal('balanceExact' in body, false);
  }

  for (const query of [`accountId=${learner.id}`, 'currency=VND', 'includePending=true']) {
    const res = await learner.page.request.get(`${BALANCE_API}?${query}`, { headers: learner.headers });
    assert.equal(res.status(), 400, `Expected 400 for unexpected query ?${query}, got ${res.status()}`);
  }

  const legacyAuthed = await learner.page.request.get(LEGACY_BALANCE_API, { headers: learner.headers });
  assert.equal(legacyAuthed.status(), 404);
});

test('WEB-021 / WEB-027 / WEB-051: authenticated desktop routes render live 0.00 VND balance without demo fallback and enforce role guards', { timeout: 45_000 }, async () => {
  await expectLiveCharityRoute(learner, '/charity', '0.00', { expectTutorRewardsLink: false });
  await expectLiveCharityRoute(learner, '/learner/charity', '0.00', { expectTutorRewardsLink: false });
  await expectLiveCharityRoute(tutor, '/charity', '0.00', { expectTutorRewardsLink: true });
  await expectLiveCharityRoute(tutor, '/tutor/charity', '0.00', { expectTutorRewardsLink: true });

  await learner.page.goto('/tutor/charity');
  await expect(learner.page).toHaveURL(url => url.pathname === '/learner/search', { timeout: 10_000 });
  await expect(learner.page.getByTestId('charity-fund-page')).toHaveCount(0);

  await tutor.page.goto('/learner/charity');
  await expect(tutor.page).toHaveURL(url => url.pathname === '/tutor/dashboard', { timeout: 10_000 });
  await expect(tutor.page.getByTestId('charity-fund-page')).toHaveCount(0);
});

test('WEB-021 / WEB-027 [controlled fault]: desktop 503 unavailable state renders explicit status error and never fabricates 0 đ or demo data', { timeout: 45_000 }, async () => {
  const faultPage = await learner.context.newPage();
  const pageErrors = [];
  faultPage.on('pageerror', error => pageErrors.push(error.message));
  let faultRequestId = 's4-charity-503-fault';

  try {
    // Explicitly scoped controlled-fault interception for the non-live 503 UI error branch only.
    await faultPage.route(url => url.origin === live.origin && url.pathname === BALANCE_API, route => (
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        headers: {
          'Cache-Control': 'private, no-store',
          ...(faultRequestId ? { 'X-Request-Id': faultRequestId } : {}),
        },
        body: JSON.stringify({
          code: 'CHARITY_FUND_BALANCE_UNAVAILABLE',
          message: 'Charity fund balance is unavailable',
        }),
      })
    ));

    const firstFault = faultPage.waitForResponse(response => (
      response.request().method() === 'GET' && new URL(response.url()).pathname === BALANCE_API
    ));
    await faultPage.goto('/charity');
    assert.equal((await firstFault).status(), 503);

    await expectCharityCoreSections(faultPage);
    const hero = faultPage.getByTestId('charity-gift-hero');
    await expect(hero.getByText(BALANCE_KICKER, { exact: true })).toBeVisible();
    await expect(hero.getByRole('status')).toContainText(UNAVAILABLE_COPY);
    await expect(hero.getByRole('status')).toContainText('Mã yêu cầu s4-charity-503-fault.');
    await expect(faultPage.getByTestId('charity-total-allocated')).toHaveCount(0);
    await expect(hero).not.toContainText('0 đ');
    await expectNoDemoOrLeak(faultPage);

    faultRequestId = null;
    const secondFault = faultPage.waitForResponse(response => (
      response.request().method() === 'GET' && new URL(response.url()).pathname === BALANCE_API
    ));
    await faultPage.goto('/learner/charity');
    assert.equal((await secondFault).status(), 503);

    await expect(hero.getByRole('status')).toHaveText(UNAVAILABLE_COPY);
    await expect(faultPage.getByTestId('charity-total-allocated')).toHaveCount(0);
    await expect(hero).not.toContainText('0 đ');
    await expectNoDemoOrLeak(faultPage);
    assert.deepEqual(pageErrors, []);
  } finally {
    await faultPage.close();
  }
});

test('WEB-021 / WEB-027 / WEB-051: controlled 125000.50 VND response renders exact decimals for learner and tutor', { timeout: 45_000 }, async () => {
  // Controlled response tests formatting only. Real nonzero ledger/API parity is a separate pending Rewards case.
  const expected = '125000.50';
  assert.equal(formatExpectedCharityVnd(expected), '125.000,50 đ');
  const handler = route => route.fulfill({ status: 200, contentType: 'application/json',
    headers: { 'Cache-Control': 'private, no-store' },
    body: JSON.stringify({ balanceExact: expected, currency: 'VND' }) });
  const matchesBalance = url => url.origin === live.origin && url.pathname === BALANCE_API;
  await learner.context.route(matchesBalance, handler);
  await tutor.context.route(matchesBalance, handler);
  try {
    await expectLiveCharityRoute(learner, '/learner/charity', expected, { expectTutorRewardsLink: false });
    await expectLiveCharityRoute(tutor, '/charity', expected, { expectTutorRewardsLink: true });
    await expectLiveCharityRoute(tutor, '/tutor/charity', expected, { expectTutorRewardsLink: true });
  } finally {
    await learner.context.unroute(matchesBalance, handler);
    await tutor.context.unroute(matchesBalance, handler);
  }
});
