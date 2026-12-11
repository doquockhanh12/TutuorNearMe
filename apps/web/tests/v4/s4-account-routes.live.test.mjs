import test from 'node:test';
import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { tutor, learner, live } from './s2-learner-direct-fixture.mjs';

const RESTRICTED_API_PATHS = new Set([
  '/api/wallet/me',
  '/api/wallet/me/transactions',
  '/api/tutor/rewards',
]);
const DESKTOP_VIEWPORT = { width: 1440, height: 900 };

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

function createExternalAbortHandler(origin) {
  const expectedOrigin = new URL(origin).origin;
  return (route) => {
    let parsed;
    try {
      parsed = new URL(route.request().url());
    } catch {
      return route.abort();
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

test('WEB-036 WEB-067 WEB-064 desktop unauthorized routes redirect cleanly without wrong-role API calls', async () => {
  assertSyntheticEnvAndLoopback(live.origin);

  const browser = learner.page.context().browser();
  assert.ok(browser);

  const anonContext = await browser.newContext({
    baseURL: live.origin,
    viewport: DESKTOP_VIEWPORT,
  });

  const anonymousHits = [];
  const learnerHits = [];
  const tutorHits = [];
  const onAnonRequest = (req) => {
    const path = getPathname(req.url());
    if (RESTRICTED_API_PATHS.has(path)) {
      anonymousHits.push(path);
    }
  };
  const onLearnerRequest = (req) => {
    const path = getPathname(req.url());
    if (RESTRICTED_API_PATHS.has(path)) {
      learnerHits.push(path);
    }
  };
  const onTutorRequest = (req) => {
    const path = getPathname(req.url());
    if (RESTRICTED_API_PATHS.has(path)) {
      let frameUrl = '';
      try {
        frameUrl = req.frame()?.url() ?? '';
      } catch {
        frameUrl = '';
      }
      tutorHits.push({
        path,
        framePath: getPathname(frameUrl),
        refererPath: getPathname(req.headers().referer ?? ''),
      });
    }
  };

  const anonExternalHandler = createExternalAbortHandler(live.origin);
  await anonContext.route('**/*', anonExternalHandler);
  const anonPage = await anonContext.newPage();

  anonPage.on('request', onAnonRequest);
  learner.page.on('request', onLearnerRequest);
  tutor.page.on('request', onTutorRequest);

  try {
    for (const routePath of ['/learner/wallet', '/tutor/wallet', '/tutor/rewards']) {
      await anonPage.goto(routePath, { waitUntil: 'domcontentloaded' });
      await expect(anonPage).toHaveURL(
        (url) => url.pathname === '/login' && url.searchParams.get('redirect') === routePath,
      );
      await expect(
        anonPage.getByRole('heading', { name: 'Ví & Thu nhập', exact: true }),
      ).toHaveCount(0);
      await expect(
        anonPage.getByRole('heading', { name: 'Ví của tôi', exact: true }),
      ).toHaveCount(0);
      await expect(
        anonPage.getByRole('heading', { name: /Kỳ xét thưởng 48 tuần đạt chuẩn/i }),
      ).toHaveCount(0);
    }

    await learner.page.setViewportSize(DESKTOP_VIEWPORT);
    for (const tutorRoute of ['/tutor/wallet', '/tutor/rewards']) {
      await learner.page.goto(`${live.origin}${tutorRoute}`, { waitUntil: 'domcontentloaded' });
      await expect(learner.page).toHaveURL(
        (url) => url.origin === live.origin && url.pathname === '/learner/search',
      );
      await expect(
        learner.page.getByRole('heading', { name: 'Ví & Thu nhập', exact: true }),
      ).toHaveCount(0);
      await expect(
        learner.page.getByRole('heading', { name: /Kỳ xét thưởng 48 tuần đạt chuẩn/i }),
      ).toHaveCount(0);
    }

    await tutor.page.setViewportSize(DESKTOP_VIEWPORT);
    await tutor.page.goto(`${live.origin}/learner/wallet`, { waitUntil: 'domcontentloaded' });
    await expect(tutor.page).toHaveURL(
      (url) => url.origin === live.origin && url.pathname === '/tutor/dashboard',
    );
    await expect(
      tutor.page.getByRole('heading', { name: 'Ví của tôi', exact: true }),
    ).toHaveCount(0);
    await expect(
      tutor.page.getByRole('heading', { name: /Kỳ xét thưởng 48 tuần đạt chuẩn/i }),
    ).toHaveCount(0);

    const wrongRoleHits = tutorHits.filter(
      (hit) => hit.framePath === '/learner/wallet' || hit.refererPath === '/learner/wallet',
    );
    const wrongRoleHitPaths = wrongRoleHits.map((h) => h.path);
    console.info(
      'S4_ROUTE_GUARD',
      JSON.stringify({
        anonymousHits,
        learnerHits,
        wrongRoleHits: wrongRoleHitPaths,
      }),
    );
    assert.deepEqual(anonymousHits, []);
    assert.deepEqual(learnerHits, []);
    assert.deepEqual(wrongRoleHitPaths, []);
  } finally {
    anonPage.off('request', onAnonRequest);
    learner.page.off('request', onLearnerRequest);
    tutor.page.off('request', onTutorRequest);
    await anonContext.unroute('**/*', anonExternalHandler).catch(() => {});
    await anonContext.close().catch(() => {});
  }
});
