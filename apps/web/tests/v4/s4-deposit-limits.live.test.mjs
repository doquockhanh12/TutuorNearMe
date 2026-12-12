import test from 'node:test';
import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { db, live, learner, available } from './s2-learner-direct-fixture.mjs';
import { financialMoney, financialHundredths } from '../../src/api/payments.js';
const isLoopback = (u) => /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(\/|$)/i.test(String(u || ''));
if (process.env.TNM_S4_SIMULATED !== '1') throw new Error('TNM_S4_SIMULATED=1 is required');

const methodOf = (r) => (typeof r.request === 'function' ? r.request().method() : r.method());
const isIntentsPost = (r) => new URL(r.url()).pathname === '/api/payments/intents' && methodOf(r) === 'POST';
const isProcessPost = (r) => /\/api\/payments\/[^/]+\/process$/.test(new URL(r.url()).pathname) && methodOf(r) === 'POST';

async function openSandboxForm(page) {
  assert.ok(isLoopback(live.origin));
  await page.goto('/learner/wallet');
  assert.ok(isLoopback(page.url()), 'Loopback page URL required');
  await page.getByTitle('Nạp tiền vào ví').click();
  const form = page.getByRole('form', { name: 'Nạp tiền sandbox' });
  await expect(form).toBeVisible();
  return { form, input: form.getByLabel(/Số tiền VND/), submit: form.locator('button[type="submit"]') };
}

