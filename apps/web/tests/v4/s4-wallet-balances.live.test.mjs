import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { expect } from '@playwright/test';
import { db, learner, live, responseFor, tutor } from './s2-learner-direct-fixture.mjs';
import { signIn } from './s2-live/marketplace-fixture.mjs';

const VIEWPORT = { width: 1440, height: 900 };
const [HELD_MINOR, PENDING_MINOR, LEARNER_DEPOSIT, TUTOR_DEPOSIT] = ['318745', '429617', 143210, 278930];
const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const url = path => new URL(path, live.origin).toString();
const fmtVi = n => new Intl.NumberFormat('vi-VN').format(BigInt(String(n)));
const amountRe = n => new RegExp(`(?<!\\d)${fmtVi(n).replace(/\./g, '[.,\\s\\u00a0]?')}(?!\\d)`);
const viDates = iso => [
  new Date(iso).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }),
  new Date(iso).toLocaleDateString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }),
];

function toHundredths(value) {
  const text = String(value).trim();
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  assert.ok(match, `Invalid exact money value: ${text}`);
  const [, sign, whole, fraction = ''] = match;
  const scaled = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  return sign === '-' ? -scaled : scaled;
}

const stripReqId = v => (Array.isArray(v)
  ? v.map(stripReqId)
  : v && typeof v === 'object'
    ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'requestId').map(([k, x]) => [k, stripReqId(x)]))
    : v);

const sanitize404 = obj => {
  assert.ok(obj && typeof obj === 'object' && !Array.isArray(obj) && !Object.hasOwn(obj, 'data'));
  assert.equal(obj.statusCode, 404);
  return stripReqId(obj);
};

const TX_SQL = `SELECT t.id FROM public.ledger_transactions t JOIN public.ledger_entries e ON e.transaction_id=t.id
  JOIN public.financial_accounts a ON a.id=e.financial_account_id WHERE a.owner_user_id=$1 AND a.account_type='user_available' AND t.status='posted'`;

let seedPromise;
function seed() {
  seedPromise ??= (async () => {
    assert.equal(process.env.TNM_S4_SIMULATED, '1');
    assert.equal(new URL(live.origin).hostname, '127.0.0.1');
    assert.ok(live.profile?.runtimeDatabaseUrl && new URL(live.profile.runtimeDatabaseUrl).hostname === '127.0.0.1');
    const out = {};
    for (const [key, actor, amount] of [['learner', learner, LEARNER_DEPOSIT], ['tutor', tutor, TUTOR_DEPOSIT]]) {
      await db.query(`INSERT INTO public.financial_accounts(owner_user_id,account_type,currency) VALUES($1,'user_available','VND') ON CONFLICT DO NOTHING`, [actor.id]);
      const before = new Set((await db.query(TX_SQL, [actor.id])).rows.map(r => r.id));
      const ref = randomUUID();
      await db.query(`SELECT tnm_private.wallet_sandbox_post('deposit',$2,
        (SELECT id FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type='payment_clearing' AND currency='VND'),
        (SELECT id FROM public.financial_accounts WHERE owner_user_id=$1 AND account_type='user_available' AND currency='VND'),
        ${amount},$3)`, [actor.id, ref, `s4-wallet-balances-${ref}`]);
      const added = (await db.query(TX_SQL, [actor.id])).rows.find(r => !before.has(r.id));
      assert.ok(added);
      out[key] = { id: added.id, amount };
    }
    return out;
  })();
  return seedPromise;
}

