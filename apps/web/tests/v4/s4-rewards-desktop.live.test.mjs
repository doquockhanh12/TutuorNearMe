import test from 'node:test';
import { expect } from '@playwright/test';
import { prepare, openAdmin, tutor, live } from './s4-e07-fixture.mjs';

const EXTERNAL_RE = /^https?:\/\/(?!(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:\/|$))/i;
const urlFor = p => new URL(p, live.origin).toString();
let admin;
const assertLoopback = (u) => expect(['127.0.0.1', 'localhost', '::1', '[::1]']).toContain(new URL(u).hostname);
const decodeEscapes = (s) => s.replace(/\\u\{([0-9a-fA-F]+)\}|\\u([0-9a-fA-F]{4})/g, (_, a, b) => String.fromCodePoint(parseInt(a || b, 16)));
const isJsRes = (r, u) => r.status() >= 200 && r.status() < 300 && (r.request().resourceType() === 'script' || /\.m?js(?:$|\?)/i.test(u.pathname) || /javascript/i.test(r.headers()['content-type'] || ''));
const ERR_LOCATOR = '[role="alert"], [aria-live="assertive"], [data-testid*="error" i]';

async function ensureAdmin() {
  if (!admin) {
    await prepare();
    expect(process.env.TNM_S4_SIMULATED).toBe('1');
    admin = await openAdmin();
  }
  return admin;
}

test.after(async () => { await admin?.context.close(); });

test('A) admin/finance 1440 overview performance & lazy tutor-rewards JS', async () => {
  const { page } = await ensureAdmin();
  const pageErrors = [];
  const reads = { initial: [], tab: [] };
  let phase = 'initial';
  let initialRewardGets = 0;
  let startupLoadMs = null;
  let clickToHeadingMs = null;

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route(EXTERNAL_RE, (route) => route.abort('blockedbyclient'));
  await page.addInitScript(() => {
    window.__s4Perf = { lcpMs: null, cls: 0 };
    try {
      new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__s4Perf.lcpMs = Math.round(e.startTime); }).observe({ type: 'largest-contentful-paint', buffered: true });
      new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__s4Perf.cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
    } catch {}
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('request', (req) => {
    if (phase === 'initial' && req.method() === 'GET' && new URL(req.url()).pathname === '/api/admin/tutor-rewards') initialRewardGets += 1;
  });
  page.on('response', (res) => {
    const u = new URL(res.url());
    if (!isJsRes(res, u)) return;
    reads[phase].push(res.body().then((buf) => {
      const txt = buf.toString('utf8');
      const dec = decodeEscapes(txt);
      const asset = u.pathname.split('/').pop() || u.pathname;
      return { origin: u.origin, asset, bytes: buf.byteLength, hasRewardMarker: dec.includes('Hàng chờ xét thưởng gia sư'), isAdminWorkspace: /^AdminApiWorkspace-.*\.m?js$/i.test(asset) };
    }).catch(() => null));
  });

  try {
    const t0 = performance.now();
    const financeResP = page.waitForResponse((r) => r.request().method() === 'GET' && new URL(r.url()).pathname === '/api/admin/finance');
    await page.goto(urlFor('/admin/finance'), { waitUntil: 'load' });
    assertLoopback(page.url());
    expect((await financeResP).status()).toBe(200);
    const tab = page.getByRole('tab', { name: 'Xét thưởng & Quỹ', exact: true });
    await expect(tab).toBeVisible();
    startupLoadMs = Math.round(performance.now() - t0);

    const origin = new URL(page.url()).origin;
    const initialScripts = (await Promise.all(reads.initial)).filter((x) => x && x.origin === origin);
    expect(initialRewardGets).toBe(0);

    phase = 'tab';
    const tClick = performance.now();
    const rewardsResP = page.waitForResponse((r) => r.request().method() === 'GET' && new URL(r.url()).pathname === '/api/admin/tutor-rewards');
    await tab.click();
    expect((await rewardsResP).status()).toBe(200);
    await expect(page.getByRole('heading', { name: 'Hàng chờ xét thưởng gia sư' })).toBeVisible();
    clickToHeadingMs = Math.round(performance.now() - tClick);
    const tabScripts = (await Promise.all(reads.tab)).filter((x) => x && x.origin === origin);
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    expect(initialScripts.some((s) => s.hasRewardMarker), 'Reward panel JS should not ship on initial overview').toBe(false);
    expect(tabScripts.some((s) => s.hasRewardMarker)).toBe(true);
    expect(pageErrors).toEqual([]);
    const dom = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    expect(dom.sw).toBeLessThanOrEqual(dom.iw);
  } finally {
    const origin = page.url().startsWith('http') ? new URL(page.url()).origin : null;
    const initS = (await Promise.all(reads.initial)).filter((x) => x && (!origin || x.origin === origin));
    const tabS = (await Promise.all(reads.tab)).filter((x) => x && (!origin || x.origin === origin));
    const sum = arr => [...new Map(arr.map(item => [`${item.origin}/${item.asset}`, item])).values()].reduce((total, item) => total + item.bytes, 0);
    const perf = await page.evaluate(() => window.__s4Perf || null).catch(() => null);
    console.log(JSON.stringify({ startupScriptBytes: sum(initS), adminApiWorkspaceBytes: sum(initS.filter((s) => s.isAdminWorkspace)), lazyPanelJsBytes: sum(tabS.filter((s) => s.hasRewardMarker)), startupLoadMs, clickToHeadingMs, lcpMs: perf?.lcpMs ?? null, cls: perf?.cls != null ? Number(perf.cls.toFixed(4)) : null }));
    await page.unroute(EXTERNAL_RE).catch(() => {});
  }
});

