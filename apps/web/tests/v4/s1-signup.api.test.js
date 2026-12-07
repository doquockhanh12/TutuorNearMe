import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const flowId = 'c39d5883-2578-49c2-80aa-cb098a918706';
const accountId = '10000000-0000-4000-8000-000000000001';
const contextId = '20000000-0000-4000-8000-000000000001';
const flowPath = `/api/auth/flows/${flowId}`;
const activation = '/api/auth/onboarding/activate';
const identityStatusPath = '/api/identity/verification/status';
const now = '2026-12-06T17:01:00.000Z';
const onboarding = {
  state: 'authenticated', accessScope: 'onboarding',
  user: { id: accountId, role: 'learner' }, context: { accountId, context: contextId },
};
const currentDocs = ['terms_and_policy', 'role_commitment'].map((kind, index) => ({
  kind, version: 's1-fixture-current', content: `Văn bản kiểm thử ${index + 1}`,
  contentHash: (index ? 'b' : 'a').repeat(64), acceptedAt: now, effectiveAt: now,
  officialSourceRefs: ['s1_test_fixture'],
}));
let browser;
before(async () => { browser = await browserFixture(); });
after(async () => browser?.close());

async function onboardingPage({ flow, status }) {
  const env = await scenario(browser, { role: 'learner' });
  const calls = [];
  let revoked = false;
  await env.page.clock.setFixedTime(new Date(now));
  await env.context.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    calls.push({ path, method: request.method() });
    if (path === '/api/auth/me') {
      return revoked
        ? route.fulfill({ status: 401, json: { code: 'AUTH_SESSION_INVALID' } })
        : route.fulfill({ json: onboarding });
    }
    if (path === '/api/users/me/profile') return route.fulfill({ status: 403, json: { code: 'AUTH_ONBOARDING_SCOPE' } });
    if (path === flowPath) return route.fulfill({ json: flow });
    if (path === identityStatusPath) return route.fulfill({ json: { status, verifiedAt: status === 'verified' ? now : null } });
    if (path === '/api/auth/role-policies') return route.fulfill({ json: {
      role: 'learner', documents: currentDocs, hasAllRequiredDocuments: true,
    } });
    if (path === '/api/learners/me/profile' && request.method() === 'GET') return route.fulfill({ json: {
      id: accountId, role: 'learner', account_type: 'learner', studentProfile: {
        fullName: 'Người học kiểm thử', ageCategory: 'adult', schoolAttendance: 'not_enrolled',
        authorizedToEnroll: true, voluntaryParticipation: true,
      },
    } });
    if (path === activation) {
      const call = calls.at(-1);
      call.body = request.postDataJSON();
      call.accountId = request.headers()['x-account-id'];
      call.contextId = request.headers()['x-account-context'];
      revoked = true;
      return route.fulfill({ json: { status: 'active', reloginRequired: true } });
    }
    if (path.startsWith('/api/identity/verification/') || path.startsWith('/api/internal/ekyc/')) {
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
    }
    return route.fallback();
  });
  await env.page.goto(`/auth/onboarding?flow=${flowId}`);
  return { ...env, calls };
}

// Browser contract on the compiled API-mode Website and local HTTP fixtures.
// The Live FE+BE test is separate because the fixture does not verify Auth provider or DB behavior.
test('T-API-204-WEB-SYNC browser fixture submits activation after provisioning and requires new login', async () => {
  const { page, context, calls } = await onboardingPage({ flow: onboarding, status: 'verified' });
  try {
    await expect.poll(() => calls.some(call => call.path === flowPath)).toBe(true);
    const activate = page.getByRole('button', { name: /kích hoạt/i });
    await expect.poll(async () => (await activate.count()) === 1 && await activate.isEnabled(), {
      message: 'A provisioned onboarding session still needs an activation action', timeout: 5_000,
    }).toBe(true);
    await activate.click();
    await expect(page).toHaveURL(url => url.pathname === '/login');
    assert.deepEqual(calls.filter(call => call.path === activation), [
      { path: activation, method: 'POST', body: {}, accountId, contextId },
    ]);
    assert.equal(calls.some(call => call.path === '/api/auth/signup/complete'), false);
  } finally {
    await context.close();
  }
});

test('S1 SIGNUP browser fixture reads eKYC status and presents no Web start action', async () => {
  const { page, context, calls } = await onboardingPage({
    flow: { flowId, state: 'verification_required', kind: 'signup', role: 'learner', nextStep: 'ready_to_complete' },
    status: 'unverified',
  });
  try {
    await expect.poll(() => calls.some(call => call.path === identityStatusPath && call.method === 'GET')).toBe(true);
    await expect(page.getByText(/chưa (?:hoàn tất xác minh danh tính|xác minh|bắt đầu)/i).first()).toBeVisible();
    await expect.poll(() => page.getByRole('button', { name: /bắt đầu xác minh danh tính/i }).count(), {
      message: 'The status screen may read eKYC status and has no Web start action', timeout: 5_000,
    }).toBe(0);
    assert.deepEqual(calls.filter(call => /^\/api\/(?:identity\/verification(?!\/status$)|internal\/ekyc|v2\/transaction)/.test(call.path)), []);
  } finally {
    await context.close();
  }
});
