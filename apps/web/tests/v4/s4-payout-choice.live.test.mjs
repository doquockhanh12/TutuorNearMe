import test from 'node:test';
import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { approve, create, createClockFreezer, db, deposit, expectBound, launchedOfferings, learner, live, pathFor, post, prepare, total, tutor } from './s4-e07-fixture.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let setup;
async function ready() {
  if (setup) return setup;
  setup = (async () => {
    await prepare();
    const clock = createClockFreezer();
    let resetDefault = false;
    try {
      await deposit(total);
      const requestId = await create(launchedOfferings[0], 'Fixture thu nhập đã quyết toán cho lựa chọn phần dư.');
      await approve(requestId);
      await post(learner, pathFor(requestId, 'fund'), { operationId: randomUUID() }, 200);
      await expectBound(requestId);
      const { rows: windows } = await db.query(`SELECT lesson_id,opens_at,deadline_at,revision
        FROM tnm_private.lesson_completion_windows WHERE request_id=$1 ORDER BY original_ordinal`, [requestId]);
      assert.equal(windows.length, 4);
      for (const window of windows) {
        await clock.freeze('tnm_private.confirm_lesson_teaching(uuid,uuid,uuid,jsonb)', new Date(window.opens_at.getTime()+1));
        await post(learner, `/api/lessons/${window.lesson_id}/completion-review`, {
          operationId:randomUUID(), expectedRevision:window.revision, decision:'approve',
          assessment:'Buổi học hoàn thành đúng lịch và đầy đủ nội dung theo thỏa thuận.',
          tutorOnTime:true, tutorTaughtFullDuration:true,
        },200);
      }
      const closeout = new Date(windows.at(-1).deadline_at.getTime()+48*3600000);
      await clock.freeze('tnm_private.class_financial_closeout_try(uuid)',closeout);
      const marked = (await db.query('SELECT tnm_private.class_financial_closeout_try($1) AS marked',[requestId])).rows[0].marked; assert.equal(marked,true);
      const settlementTime = new Date(closeout.getTime()+24*3600000+1);
      await clock.freeze('tnm_private.class_settlement_post_clean(uuid)',settlementTime);
      await db.query(`ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT TIMESTAMPTZ '${settlementTime.toISOString()}'`);
      resetDefault = true;
      assert.ok((await db.query('SELECT tnm_private.class_settlement_post_clean($1) AS id',[requestId])).rows[0].id);
    } finally {
      if (resetDefault) await db.query('ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT clock_timestamp()');
      await clock.restore();
    }
  })();
  return setup;
}

async function readCounts(ownerId) {
  const {rows:[row]} = await db.query(`SELECT
    (SELECT count(*)::int FROM tnm_private.wallet_sandbox_operations WHERE owner_user_id=$1) AS ops,
    (SELECT count(*)::int FROM public.ledger_transactions) AS transactions,
    (SELECT count(*)::int FROM public.ledger_entries) AS entries`, [ownerId]);
  return row;
}

async function postPayout(page, button) {
  await expect(button).toBeEnabled({ timeout: 5000 });
  const resP = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/payout-requests', { timeout: 5000 });
  const [res, clk] = await Promise.allSettled([resP, button.click({ timeout: 5000 })]);
  if (clk.status === 'rejected') throw clk.reason;
  if (res.status === 'rejected') throw res.reason;
  return res.value;
}

function assertPayload(req, donateRemainder) {
  const body = JSON.parse(req.postData() ?? '{}');
  assert.equal(body.amountMinor, '0.50');
  assert.equal(body.currency, 'VND');
  assert.ok(typeof body.operationId === 'string' && UUID_RE.test(body.operationId));
  if (donateRemainder === undefined) assert.equal('donateRemainder' in body, false);
  else assert.equal(body.donateRemainder, donateRemainder);
}

