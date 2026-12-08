import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const route = '/api/users/me/saved-offerings';
const tutorId = 'f2100000-0000-4000-8000-000000000001';
const offeringId = 'f2100000-0000-4000-8000-000000000002';
const item = {
  offeringId, tutorId, title: 'Offering đã lưu từ máy chủ', displayName: 'Gia sư S2 fixture',
  discipline: { name: 'Toán thử nghiệm' }, feePerSessionMinor: '9007199254740993', currency: 'VND',
};
let browser;
before(async () => { browser = await browserFixture(); });
after(async () => { await browser?.close(); });

test('TF-FIND-04 desktop dashboard displays and removes the saved Offering under the active account', async () => {
  const { context, page, pageErrors } = await scenario(browser, { role: 'learner' });
  const calls = [];
  let saved = true;
  let unavailable = false;
  try {
    await context.route(/\/api\/users\/me\/saved-offerings(?:[/?]|$)/, request => {
      const req = request.request();
      const url = new URL(req.url());
      const type = req.method();
      calls.push([type, url.pathname, req.headers()['x-account-id'], req.headers()['x-account-context']]);
      if (type === 'GET' && unavailable) return request.fulfill({ status: 503, json: { requestId: 's2-saved-unavailable' } });
      if (type === 'GET') return request.fulfill({ json: { data: saved ? [item] : [], meta: { page: 1, limit: 20, hasMore: false } } });
      assert.equal(type, 'DELETE');
      assert.equal(url.pathname, route + '/' + offeringId);
      saved = false;
      return request.fulfill({ status: 204 });
    });
    await page.goto('/learner/dashboard');
    const list = page.locator('#saved-tutors');
    await expect(list.getByRole('link', { name: item.title })).toHaveAttribute('href', `/tutors/${tutorId}?offering=${offeringId}`);
    await expect(list).toContainText('9.007.199.254.740.993');
    await expect(list.getByRole('heading', { level: 2 })).toContainText('1');
    await list.getByRole('button', { name: `Bỏ lưu ${item.title}` }).click();
    await expect(list.getByRole('link', { name: item.title })).toHaveCount(0);
    await expect(list.getByRole('heading', { level: 2 })).toContainText('0');
    await page.reload();
    await expect(list.getByRole('link', { name: item.title })).toHaveCount(0);
    unavailable = true;
    await page.reload();
    await expect(list.getByRole('status')).toContainText('s2-saved-unavailable');
    await expect(list).not.toContainText('Nhấn nút lưu');
    assert.ok(calls.length >= 4 && calls.every(call => call[2] && call[3]));
    assert.deepEqual(pageErrors, []);
  } finally { await context.close(); }
});
