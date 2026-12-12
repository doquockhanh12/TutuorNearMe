import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { db, learner, tutor, live, deposit } from './s2-learner-direct-fixture.mjs';

const paths = ['/api/wallet/me','/api/wallet/me/earnings','/api/wallet/me/escrows','/api/wallet/me/transactions','/api/payout-requests'];
let learnerTx, tutorTx;
const get = (actor, path) => actor.page.request.get(path, { headers: actor.headers });
const mutations = [];

let setup;
async function ready() {
  if (setup) return setup;
  setup = (async () => {
  assert.equal(process.env.TNM_S4_SIMULATED, '1');
  assert.equal(new URL(live.origin).hostname, '127.0.0.1');
  await deposit(12345);
  await db.query(`INSERT INTO public.financial_accounts(owner_user_id,account_type,currency)
    VALUES($1,'user_available','VND') ON CONFLICT DO NOTHING`, [tutor.id]);
  const ref = randomUUID();
  await db.query(`SELECT tnm_private.wallet_sandbox_post('deposit',$2,
    (SELECT id FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type='payment_clearing' AND currency='VND'),
    (SELECT id FROM public.financial_accounts WHERE owner_user_id=$1 AND account_type='user_available' AND currency='VND'),
    23456,$3)`, [tutor.id, ref, `s4-wallet-reads-${ref}`]);
  const { rows } = await db.query(`SELECT a.owner_user_id,t.id FROM public.ledger_transactions t
    JOIN public.ledger_entries e ON e.transaction_id=t.id JOIN public.financial_accounts a ON a.id=e.financial_account_id
    WHERE a.owner_user_id IN ($1,$2) AND a.account_type='user_available' AND t.status='posted'`, [learner.id,tutor.id]);
  learnerTx = rows.find(row => row.owner_user_id === learner.id)?.id;
  tutorTx = rows.find(row => row.owner_user_id === tutor.id)?.id;
  assert.ok(learnerTx && tutorTx && learnerTx !== tutorTx);
  for (const actor of [learner,tutor]) actor.page.on('request', request => {
    if (request.method() === 'POST' && /^\/api\/wallet\/me\/escrows(?:\/|$)/.test(new URL(request.url()).pathname)) mutations.push(request.url());
  });
  })();
  return setup;
}

test('API-103,146-150: guest 401 and role restrictions', async () => {
  await ready();
  for (const path of [...paths, `/api/wallet/me/transactions/${learnerTx}`]) {
    const guest = await fetch(live.origin + path); assert.equal(guest.status, 401, path);
  }
  assert.equal((await get(learner, '/api/wallet/me/earnings')).status(), 403);
  assert.equal((await get(learner, '/api/payout-requests')).status(), 403);
});

test('API-146,149,150: posted balance, ownership, pagination and time boundaries', async () => {
  await ready();
  for (const [actor, own, other, amount] of [[learner, learnerTx, tutorTx, '12345'], [tutor, tutorTx, learnerTx, '23456']]) {
    const wallet = await get(actor, '/api/wallet/me'); assert.equal(wallet.status(), 200);
    assert.ok((await wallet.json()).data.some(a => a.currency === 'VND' && a.balance_minor === amount));
    const list = await get(actor, '/api/wallet/me/transactions?limit=1&page=1'); assert.equal(list.status(), 200);
    const data = await list.json(); assert.equal(data.meta.limit, 1); assert.equal(data.meta.page, 1);
    assert.equal(data.data.length, 1); assert.equal(data.data[0].transaction_id, own);
    const detail = await get(actor, `/api/wallet/me/transactions/${own}`); assert.equal(detail.status(), 200);
    const row = await detail.json(); assert.equal(row.id, own); assert.equal(row.amount_minor, amount);
    assert.equal((await get(actor, `/api/wallet/me/transactions/${other}`)).status(), 404);
    const empty = await get(actor, '/api/wallet/me/transactions?from=2000-01-01T00%3A00%3A00Z&to=2000-12-31T00%3A00%3A00Z');
    assert.equal(empty.status(), 200); assert.equal((await empty.json()).data.length, 0);
    for (const q of ['limit=0','limit=51','page=0','from=2026-02-30T00%3A00%3A00Z','from=2026-01-02T00%3A00%3A00Z&to=2026-01-01T00%3A00%3A00Z'])
      assert.equal((await get(actor, `/api/wallet/me/transactions?${q}`)).status(), 400, q);
  }
});

