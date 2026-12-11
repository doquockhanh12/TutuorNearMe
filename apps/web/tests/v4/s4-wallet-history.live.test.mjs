import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { db, learner, tutor, live } from './s2-learner-direct-fixture.mjs';

const TX_PATH = '/api/wallet/me/transactions';
const fmt = n => new Intl.NumberFormat('vi-VN').format(n);
const isLoopback = h => ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(h);
const itemsOf = body => {
  assert.ok(Array.isArray(body?.data));
  return body.data;
};
const isTxGet = p => res => {
  const url = new URL(res.url());
  return res.request().method() === 'GET' &&
    url.pathname === TX_PATH &&
    (url.searchParams.get('page') || '1') === String(p);
};
const isKnownFaviconError = msg => {
  if (/favicon/i.test(msg.text())) return true;
  try {
    return /^\/favicon\.(ico|png|svg)$/i.test(new URL(msg.location()?.url ?? '').pathname);
  } catch {
    return false;
  }
};
const seeded = new Map();

let setup;
async function ready() {
  setup ??= (async () => {
    assert.equal(process.env.TNM_S4_SIMULATED, '1');
    assert.ok(isLoopback(new URL(live.origin).hostname));
    const dbTarget = db.options?.connectionString ?? db.options?.host;
    if (dbTarget) {
      const dbHost = dbTarget.includes('://') ? new URL(dbTarget).hostname : dbTarget;
      assert.ok(isLoopback(dbHost));
    } else {
      const { rows: [dbNet] } = await db.query('SELECT host(inet_server_addr()) AS addr');
      assert.ok(dbNet?.addr === null || isLoopback(dbNet?.addr));
    }
    for (const [roleIdx, actor] of [learner, tutor].entries()) {
      await db.query(`INSERT INTO public.financial_accounts(owner_user_id,account_type,currency)
        VALUES($1,'user_available','VND') ON CONFLICT DO NOTHING`, [actor.id]);
      const byId = new Map();
      let total = 0;
      for (let i = 0; i < 22; i++) {
        const ref = randomUUID();
        const amount = (roleIdx ? 20200 : 10100) + i * (roleIdx ? 13 : 11);
        await db.query(`SELECT tnm_private.wallet_sandbox_post('deposit',$2,
          (SELECT id FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type='payment_clearing' AND currency='VND'),
          (SELECT id FROM public.financial_accounts WHERE owner_user_id=$1 AND account_type='user_available' AND currency='VND'),
          ${amount},$3)`, [actor.id, ref, `s4-wallet-history-${ref}`]);
        const { rows } = await db.query(`SELECT t.id FROM public.ledger_transactions t
          JOIN public.ledger_entries e ON e.transaction_id=t.id JOIN public.financial_accounts a ON a.id=e.financial_account_id
          WHERE a.owner_user_id=$1 AND a.account_type='user_available' AND t.status='posted'`, [actor.id]);
        const added = rows.find(r => !byId.has(r.id));
        assert.ok(added);
        byId.set(added.id, amount);
        total += amount;
      }
      seeded.set(actor.id, { byId, total });
    }
  })();
  return setup;
}