test('FIN-06 FIN-01: sandbox deposit validation, limits 1..5000000, and single pending protection', async () => {
  const page = learner.page;
  const { form, input, submit } = await openSandboxForm(page);
  const startBal = BigInt(await available());
  let createdCount = 0;
  const trackCreated = (res) => { if (isIntentsPost(res) && res.status() < 400) createdCount += 1; };
  page.on('response', trackCreated);
  try {
    for (const bad of ['', 'abc', '0', '12.5', '5000001']) {
      await input.fill(bad);
      if (!(await submit.isEnabled())) continue;
      if (await input.evaluate((el) => !el.checkValidity())) { await submit.click(); continue; }
      const resP = page.waitForResponse(isIntentsPost, { timeout: 1500 }).catch(() => null);
      await submit.click();
      const res = await resP;
      if (res) {
        assert.ok(res.status() >= 400, `Expected rejection for "${bad}"`);
        const alert = page.getByRole('alert').first();
        await expect(alert).toBeVisible();
        assert.match(await alert.innerText(), /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i);
      }
    }
    assert.equal(createdCount, 0);
    assert.equal(BigInt(await available()), startBal);
  } finally { page.off('response', trackCreated); }

  for (const amount of ['1', '5000000']) {
    if (!(await form.isVisible())) { await page.getByTitle('Nạp tiền vào ví').click(); await expect(form).toBeVisible(); }
    const beforeBal = BigInt(await available());
    let intentHits = 0, processHits = 0, intentBody = null, releaseIntent, markArrived;
    let finishRoute;
    const routeFinished = new Promise(resolve => { finishRoute = resolve; });
    const intentGate = new Promise((r) => { releaseIntent = r; }), intentArrived = new Promise((r) => { markArrived = r; });
    const holdRoute = async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      intentHits += 1;
      intentBody = route.request().postDataJSON();
      try {
        if (intentHits === 1) { markArrived(); await intentGate; }
        await route.continue();
      } finally { finishRoute(); }
    };
    const countProc = (req) => { if (isProcessPost(req)) processHits += 1; };
    await page.route('**/api/payments/intents', holdRoute);
    page.on('request', countProc);
    try {
      await input.fill(amount);
      const intentResP = page.waitForResponse(isIntentsPost).catch(() => null), processResP = page.waitForResponse(isProcessPost).catch(() => null);
      await submit.click();
      await intentArrived;
      await expect(submit).toBeDisabled();
      await submit.dispatchEvent('click');
      releaseIntent();
      const intentRes = await intentResP;
      assert.ok(intentRes, 'Expected deposit intent response');
      assert.equal(intentRes.status(), 201);
      assert.equal(typeof intentBody?.amountMinor, 'string');
      assert.equal(intentBody.amountMinor, amount);
      assert.match(intentBody.operationId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
      const ij = await intentRes.json();
      const intentId = ij.id;
      assert.match(intentId, /^[0-9a-f-]{36}$/i);
      const processRes = await processResP;
      assert.ok(processRes, 'Expected simulator process response');
      assert.equal(processRes.status(), 201);
      assert.equal(new URL(processRes.url()).pathname, `/api/payments/${intentId}/process`);
      assert.match(processRes.request().postDataJSON().operationId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
      assert.equal(intentHits, 1);
      assert.equal(processHits, 1);
      await expect.poll(async () => (BigInt(await available()) - beforeBal).toString()).toBe(amount);
    } finally { releaseIntent(); if (intentHits > 0) await routeFinished; page.off('request', countProc); await page.unroute('**/api/payments/intents', holdRoute); }
  }
});

test('FIN-06 FIN-01: 429 RATE_LIMITED keeps input and retries with same operationId', async () => {
  const page = learner.page;
  const { input, submit } = await openSandboxForm(page);
  const beforeBal = BigInt(await available());
  const countOps = async () => Number((await db.query('SELECT count(*) FROM tnm_private.wallet_sandbox_operations WHERE owner_user_id=$1', [learner.id])).rows[0].count);
  const beforeOps = await countOps();
  const getOpId = req => req.postDataJSON()?.operationId;
  let firstOpId = null;
  const limitRoute = async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    firstOpId = getOpId(route.request());
    await route.fulfill({
      status: 429,
      headers: { 'Retry-After': '1', 'Content-Type': 'application/json', 'x-request-id': 's4-limit-429' },
      body: JSON.stringify({ code: 'RATE_LIMITED', requestId: 's4-limit-429', message: 'Quá nhiều yêu cầu nạp tiền, vui lòng thử lại sau.' }),
    });
  };
  await page.route('**/api/payments/intents', limitRoute);
  try {
    await input.fill('12345');
    const res429P = page.waitForResponse(isIntentsPost);
    await submit.click();
    assert.equal((await res429P).status(), 429);
    const alert = page.getByRole('alert').first();
    await expect(alert).toBeVisible();
    await expect(alert).toHaveText(/quá nhiều|giới hạn|thử lại sau/i);
    await expect(alert).toContainText('s4-limit-429');
    await expect(input).toHaveValue('12345');
    assert.equal(BigInt(await available()), beforeBal);
    assert.equal(await countOps(), beforeOps);
  } finally { await page.unroute('**/api/payments/intents', limitRoute); }
  await new Promise((r) => setTimeout(r, 1050));
  const retryReqP = page.waitForRequest(isIntentsPost), retryResP = page.waitForResponse(isIntentsPost), procResP = page.waitForResponse(isProcessPost);
  await submit.click();
  const retryOpId = getOpId(await retryReqP);
  const retryRes = await retryResP;
  assert.equal(retryRes.status(), 201);
  assert.match(firstOpId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.equal(retryOpId, firstOpId);
  const retryJson = await retryRes.json().catch(() => ({}));
  if (retryJson?.operationId) assert.equal(retryJson.operationId, firstOpId);
  const processRes = await procResP;
  assert.equal(processRes.status(), 201);
  assert.equal(new URL(processRes.url()).pathname, `/api/payments/${retryJson.id}/process`);
  assert.match(processRes.request().postDataJSON().operationId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  await expect.poll(async () => (BigInt(await available()) - beforeBal).toString()).toBe('12345');
  assert.equal(await countOps(), beforeOps + 1);
});

test('FIN-01: financialMoney and financialHundredths formatting', () => {
  assert.equal(financialMoney(null), 'Chưa có dữ liệu');
  assert.equal(financialMoney(0), '0 đ');
  assert.equal(financialMoney(-1500), '-1.500 đ');
  assert.equal(financialMoney('9007199254740993'), '9.007.199.254.740.993 đ');
  assert.equal(financialMoney(9007199254740993n), '9.007.199.254.740.993 đ');
  assert.equal(financialHundredths(null), 'Chưa có dữ liệu');
  assert.equal(financialHundredths('12345'), '123,45 đ');
  assert.equal(financialHundredths('0'), '0 đ');
});