async function withWallet(fn) {
  await ready();
  assert.equal(process.env.TNM_S4_SIMULATED, '1');
  assert.equal(new URL(live.origin).hostname, '127.0.0.1');
  const ownerId = tutor.id, before = await readCounts(ownerId), page = tutor.page;
  const posts = [], processPosts = [];
  const onReq = (req) => {
    if (req.method() !== 'POST') return;
    const p = new URL(req.url()).pathname;
    if (p === '/api/payout-requests') posts.push(req);
    if (/\/process\b/i.test(p)) processPosts.push(req);
  };
  page.on('request', onReq);
  try {
    await page.goto('/tutor/wallet', { timeout: 10000 });
    await page.locator('.tutor-wallet-balance--available').getByRole('button', { name: 'Rút về ngân hàng' }).click({ timeout: 5000 });
    const form = page.getByRole('form', { name: 'Yêu cầu rút sandbox' });
    await expect(form).toBeVisible({ timeout: 5000 });
    await fn({ page, form, posts, amount: form.getByLabel(/Số tiền VND/), submit: form.getByRole('button', { name: 'Gửi yêu cầu sandbox' }) });
    assert.equal(processPosts.length, 0);
    assert.deepEqual(await readCounts(ownerId), before);
  } finally {
    page.off('request', onReq);
  }
}

test('FIN-17: invalid amounts blocked, 0.50 prompts 409, edit invalidates prompt', () => withWallet(async (ctx) => {
  for (const bad of ['0.005', '0.00']) {
    await ctx.amount.fill(bad);
    if (await ctx.submit.isEnabled({ timeout: 5000 })) await ctx.submit.click({ timeout: 5000 });
    await ctx.page.waitForTimeout(150);
  }
  assert.equal(ctx.posts.length, 0);
  await ctx.amount.fill('0.50');
  const res = await postPayout(ctx.page, ctx.submit);
  assertPayload(res.request(), undefined);
  assert.equal(res.status(), 409);
  assert.equal((await res.json()).code, 'PAYOUT_REMAINDER_CONSENT_REQUIRED');
  await expect(ctx.form).toContainText('0,50', { timeout: 5000 });
  const decline = ctx.form.getByRole('button', { name: 'Giữ lại trong ví' });
  const accept = ctx.form.getByRole('button', { name: 'Quyên góp phần lẻ' });
  await expect(decline).toBeVisible({ timeout: 5000 });
  await expect(accept).toBeVisible({ timeout: 5000 });
  await ctx.amount.fill('0.60');
  await expect(decline).toBeHidden({ timeout: 5000 });
  await expect(accept).toBeHidden({ timeout: 5000 });
}));

test('FIN-17: decline remainder sends false -> 200 no_payout, no ledger writes', () => withWallet(async (ctx) => {
  await ctx.amount.fill('0.50');
  assert.equal((await postPayout(ctx.page, ctx.submit)).status(), 409);
  const res = await postPayout(ctx.page, ctx.form.getByRole('button', { name: 'Giữ lại trong ví' }));
  assertPayload(res.request(), false);
  assert.equal(res.status(), 200);
  const json = await res.json();
  assert.equal(json.status, 'no_payout');
  assert.equal(json.donatedVnd, '0');
  await expect(ctx.page.getByText(/giữ tiền lẻ trong ví/i)).toBeVisible({ timeout: 5000 });
}));

test('FIN-17: accept remainder sends true -> 503 FRACTIONAL_PAYOUT_UNAVAILABLE, no ledger writes', () => withWallet(async (ctx) => {
  await ctx.amount.fill('0.50');
  assert.equal((await postPayout(ctx.page, ctx.submit)).status(), 409);
  const res = await postPayout(ctx.page, ctx.form.getByRole('button', { name: 'Quyên góp phần lẻ' }));
  assertPayload(res.request(), true);
  assert.equal(res.status(), 503);
  const json = await res.json();
  assert.equal(json.code, 'FRACTIONAL_PAYOUT_UNAVAILABLE');
  assert.ok(typeof json.requestId === 'string' && json.requestId.length > 0);
  await expect(ctx.page.getByText(/chưa ghi nhận/i)).toBeVisible({ timeout: 5000 });
  await expect(ctx.page.getByText(json.requestId)).toBeVisible({ timeout: 5000 });
  await expect(ctx.form.getByText(/thành công/i)).toHaveCount(0);
}));