async function verifyRoleHistory(actor, otherActor, cfg) {
  await ready();
  const { page, headers } = actor;
  const own = seeded.get(actor.id);
  const other = seeded.get(otherActor.id);
  const seen = new Set();
  const pageErrors = [];
  const consoleErrors = [];
  const redactConsoleError = msg => {
    let pathname = '';
    const locUrl = msg.location()?.url;
    if (locUrl) {
      try {
        pathname = new URL(locUrl).pathname;
      } catch {
        pathname = '';
      }
    }
    const text = msg.text();
    const netMatch = text.match(/net::[A-Z0-9_]+/i);
    const statusMatch = text.match(/\bstatus of (\d{3})\b/i);
    let reason = 'console_error';
    if (netMatch) {
      reason = netMatch[0];
    } else if (statusMatch) {
      reason = `http_${statusMatch[1]}`;
    } else {
      const firstLine = text.split(/\r?\n/, 1)[0] || '';
      const cleaned = firstLine
        .replace(/https?:\/\/[^\s)'"`]+/gi, u => {
          try {
            return new URL(u).pathname || '/';
          } catch {
            return '';
          }
        })
        .replace(/\?[^\s)'"`]+/g, '')
        .replace(/(\{[\s\S]*|\[[\s\S]*)/, '')
        .trim()
        .slice(0, 80);
      if (cleaned) reason = cleaned;
    }
    return pathname ? `${reason} (${pathname})` : reason;
  };
  const isGoogleFontCssUrl = url => url.origin === 'https://fonts.googleapis.com' && url.pathname === '/css2';
  const onGoogleFontCssRoute = route => (
    route.request().method() === 'GET'
      ? route.fulfill({ status: 200, contentType: 'text/css', body: '' })
      : route.abort()
  );
  let fontRouteRegistered = false;
  const onPageError = err => pageErrors.push(err.message);
  const onConsole = msg => {
    if (msg.type() === 'error' && !isKnownFaviconError(msg)) consoleErrors.push(redactConsoleError(msg));
  };
  page.on('pageerror', onPageError);
  page.on('console', onConsole);

  try {
    const p1Res = await page.request.get(`${TX_PATH}?limit=20&page=1`, { headers });
    assert.equal(p1Res.status(), 200);
    const p1 = itemsOf(await p1Res.json());
    assert.equal(p1.length, 20);
    for (const row of p1) {
      assert.equal(typeof row.transaction_id, 'string');
      const id = row.transaction_id;
      assert.ok(own.byId.has(id) && !seen.has(id));
      seen.add(id);
      assert.equal(Number(row.amount_minor), own.byId.get(id));
    }

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.route(isGoogleFontCssUrl, onGoogleFontCssRoute);
    fontRouteRegistered = true;
    await Promise.all([page.waitForResponse(isTxGet(1)), page.goto(cfg.path)]);
    await expect(page.getByRole('heading', { name: cfg.heading })).toBeVisible();
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(consoleErrors, []);
    const nav = page.getByRole('navigation', { name: cfg.navName });
    const nextBtn = nav.getByRole('button', { name: 'Trang sau' });
    await expect(nextBtn).toBeEnabled();
    const [p2Res] = await Promise.all([page.waitForResponse(isTxGet(2)), nextBtn.click()]);
    assert.equal(p2Res.status(), 200);
    const p2 = itemsOf(await p2Res.json());
    assert.equal(p2.length, 2);
    for (const row of p2) {
      assert.equal(typeof row.transaction_id, 'string');
      const id = row.transaction_id;
      assert.ok(own.byId.has(id) && !seen.has(id));
      seen.add(id);
      assert.equal(Number(row.amount_minor), own.byId.get(id));
    }
    await expect(nav.getByText('Trang 2')).toBeVisible();

    const selId = p2[0].transaction_id;
    await cfg.openDetail(page, selId).click();
    const region = page.getByRole('region', { name: 'Chi tiết giao dịch ví' });
    await expect(region).toBeVisible();
    await expect(region).toContainText(selId);
    await expect(region).toContainText(fmt(own.byId.get(selId)));

    const otherId = [...other.byId.keys()][0];
    const denied = await page.request.get(`${TX_PATH}/${otherId}`, { headers });
    assert.equal(denied.status(), 404);
    const deniedBody = await denied.json();
    assert.equal(deniedBody?.statusCode, 404);
    assert.equal('data' in deniedBody, false);
    assert.equal('amount_minor' in deniedBody, false);
    assert.equal('transaction_id' in deniedBody, false);
    const { requestId: _requestId, ...deniedRest } = deniedBody;
    const deniedRestTxt = JSON.stringify(deniedRest);
    assert.ok(
      deniedRestTxt.length > 2 &&
      !deniedRestTxt.includes('"amount_minor"') &&
      !deniedRestTxt.includes('"transaction_id"') &&
      !deniedRestTxt.includes(String(other.total)) &&
      !deniedRestTxt.includes(fmt(other.total)) &&
      !deniedRestTxt.includes(String(other.byId.get(otherId)))
    );

    const meRes = await page.request.get('/api/wallet/me', { headers });
    assert.equal(meRes.status(), 200);
    const meBody = await meRes.json();
    assert.ok(meBody && Array.isArray(meBody.data));
    const accounts = meBody.data;
    const avail = accounts.find(a => a?.account_type === 'user_available');
    assert.equal(avail?.balance_minor, String(own.total));
    assert.equal(meTextLeak(JSON.stringify(meBody), other), false);

    await Promise.all([page.waitForResponse(isTxGet(1)), page.reload()]);
    await expect(page.getByText(fmt(own.total), { exact: false }).first()).toBeVisible();
    await cfg.afterReload(page, p1[0].transaction_id);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(consoleErrors, []);
  } finally {
    if (fontRouteRegistered) await page.unroute(isGoogleFontCssUrl, onGoogleFontCssRoute);
    page.off('pageerror', onPageError);
    page.off('console', onConsole);
  }
}

const meTextLeak = (txt, other) => txt.includes(String(other.total)) || txt.includes(fmt(other.total));

test('WEB-036 FIN-02/03: learner wallet history pagination, detail, isolation and reload', { timeout: 45_000 }, () =>
  verifyRoleHistory(learner, tutor, {
    path: '/learner/wallet', heading: 'Ví của tôi', navName: 'Phân trang giao dịch ví',
    openDetail: (page, id) => page.getByRole('button', { name: 'Xem ' + id.slice(0, 8) }),
    afterReload: async (page, p1Id) => {
      await expect(page.getByRole('button', { name: 'Xem ' + p1Id.slice(0, 8) })).toBeVisible();
      await page.getByRole('button', { name: 'Tạm giữ Ký quỹ' }).click();
      await expect(page.getByText('Chưa có giao dịch nào trong danh mục này.')).toBeVisible();
    }
  }));

test('WEB-067 FIN-02/03: tutor wallet history pagination, detail, isolation and reload', { timeout: 45_000 }, () =>
  verifyRoleHistory(tutor, learner, {
    path: '/tutor/wallet', heading: 'Ví & Thu nhập', navName: 'Phân trang giao dịch',
    openDetail: page => page.getByRole('button', { name: 'Chi tiết giao dịch', exact: true }).first(),
    afterReload: async page => {
      await expect(page.getByRole('button', { name: 'Chi tiết giao dịch', exact: true }).first()).toBeVisible();
      await page.getByRole('button', { name: 'Phân tích thu nhập' }).click();
      await expect(page.getByRole('heading', { name: 'Thu nhập từ buổi học đã xác nhận và quyết toán' })).toBeVisible();
    }
  }));