test('API-103,147,148: list pagination and query validation', async () => {
  await ready();
  for (const [actor,path] of [[tutor,'/api/payout-requests'],[tutor,'/api/wallet/me/earnings'],[learner,'/api/wallet/me/escrows']]) {
    const response = await get(actor, path+'?limit=1&page=1'); assert.equal(response.status(), 200, path);
    const body = await response.json(); assert.equal(body.meta.limit, 1, path); assert.equal(body.meta.page, 1, path);
    for (const query of ['limit=0','limit=51','page=0','from=invalid','from=2026-02-01T00%3A00%3A00Z&to=2026-01-01T00%3A00%3A00Z'])
      assert.equal((await get(actor, path+'?'+query)).status(), 400, path+'?'+query);
  }
});

test('API-297/298: direct legacy mutation guards', async () => {
  await ready();
  const send = async (actor,path,body) => {
    const csrf = await get(actor, '/api/auth/csrf/session'); assert.equal(csrf.status(), 200);
    return actor.page.request.post(path, { headers:{...actor.headers,Origin:live.origin,'X-CSRF-Token':(await csrf.json()).csrfToken}, data:body });
  };
  const hold = await send(learner,'/api/wallet/me/escrows',{operationId:randomUUID(),lessonId:randomUUID()});
  assert.equal(hold.status(),409); assert.equal((await hold.json()).code,'PRE_MATCH_FUNDING_REQUIRED');
  const settle = await send(tutor,`/api/wallet/me/escrows/${randomUUID()}/settle`,{operationId:randomUUID()});
  assert.equal(settle.status(),403); assert.equal((await settle.json()).code,'LEARNER_CONFIRMATION_REQUIRED');
});

test('WEB-036 FIN-02/03/15: learner wallet, detail, escrow tab and reload', {timeout:45_000}, async () => {
  await ready();
  const page=learner.page; await page.goto('/learner/wallet');
  await expect(page.getByRole('heading',{name:'Ví của tôi'})).toBeVisible();
  await expect(page.getByText('12.345', {exact:false}).first()).toBeVisible();
  await page.getByRole('button',{name:'Xem '+learnerTx.slice(0,8)}).click();
  await expect(page.getByRole('region',{name:'Chi tiết giao dịch ví'})).toBeVisible();
  await page.getByRole('button',{name:'Tạm giữ Ký quỹ'}).click();
  await expect(page.getByText('Chưa có giao dịch nào trong danh mục này.')).toBeVisible();
  await page.reload(); await expect(page.getByRole('button',{name:'Xem '+learnerTx.slice(0,8)})).toBeVisible();
  assert.deepEqual(mutations,[]);
});

test('WEB-067 FIN-02/03/15: tutor wallet, detail, income and reload', {timeout:45_000}, async () => {
  await ready();
  const page=tutor.page; await page.goto('/tutor/wallet');
  await expect(page.getByRole('heading',{name:'Ví & Thu nhập'})).toBeVisible();
  await expect(page.getByText('23.456', {exact:false}).first()).toBeVisible();
  await page.getByRole('button',{name:'Chi tiết giao dịch'}).first().click();
  await expect(page.getByRole('region',{name:'Chi tiết giao dịch ví'})).toBeVisible();
  await page.getByRole('button',{name:'Phân tích thu nhập'}).click();
  await expect(page.getByRole('heading',{name:'Thu nhập từ buổi học đã xác nhận và quyết toán'})).toBeVisible();
  await page.reload(); await expect(page.getByRole('heading',{name:'Thu nhập từ buổi học đã xác nhận và quyết toán'})).toBeVisible();
  assert.deepEqual(mutations,[]);
});

test('FIN-01/24: 503 wallet read shows error without fixture or demo balance', {timeout:45_000}, async () => {
  await ready();
  const page=learner.page;
  const handler=route => route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({code:'PAYMENT_PROVIDER_UNAVAILABLE',message:'Unavailable',requestId:'s4-wallet-read-503'})});
  await page.route('**/api/wallet/me',handler);
  try {
    await page.goto('/learner/wallet');
    await expect(page.getByRole('alert')).toContainText('s4-wallet-read-503');
    await expect(page.getByText('12.345', {exact:false})).toHaveCount(0);
    assert.deepEqual(mutations,[]);
  } finally { await page.unroute('**/api/wallet/me',handler); }
});