test('B) API-050 and API-117 GET 500 errors render requestId without demo data', async () => {
  const { page } = admin;
  const adminReqId = 'req-s4-api050-500-err';
  const tutorReqId = 'req-s4-api117-500-err';
  const adminMatch = (u) => u.pathname === '/api/admin/tutor-rewards';
  const tutorMatch = (u) => u.pathname === '/api/tutor/rewards';
  const mk500 = (route, reqId) => route.request().method() === 'GET' ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'Lỗi máy chủ', requestId: reqId }, message: 'Lỗi máy chủ', requestId: reqId }) }) : route.fallback();

  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.route(EXTERNAL_RE, (route) => route.abort('blockedbyclient'));
    await page.route(adminMatch, (route) => mk500(route, adminReqId));
    await page.goto(urlFor('/admin/finance'), { waitUntil: 'load' });
    assertLoopback(page.url());
    await page.getByRole('tab', { name: 'Xét thưởng & Quỹ', exact: true }).click();
    await expect(page.locator(ERR_LOCATOR).filter({ hasText: adminReqId }).first()).toBeVisible();
    await expect(page.locator('main table tbody tr')).toHaveCount(0);
    await expect(page.locator('main').getByText(/dữ liệu mẫu|\bdemo\b|giả lập/i)).toHaveCount(0);
  } finally {
    await page.unroute(adminMatch).catch(() => {});
    await page.unroute(EXTERNAL_RE).catch(() => {});
  }

  try {
    await tutor.page.setViewportSize({ width: 1440, height: 900 });
    await tutor.page.route(EXTERNAL_RE, (route) => route.abort('blockedbyclient'));
    await tutor.page.route(tutorMatch, (route) => mk500(route, tutorReqId));
    await tutor.page.goto(urlFor('/tutor/rewards'), { waitUntil: 'load' });
    assertLoopback(tutor.page.url());
    await expect(tutor.page.locator(ERR_LOCATOR).filter({ hasText: tutorReqId }).first()).toBeVisible();
    await expect(tutor.page.locator('main table tbody tr')).toHaveCount(0);
    await expect(tutor.page.locator('main').getByText(/dữ liệu mẫu|\bdemo\b|giả lập/i)).toHaveCount(0);
  } finally {
    await tutor.page.unroute(tutorMatch).catch(() => {});
    await tutor.page.unroute(EXTERNAL_RE).catch(() => {});
  }
});
