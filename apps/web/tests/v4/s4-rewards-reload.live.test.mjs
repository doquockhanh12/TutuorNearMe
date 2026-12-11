import test from 'node:test';
import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { tutor, live, db } from './s2-learner-direct-fixture.mjs';

const DESKTOP_VIEWPORT = { width: 1440, height: 900 };
const GOOGLE_FONTS_ORIGIN = 'https://fonts.googleapis.com';

function assertSyntheticEnvAndLoopback(origin) {
  assert.equal(process.env.TNM_S4_SIMULATED, '1');
  const parsed = new URL(origin);
  assert.equal(parsed.hostname, '127.0.0.1');
}

function getPathname(rawUrl) {
  if (!rawUrl) return '';
  try {
    return new URL(rawUrl).pathname;
  } catch {
    return '';
  }
}

function createRewardsRouteHandler(origin) {
  const expectedOrigin = new URL(origin).origin;
  return (route) => {
    let parsed;
    try {
      parsed = new URL(route.request().url());
    } catch {
      return route.abort();
    }
    if (parsed.origin === GOOGLE_FONTS_ORIGIN && parsed.pathname === '/css2') {
      return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    }
    if (
      parsed.origin === expectedOrigin ||
      parsed.protocol === 'data:' ||
      parsed.protocol === 'blob:'
    ) {
      return route.continue();
    }
    return route.abort();
  };
}

async function verifyRewardsApiResponse(res, expectedTutorId) {
  assert.equal(res.status(), 200);
  const contentType = res.headers()['content-type'] ?? '';
  assert.match(contentType, /application\/json/i);
  const cacheControl = (res.headers()['cache-control'] ?? '').toLowerCase();
  assert.ok(cacheControl.includes('private') && cacheControl.includes('no-store'));

  const body = await res.json();
  assert.equal(body?.tutorAccountId === expectedTutorId, true);
  assert.equal(body?.policy?.requiredQualifiedWeeks, 48);
  assert.equal(body?.policy?.livePayoutEnabled, false);
  assert.equal(body?.policy?.moneyScale, 100);
  assert.equal(Array.isArray(body?.recentCycles), true);
  assert.equal(body.recentCycles.length, 0);
  assert.equal(body?.cycle === null, true);
}

test('API-117 WEB-064 tutor rewards route loads empty state on 1440x900 with verified API and DB state', async () => {
  assertSyntheticEnvAndLoopback(live.origin);

  const page = await tutor.page.context().newPage();
  const sanitizePath = (rawUrl) => {
    const pathname = getPathname(rawUrl);
    if (!pathname) return '';
    return pathname
      .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=\/|$)/gi, '/:id')
      .replace(/\/\d+(?=\/|$)/g, '/:id');
  };
  const getErrorKind = (text) => {
    if (!text) return 'unknown';
    const netMatch = text.match(/net::ERR_[A-Z0-9_]+/);
    if (netMatch) return netMatch[0];
    const statusMatch = text.match(/\b(?:status(?:\s+of)?|HTTP)\s*:?\s*(\d{3})\b/i);
    if (statusMatch) return Number(statusMatch[1]);
    return 'unknown';
  };

  let pageErrorCount = 0;
  let consoleErrorCount = 0;
  const onPageError = () => {
    pageErrorCount += 1;
    console.info(
      'S4_ROUTE_CONSOLE',
      JSON.stringify({ path: sanitizePath(page.url()), kind: 'pageerror' }),
    );
  };
  const onConsole = (msg) => {
    if (msg.type() === 'error') {
      consoleErrorCount += 1;
      console.info(
        'S4_ROUTE_CONSOLE',
        JSON.stringify({
          path: sanitizePath(msg.location()?.url),
          kind: getErrorKind(msg.text()),
        }),
      );
    }
  };
  const routeHandler = createRewardsRouteHandler(live.origin);
  const expectedOrigin = new URL(live.origin).origin;
  const isRewardsApi = (res) => {
    if (res.request().method() !== 'GET') return false;
    try {
      const parsed = new URL(res.url());
      return parsed.origin === expectedOrigin && parsed.pathname === '/api/tutor/rewards';
    } catch {
      return false;
    }
  };

  await page.setViewportSize(DESKTOP_VIEWPORT);
  await page.route('**/*', routeHandler);
  page.on('pageerror', onPageError);
  page.on('console', onConsole);

  try {
    const dbResult = await db.query(
      'SELECT count(*)::int AS n FROM tnm_private.tutor_rewards_cycles WHERE tutor_account_id=$1',
      [tutor.id],
    );
    assert.equal(dbResult.rows[0]?.n, 0);

    const initialResPromise = page.waitForResponse(isRewardsApi);
    await page.goto(`${live.origin}/tutor/rewards`, { waitUntil: 'domcontentloaded' });
    const initialRes = await initialResPromise;
    await verifyRewardsApiResponse(initialRes, tutor.id);

    const reloadResPromise = page.waitForResponse(isRewardsApi);
    await page.reload({ waitUntil: 'domcontentloaded' });
    const reloadRes = await reloadResPromise;
    await verifyRewardsApiResponse(reloadRes, tutor.id);

    await expect(page).toHaveURL(
      (url) => url.origin === live.origin && url.pathname === '/tutor/rewards',
    );
    await expect(
      page.getByRole('heading', { name: 'Kỳ xét thưởng 48 tuần đạt chuẩn' }),
    ).toBeVisible();
    await expect(
      page.getByText('Chưa có chu kỳ xét thưởng nào cho tài khoản của bạn.'),
    ).toBeVisible();

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    assert.ok(overflow.scrollWidth <= overflow.innerWidth);
    assert.equal(pageErrorCount, 0);
    assert.equal(consoleErrorCount, 0);
  } finally {
    page.off('pageerror', onPageError);
    page.off('console', onConsole);
    await page.unroute('**/*', routeHandler).catch(() => {});
    await page.close().catch(() => {});
  }
});