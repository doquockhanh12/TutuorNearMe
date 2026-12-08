import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const manifest = JSON.parse(readFileSync(new URL('../../../../docs/planning/v4/integration-manifest.json', import.meta.url)));
const native = manifest.apis.filter(api => api.slice === 'S1' && api.scopeClass === 'OUT_OF_WEB_NATIVE_KYC');
const zeroCalls = native.map(api => `T-${api.id}-WEB-0CALL`);
const statusPath = '/api/identity/verification/status';
let browser;

before(async () => { browser = await browserFixture(); });
after(async () => { await browser?.close(); });

test('S1 Website has only the read-only identity API in its source', () => {
  const root = new URL('../../src/', import.meta.url);
  const blocked = /\/api\/(?:identity\/verification\/(?!status\b)|internal\/ekyc\/|v2\/transaction(?:\/|\b))/;
  const violations = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(file => file.isFile() && /\.(js|jsx|ts|tsx)$/.test(file.name))
    .filter(file => blocked.test(readFileSync(`${file.parentPath}/${file.name}`, 'utf8')))
    .map(file => file.name);
  assert.deepEqual(violations, []);
});

test(`T-API-083-WEB-LIVE TF-IDENTITY-01 TF-IDENTITY-03 ${zeroCalls.join(' ')} use account status read-only after reload`, async () => {
  const statuses = { learner: 'pending_review', tutor: 'unverified' };
  for (const [role, routes] of [
    ['learner', ['/learner/profile', '/learner/wallet']],
    ['tutor', ['/tutor/profile']],
  ]) {
    const { context, page, pageErrors } = await scenario(browser, { role });
    const requests = [];
    const attemptedProviders = [];
    context.on('request', req => {
      const url = new URL(req.url());
      if (url.hostname !== '127.0.0.1' && /regula|ekyc|liveness/i.test(url.hostname + url.pathname)) attemptedProviders.push(url.hostname);
    });
    await context.route('**/api/catalog/**', route => route.fulfill({ json: [] }));
    await context.route('**/api/**', async route => {
      const req = route.request();
      const { pathname } = new URL(req.url());
      if (pathname === statusPath) {
        requests.push([req.method(), pathname]);
        return route.fulfill({ json: { status: statuses[role], verificationStatus: statuses[role], session: null, verifiedAt: null } });
      }
      if (/^\/api\/(?:identity\/verification\/|internal\/ekyc\/|v2\/transaction)/.test(pathname)) {
        requests.push([req.method(), pathname]);
        return route.fulfill({ status: 403, json: { code: 'FIXTURE_FORBIDDEN' } });
      }
      return route.fallback();
    });
    try {
      for (const route of routes) {
        const prior = requests.length;
        await page.goto(route);
        await expect.poll(() => requests.length).toBeGreaterThan(prior);
        await expect(page.getByRole('main')).toBeVisible();
        if (role === 'tutor') {
          const section = page.getByRole('region', { name: 'Xác minh danh tính', exact: true });
          await expect(section).toContainText('Chưa xác minh');
          await expect(section.getByRole('button', { name: /bắt đầu|khởi tạo|tiếp tục phiên/i })).toHaveCount(0);
          await section.getByRole('button', { name: 'Làm mới trạng thái' }).click();
        }
        await page.reload();
        await expect.poll(() => requests.length).toBeGreaterThan(prior + 1);
      }
      assert.deepEqual(attemptedProviders, []);
      assert.deepEqual(requests.filter(([method, path]) => path !== statusPath || method !== 'GET'), []);
      assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
  }
});

test('TF-IDENTITY-04 shows the same read-only review outcome after reloading the role profile, wallet and security pages', async () => {
  const views = [];
  const network = [];
  const samples = [
    { status: 'unverified', verificationStatus: 'pending_review', label: /chờ.*xét duyệt/i },
    { status: 'verified', verificationStatus: 'verified', label: /đã xác minh/i },
    { status: 'rejected', verificationStatus: 'rejected', label: /bị từ chối/i },
    { unavailable: true, label: /không tải được trạng thái/i },
  ];
  let review = samples[0];
  try {
    for (const [role, path] of [['learner', '/account/security'], ['learner', '/learner/wallet'], ['tutor', '/tutor/profile']]) {
      const view = await scenario(browser, { role });
      views.push({ ...view, path });
      await view.context.route('**/api/catalog/**', route => route.fulfill({ json: [] }));
      await view.context.route('**/api/**', route => {
        const request = route.request();
        const pathname = new URL(request.url()).pathname;
        if (!/^\/api\/(?:identity\/verification\/|internal\/ekyc\/|v2\/transaction)/.test(pathname)) return route.fallback();
        network.push({ method: request.method(), path: pathname });
        if (pathname !== statusPath || request.method() !== 'GET') return route.fulfill({ status: 403 });
        return route.fulfill(review.unavailable
          ? { status: 500, json: { code: 'INTERNAL_ERROR', message: 'Synthetic private review failure' } }
          : { json: { status: review.status, verificationStatus: review.verificationStatus, session: null,
            verifiedAt: review.status === 'verified' ? '2026-12-08T01:00:00.000Z' : null } });
      });
      await view.page.goto(path);
    }
    for (const sample of samples) {
      review = sample;
      for (const { page } of views) {
        await page.reload();
        await expect(page.getByTestId('account-identity-status')).toContainText(sample.label);
        await expect(page.getByText('Synthetic private review failure')).toHaveCount(0);
      }
    }
    assert.ok(network.length >= views.length * samples.length);
    assert.deepEqual(network.filter(({ method, path }) => method !== 'GET' || path !== statusPath), []);
  } finally { await Promise.all(views.map(view => view.context.close())); }
});

test('TE-E01-04 preserves the API signup form and reports a 503 from the application', async () => {
  const { page, context, pageErrors } = await scenario(browser, { role: 'guest' });
  const writes = [];
  await page.route('**/api/auth/signup', async route => {
    writes.push(route.request().method());
    await route.fulfill({
      status: 503,
      json: { statusCode: 503, code: 'AUTH_IDENTITY_SERVICE_UNAVAILABLE', requestId: 's1-identity-fixture-unavailable' },
    });
  });
  try {
    await page.goto('/register?role=tutor');
    await page.getByTestId('register-entry-new').click();
    await page.getByTestId('register-entry-continue').click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.getByLabel('Email chính', { exact: true }).fill('fixture@example.test');
    await page.getByLabel('Mật khẩu TutorNearMe', { exact: true }).fill('Synthetic-signup-password!');
    await page.getByLabel('Xác nhận mật khẩu', { exact: true }).fill('Synthetic-signup-password!');
    await page.getByRole('button', { name: 'Tiếp tục xác minh', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText(/không thể|tạm thời|thử lại/i);
    await expect(page).toHaveURL(url => url.pathname === '/register');
    assert.deepEqual(writes, ['POST']);
    assert.deepEqual(pageErrors, []);
  } finally { await context.close(); }
});

test('T-API-083-WEB-LIVE renders an identity source error without removing the selected role', async () => {
  const requestId = 's1-identity-status-500';
  for (const [role, path] of [['learner', '/learner/profile'], ['learner', '/learner/wallet'], ['tutor', '/tutor/profile']]) {
    const { page, context } = await scenario(browser, { role });
    await context.route('**/api/catalog/**', route => route.fulfill({ json: [] }));
    await context.route(`**${statusPath}`, route => route.fulfill({
      status: 500, headers: { 'X-Request-Id': requestId }, json: { code: 'INTERNAL_ERROR', requestId },
    }));
    try {
      await page.goto(path);
      await expect(page.getByText(/Không tải được trạng thái xác minh danh tính/).first()).toContainText(requestId);
      await expect(page.getByRole('main')).toBeVisible();
      await expect(page).toHaveURL(url => url.pathname === path);
      await expect(page.getByText('Đã xác minh eKYC', { exact: true })).toHaveCount(0);
    } finally { await context.close(); }
  }
});