test('FIN-02 desktop 1440x900: learner wallet renders available, held, and pending in distinct cards across values, null, and explicit 0', async () => {
  const s = await seed();
  const page = learner.page;
  await page.setViewportSize(VIEWPORT);

  const modes = {
    values: { held: HELD_MINOR, pending: PENDING_MINOR },
    nulls: { held: null, pending: null },
    zeros: { held: '0', pending: '0' },
  };
  let mode = 'values';
  let realAvailable = null;
  let routeError = null;

  const walletMeUrl = '**/api/wallet/me';
  const handler = async route => {
    const req = route.request();
    if (req.method() !== 'GET' || new URL(req.url()).pathname !== '/api/wallet/me') {
      return route.continue();
    }
    try {
      const res = await route.fetch();
      if (res.status() !== 200) {
        routeError ??= new Error(`Expected GET /api/wallet/me 200, got ${res.status()}`);
        await route.fulfill({ response: res });
        return;
      }
      const json = await res.json();
      if (!json || typeof json !== 'object' || Array.isArray(json) || !Array.isArray(json.data)) {
        routeError ??= new Error('Expected GET /api/wallet/me response to contain a data array');
        await route.fulfill({ response: res, json });
        return;
      }
      if (json.balance_source !== 'posted_ledger') {
        routeError ??= new Error(`Unexpected balance_source: ${String(json.balance_source)}`);
        await route.fulfill({ response: res, json });
        return;
      }
      const vnd = json.data.find(row => row?.currency === 'VND' && row?.account_type === 'user_available');
      const avail = vnd?.balance_minor;
      if (typeof avail !== 'string' || !/^-?\d+$/.test(avail) || BigInt(avail) < BigInt(s.learner.amount)) {
        routeError ??= new Error(`Invalid VND user_available.balance_minor: ${String(avail)}`);
        await route.fulfill({ response: res, json });
        return;
      }
      realAvailable = avail;
      const override = modes[mode];
      await route.fulfill({
        response: res,
        json: {
          ...json,
          held_balance_minor: override.held,
          pending_balance_minor: override.pending,
        },
      });
    } catch (err) {
      routeError ??= err instanceof Error ? err : new Error(String(err));
      try { await route.abort(); } catch { /* ignore if route already settled */ }
    }
  };

  await page.route(walletMeUrl, handler);
  try {
    const availableCard = page.locator('.wallet-cards-grid .wallet-card--available');
    const heldCard = page.locator('.wallet-cards-grid .wallet-card--escrow');
    const pendingCard = page.locator(
      '.wallet-cards-grid .wallet-card:not(.wallet-card--available):not(.wallet-card--escrow)',
      { hasText: /Đang xử lý|Đang chờ|Chờ xử lý|Chờ giải ngân|Chờ rút/ },
    );
    const pendingFailures = [];

    const verifyState = async stateName => {
      await expect(availableCard).toHaveCount(1);
      await expect(availableCard).toContainText('Số dư khả dụng');
      await expect(availableCard.locator('.wallet-card-amount')).toHaveText(new RegExp(`${amountRe(realAvailable).source}\\s*đ`));

      await expect(heldCard).toHaveCount(1);
      await expect(heldCard).toContainText('Tiền đang tạm giữ Ký quỹ');
      const heldAmount = heldCard.locator('.wallet-card-amount');

      if (stateName === 'values') {
        await expect(heldAmount).toHaveText(new RegExp(`${amountRe(HELD_MINOR).source}\\s*đ`));
      } else if (stateName === 'nulls') {
        await expect(heldAmount).toHaveText(/Chưa được API hỗ trợ|Chưa có dữ liệu/);
        await expect(heldAmount).not.toHaveText(amountRe(0));
      } else {
        await expect(heldAmount).toHaveText(new RegExp(`^\\s*${amountRe(0).source}\\s*đ\\s*$`));
        await expect(heldAmount).not.toHaveText(/Chưa được API hỗ trợ|Chưa có dữ liệu/);
      }

      try {
        await expect(pendingCard, `[${stateName}] Expected a distinct pending balance card in .wallet-cards-grid`).toHaveCount(1, { timeout: 1500 });
        const pendingAmount = pendingCard.locator('.wallet-card-amount');
        if (stateName === 'values') {
          await expect(pendingAmount).toHaveText(new RegExp(`${amountRe(PENDING_MINOR).source}\\s*đ`));
          await expect(pendingAmount).not.toHaveText(amountRe(HELD_MINOR));
        } else if (stateName === 'nulls') {
          await expect(pendingAmount).toHaveText(/Chưa được API hỗ trợ|Chưa có dữ liệu/);
          await expect(pendingAmount).not.toHaveText(amountRe(0));
        } else {
          await expect(pendingAmount).toHaveText(new RegExp(`^\\s*${amountRe(0).source}\\s*đ\\s*$`));
          await expect(pendingAmount).not.toHaveText(/Chưa được API hỗ trợ|Chưa có dữ liệu/);
        }
      } catch (err) {
        pendingFailures.push(err instanceof Error ? err.message : String(err));
      }
    };

    const firstGet = responseFor(page, 'GET', '/api/wallet/me');
    await page.goto(url('/learner/wallet'));
    await firstGet;
    if (routeError) throw routeError;
    assert.ok(realAvailable !== null, 'Expected real VND user_available.balance_minor');
    await verifyState('values');

    mode = 'nulls';
    const secondGet = responseFor(page, 'GET', '/api/wallet/me');
    await page.reload();
    await secondGet;
    if (routeError) throw routeError;
    await verifyState('nulls');

    mode = 'zeros';
    const thirdGet = responseFor(page, 'GET', '/api/wallet/me');
    await page.reload();
    await thirdGet;
    if (routeError) throw routeError;
    await verifyState('zeros');

    assert.equal(pendingFailures.length, 0, pendingFailures.join('\n\n'));
  } finally {
    await page.unroute(walletMeUrl, handler);
  }
});

