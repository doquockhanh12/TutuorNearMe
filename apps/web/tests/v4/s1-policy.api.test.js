import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const accountId = '10000000-0000-4000-8000-000000000001';
const now = '2026-12-07T00:00:00.000Z';
const documents = ['terms_and_policy', 'role_commitment'].map((kind, position) => ({
  kind, version: 's1-effective-policy', contentHash: (position ? 'b' : 'a').repeat(64), acceptedAt: null,
  content: Array.from({ length: 60 }, (_, index) => `Văn bản ${position + 1}, điều ${index + 1}.`).join('\n'),
}));

test('T-API-216-WEB-SYNC TF-POLICY-01 TF-POLICY-04 reads, declines and independently accepts two effective documents before activation', async () => {
  const browser = await browserFixture();
  try {
    const { page, context } = await scenario(browser, { role: 'learner' });
    const receipts = [];
    let activated = false;
    await page.clock.setFixedTime(new Date(now));
    await context.route('**/api/auth/me', route => route.fulfill({ json: {
      user: { id: accountId, role: 'learner', status: 'onboarding' }, accessScope: 'onboarding',
      context: { accountId, context: '20000000-0000-4000-8000-000000000001' },
    } }));
    await context.route('**/api/learners/me/profile', route => route.fulfill({ json: { studentProfile: {
      fullName: 'Học viên kiểm thử', ageCategory: 'adult', schoolAttendance: 'not_enrolled', authorizedToEnroll: true, voluntaryParticipation: true,
    } } }));
    await context.route('**/api/catalog/education-levels', route => route.fulfill({ json: [] }));
    await context.route('**/api/auth/role-policies', route => route.fulfill({ json: { role: 'learner', documents } }));
    await context.route('**/api/auth/role-policies/acceptances', route => {
      receipts.push(route.request().postDataJSON());
      return route.fulfill({ json: { acceptedAt: now } });
    });
    await context.route('**/api/auth/onboarding/activate', route => {
      activated = true;
      return route.fulfill({ json: { status: 'active', reloginRequired: true } });
    });
    await page.goto('/auth/create-role?target=learner&resume=1');
    await page.getByRole('button', { name: 'Lưu hồ sơ và tiếp tục' }).click();
    const begin = page.getByRole('button', { name: 'Đọc và chấp thuận văn bản' });
    const activate = page.getByRole('button', { name: 'Kích hoạt vai trò' });
    await expect(begin).toBeVisible();
    await expect(activate).toBeDisabled();
    await expect(page.getByText('Văn bản 1, điều 60.', { exact: true })).toHaveCount(0);
    await begin.click();
    const modal = page.getByRole('dialog');
    await expect(modal).toBeVisible();
    await modal.getByRole('button', { name: 'Từ chối' }).click();
    await expect(modal).toHaveCount(0);
    assert.deepEqual(receipts, []);
    await begin.click();
    for (const [position, title] of ['Điều khoản sử dụng và Chính sách', 'Bản cam kết'].entries()) {
      await expect(modal.getByRole('heading', { name: title, exact: true })).toBeVisible();
      const scroll = modal.getByTestId('consent-scroll-container');
      await expect(scroll).toContainText(`Văn bản ${position + 1}, điều 60.`);
      const consent = modal.getByRole('checkbox');
      await expect(consent).not.toBeChecked();
      await expect(consent).toBeDisabled();
      await scroll.evaluate(element => { element.scrollTop = element.scrollHeight; });
      await expect(consent).toBeEnabled();
      await consent.check();
      await modal.getByRole('button', { name: position === 0 ? 'Tiếp tục' : 'Lưu chấp thuận', exact: true }).click();
    }
    await expect(modal).toHaveCount(0);
    await expect(activate).toBeEnabled();
    assert.equal(activated, false);
    assert.deepEqual(receipts.map(({ kind, version, contentHash, accepted, operationId }) =>
      ({ kind, version, contentHash, accepted, operation: /^[a-f0-9-]{36}$/i.test(operationId) })),
    documents.map(({ kind, version, contentHash }) => ({ kind, version, contentHash, accepted: true, operation: true })));
    await activate.click();
    assert.equal(activated, true);
  } finally { await browser.close(); }
});

test('T-API-070-WEB-LIVE displays the policy source failure and leaves activation disabled', async () => {
  const browser = await browserFixture();
  try {
    const { page, context } = await scenario(browser, { role: 'learner' });
    await context.route('**/api/auth/me', route => route.fulfill({ json: { user: { id: accountId, role: 'learner' },
      accessScope: 'onboarding', context: { accountId, context: '20000000-0000-4000-8000-000000000001' } } }));
    await context.route('**/api/learners/me/profile', route => route.fulfill({ json: { studentProfile: {
      fullName: 'Học viên kiểm thử', ageCategory: 'adult', schoolAttendance: 'not_enrolled', authorizedToEnroll: true, voluntaryParticipation: true,
    } } }));
    await context.route('**/api/catalog/education-levels', route => route.fulfill({ json: [] }));
    const requestId = 'c5396e7c-83d1-406f-83ed-821327349d6f';
    await context.route('**/api/auth/role-policies', route => route.fulfill({ status: 500,
      headers: { 'X-Request-Id': requestId }, json: { code: 'INTERNAL_ERROR', requestId } }));
    const policyWrites = [];
    context.on('request', request => {
      if (request.method() === 'POST' && ['/api/auth/role-policies/acceptances', '/api/auth/onboarding/activate'].includes(new URL(request.url()).pathname)) policyWrites.push(request.method());
    });
    try {
      await page.goto('/auth/create-role?target=learner&resume=1');
      await page.getByRole('button', { name: 'Lưu hồ sơ và tiếp tục' }).click();
      await expect(page.getByRole('alert')).toContainText(requestId);
      await expect(page.getByRole('button', { name: 'Kích hoạt vai trò' })).toBeDisabled();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      assert.deepEqual(policyWrites, []);
    } finally { await context.close(); }
  } finally { await browser.close(); }
});