test('FIN-03 desktop 1440x900: learner/tutor wallet transactions isolation, logout switch, contract and detail 404 parity', async () => {
  const s = await seed();
  const page = learner.page;
  await page.setViewportSize(VIEWPORT);

  const learnerWalletResP = responseFor(page, 'GET', '/api/wallet/me');
  const learnerTxResP = responseFor(page, 'GET', '/api/wallet/me/transactions');
  await page.goto(url('/learner/wallet'));
  assert.equal((await learnerWalletResP).status(), 200);
  assert.equal((await learnerTxResP).status(), 200);

  const learnerListRes = await page.request.get(url('/api/wallet/me/transactions'), { headers: learner.headers });
  assert.equal(learnerListRes.status(), 200);
  const learnerListJson = await learnerListRes.json();
  assert.ok(Array.isArray(learnerListJson?.data), 'Expected learner transactions data array');
  assert.equal(typeof learnerListJson?.meta?.page, 'number');
  assert.equal(typeof learnerListJson?.meta?.limit, 'number');
  assert.equal(typeof learnerListJson?.meta?.hasMore, 'boolean');
  assert.equal(
    learnerListJson.data.some(t => t.transaction_id === s.tutor.id || t.id === s.tutor.id),
    false,
    'Learner transactions must not include tutor transactions',
  );

  const learnerTx = learnerListJson.data.find(t => t.transaction_id === s.learner.id);
  assert.ok(learnerTx, 'Expected learner deposit in /api/wallet/me/transactions by transaction_id');
  assert.match(learnerTx.id, uuidRe);
  assert.match(learnerTx.transaction_id, uuidRe);
  assert.notEqual(learnerTx.id, learnerTx.transaction_id);
  assert.equal(learnerTx.amount_minor, String(s.learner.amount));
  assert.equal(toHundredths(learnerTx.amount_exact), BigInt(s.learner.amount) * 100n);
  assert.equal(learnerTx.currency, 'VND');
  assert.equal(learnerTx.transaction_type, 'deposit');
  assert.equal(learnerTx.status, 'posted');
  assert.ok(Number.isFinite(Date.parse(learnerTx.created_at)));
  assert.ok(Number.isFinite(Date.parse(learnerTx.posted_at)));

  const learnerCode = learnerTx.transaction_id.slice(0, 8);
  const learnerRow = page.locator('.wallet-table tbody tr', { hasText: learnerCode });
  await expect(learnerRow).toBeVisible();
  await expect(learnerRow.getByRole('button', { name: `Xem ${learnerCode}`, exact: true })).toBeVisible();
  const learnerRowText = await learnerRow.innerText();
  assert.ok(learnerRowText.includes('Nạp tiền'), `Expected Nạp tiền in learner row: ${learnerRowText}`);
  assert.match(learnerRowText, new RegExp(`\\+${amountRe(s.learner.amount).source}\\s*đ`));
  assert.ok(viDates(learnerTx.posted_at).some(d => learnerRowText.includes(d)), `Expected vi-VN date in learner row: ${learnerRowText}`);
  assert.ok(learnerRowText.includes('Đã ghi sổ'), `Expected Đã ghi sổ in learner row: ${learnerRowText}`);

  const learnerDetailResP = responseFor(page, 'GET', `/api/wallet/me/transactions/${s.learner.id}`);
  await learnerRow.getByRole('button', { name: `Xem ${learnerCode}`, exact: true }).click();
  const learnerDetailRes = await learnerDetailResP;
  assert.equal(learnerDetailRes.status(), 200);
  const learnerDetailJson = await learnerDetailRes.json();
  assert.equal(learnerDetailJson.id, s.learner.id);
  assert.equal(learnerDetailJson.transaction_type, 'deposit');
  assert.equal(learnerDetailJson.currency, 'VND');
  assert.equal(learnerDetailJson.amount_minor, String(s.learner.amount));
  assert.equal(toHundredths(learnerDetailJson.amount_exact), BigInt(s.learner.amount) * 100n);
  assert.ok(Number.isFinite(Date.parse(learnerDetailJson.posted_at)));

  const learnerDetailRegion = page.getByRole('region', { name: 'Chi tiết giao dịch ví' });
  await expect(learnerDetailRegion).toContainText(s.learner.id);
  await expect(learnerDetailRegion).toContainText('deposit');
  await expect(learnerDetailRegion).toContainText(amountRe(s.learner.amount));
  await learnerDetailRegion.getByRole('button', { name: 'Đóng chi tiết', exact: true }).click();

  // Real UI logout and verify prior learner session is revoked
  const logoutResP = responseFor(page, 'POST', '/api/auth/logout');
  await page.locator('button.learner-logout').click();
  assert.equal((await logoutResP).status(), 204);
  await expect(page).toHaveURL(u => u.pathname === '/login');

  const revokedRes = await page.request.get(url('/api/wallet/me/transactions'), { headers: learner.headers });
  assert.equal(revokedRes.status(), 401);

  // Same-tab sign-in as tutor and use returned tutor headers
  const [tutorWalletRes, tutorTxRes, tutorHeaders] = await Promise.all([
    responseFor(page, 'GET', '/api/wallet/me'),
    responseFor(page, 'GET', '/api/wallet/me/transactions'),
    signIn(page, tutor, 'tutor', '/tutor/wallet'),
  ]);
  assert.equal(tutorWalletRes.status(), 200);
  assert.equal(tutorTxRes.status(), 200);

  const tutorListRes = await page.request.get(url('/api/wallet/me/transactions'), { headers: tutorHeaders });
  assert.equal(tutorListRes.status(), 200);
  const tutorListJson = await tutorListRes.json();
  assert.ok(Array.isArray(tutorListJson?.data), 'Expected tutor transactions data array');
  assert.equal(typeof tutorListJson?.meta?.page, 'number');
  assert.equal(typeof tutorListJson?.meta?.limit, 'number');
  assert.equal(typeof tutorListJson?.meta?.hasMore, 'boolean');
  assert.equal(
    tutorListJson.data.some(t => t.transaction_id === s.learner.id || t.id === s.learner.id),
    false,
    'Tutor transactions must not leak learner transactions',
  );

  const tutorTx = tutorListJson.data.find(t => t.transaction_id === s.tutor.id);
  assert.ok(tutorTx, 'Expected tutor deposit in /api/wallet/me/transactions by transaction_id');
  assert.match(tutorTx.id, uuidRe);
  assert.match(tutorTx.transaction_id, uuidRe);
  assert.notEqual(tutorTx.id, tutorTx.transaction_id);
  assert.equal(tutorTx.amount_minor, String(s.tutor.amount));
  assert.equal(toHundredths(tutorTx.amount_exact), BigInt(s.tutor.amount) * 100n);
  assert.equal(tutorTx.currency, 'VND');
  assert.equal(tutorTx.transaction_type, 'deposit');
  assert.equal(tutorTx.status, 'posted');
  assert.ok(Number.isFinite(Date.parse(tutorTx.created_at)));
  assert.ok(Number.isFinite(Date.parse(tutorTx.posted_at)));

  const ownRes = await page.request.get(url(`/api/wallet/me/transactions/${s.tutor.id}`), { headers: tutorHeaders });
  assert.equal(ownRes.status(), 200);
  const ownTx = await ownRes.json();
  assert.equal(ownTx.id, s.tutor.id);
  assert.equal(ownTx.transaction_type, 'deposit');
  assert.equal(ownTx.currency, 'VND');
  assert.equal(ownTx.amount_minor, String(s.tutor.amount));
  assert.equal(toHundredths(ownTx.amount_exact), BigInt(s.tutor.amount) * 100n);
  assert.equal(ownTx.posted_at, tutorTx.posted_at);

  const entryIdLookupRes = await page.request.get(url(`/api/wallet/me/transactions/${tutorTx.id}`), { headers: tutorHeaders });
  assert.equal(entryIdLookupRes.status(), 404);

  const foreignRes = await page.request.get(url(`/api/wallet/me/transactions/${s.learner.id}`), { headers: tutorHeaders });
  const missingRes = await page.request.get(url(`/api/wallet/me/transactions/${randomUUID()}`), { headers: tutorHeaders });
  assert.equal(foreignRes.status(), 404);
  assert.equal(missingRes.status(), 404);
  assert.deepEqual(sanitize404(await foreignRes.json()), sanitize404(await missingRes.json()), '404 parity mismatch');

  await expect(page.locator('.tutor-wallet-balance--available .wallet-card-amount')).toContainText(amountRe(s.tutor.amount));

  const tutorRow = page.locator('ul.tutor-wallet-ledger li', { hasText: 'Nguồn tiền thử nghiệm' })
    .filter({ hasText: amountRe(s.tutor.amount) })
    .first();
  await expect(tutorRow).toBeVisible();
  const tutorRowText = await tutorRow.innerText();
  assert.match(tutorRowText, new RegExp(`\\+${amountRe(s.tutor.amount).source}\\s*đ`));
  assert.ok(viDates(tutorTx.posted_at).some(d => tutorRowText.includes(d)), `Expected vi-VN date in tutor row: ${tutorRowText}`);
  assert.ok(tutorRowText.includes('Đã ghi nhận'), `Expected Đã ghi nhận in tutor row: ${tutorRowText}`);

  const tutorDetailResP = responseFor(page, 'GET', `/api/wallet/me/transactions/${s.tutor.id}`);
  await tutorRow.getByRole('button', { name: 'Chi tiết giao dịch', exact: true }).click();
  const tutorDetailRes = await tutorDetailResP;
  assert.equal(tutorDetailRes.status(), 200);
  const tutorDetailUiJson = await tutorDetailRes.json();
  assert.equal(tutorDetailUiJson.id, s.tutor.id);

  const tutorDetailRegion = page.getByRole('region', { name: 'Chi tiết giao dịch ví' });
  await expect(tutorDetailRegion).toContainText(s.tutor.id);
  await expect(tutorDetailRegion).toContainText('deposit');
  await expect(tutorDetailRegion).toContainText(amountRe(s.tutor.amount));
  const tutorDetailText = await tutorDetailRegion.innerText();
  assert.ok(viDates(ownTx.posted_at).some(d => tutorDetailText.includes(d)), `Expected vi-VN date in tutor detail: ${tutorDetailText}`);
  await tutorDetailRegion.getByRole('button', { name: 'Đóng chi tiết', exact: true }).click();

  const bodyText = await page.locator('body').innerText();
  assert.equal(amountRe(s.learner.amount).test(bodyText), false, 'Learner deposit amount leaked onto tutor page');
  assert.equal(bodyText.toUpperCase().includes(s.learner.id.toUpperCase()), false, 'Learner transaction_id leaked onto tutor page');
  assert.equal(bodyText.toUpperCase().includes(learnerTx.id.toUpperCase()), false, 'Learner entry id leaked onto tutor page');
  assert.equal(bodyText.toUpperCase().includes(learnerCode.toUpperCase()), false, 'Learner transaction code leaked onto tutor page');
});
