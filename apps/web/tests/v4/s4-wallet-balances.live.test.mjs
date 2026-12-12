import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { db, learner, live, tutor } from './s2-learner-direct-fixture.mjs';
import { signIn } from './s2-live/marketplace-fixture.mjs';

const VIEWPORT = { width: 1440, height: 900 };
const [HELD_MINOR, PENDING_MINOR, LEARNER_DEPOSIT, TUTOR_DEPOSIT] = ['318745', '429617', 143210, 278930];
const url = path => new URL(path, live.origin).toString();
const fmtVi = n => new Intl.NumberFormat('vi-VN').format(Number(n));
const amountRe = n => new RegExp(`(?<!\\d)${fmtVi(n).replace(/\./g, '[.,\\s\\u00a0]?')}(?!\\d)`);
const viDates = iso => [new Date(iso).toLocaleDateString('vi-VN'), new Date(iso).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })];
const extractList = b => { const r = b?.data ?? b; return Array.isArray(r) ? r : (r?.items ?? r?.transactions ?? r?.rows ?? []); };
const extractTx = b => { const r = b?.data ?? b; return r?.transaction ?? r; };
const codeCandidates = tx => {
  const out = ['code', 'tx_code', 'reference_code'].map(k => tx?.[k]).filter(Boolean).map(String);
  for (const k of ['id', 'reference_id']) if (tx?.[k]) { const s = String(tx[k]); out.push(s, ...(s.length >= 8 ? [s.slice(0, 8)] : [])); }
  return [...new Set(out)];
};
const hasCode = (txt, tx) => { const u = txt.toUpperCase(); return codeCandidates(tx).some(c => u.includes(c.toUpperCase())); };
const stripReqId = v => Array.isArray(v) ? v.map(stripReqId) : v && typeof v === 'object'
  ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'requestId').map(([k, x]) => [k, stripReqId(x)])) : v;
const sanitize404 = obj => { assert.ok(obj && typeof obj === 'object' && !Array.isArray(obj) && !Object.hasOwn(obj, 'data')); return stripReqId(obj); };
async function waitUntil(fn, timeout = 8000) {
  const end = Date.now() + timeout;
  let lastErr;
  while (Date.now() < end) { try { return await fn(); } catch (err) { lastErr = err; } await new Promise(r => setTimeout(r, 150)); }
  throw lastErr;
}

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

test('FIN-02 desktop 1440x900: learner wallet renders available, held, pending and null pending state', async () => {
  const s = await seed();
  const page = learner.page;
  await page.setViewportSize(VIEWPORT);
  let mode = 'values', realAvailable = null;
  const walletMeUrl = '**/api/wallet/me';
  const handler = async route => {
    const req = route.request();
    if (req.method() !== 'GET' || new URL(req.url()).pathname !== '/api/wallet/me') return route.continue();
    const res = await route.fetch();
    assert.equal(res.status(), 200);
    const json = await res.json();
    const target = json?.data && typeof json.data === 'object' && !('held_balance_minor' in json) ? json.data : json;
    const sb = target?.sandbox ?? json?.sandbox;
    const avail = String(target?.available_balance_minor ?? sb?.available ?? '');
    assert.ok(/^\d+$/.test(avail) && Number(avail) >= s.learner.amount);
    realAvailable = avail;
    target.held_balance_minor = HELD_MINOR;
    target.pending_balance_minor = mode === 'values' ? PENDING_MINOR : null;
    if (sb && typeof sb === 'object') { sb.held = HELD_MINOR; sb.payoutPending = mode === 'values' ? PENDING_MINOR : null; }
    await route.fulfill({ response: res, json });
  };
  await page.route(walletMeUrl, handler);
  try {
    const waitWallet = () => page.waitForResponse(r => new URL(r.url()).pathname === '/api/wallet/me' && r.request().method() === 'GET');
    const firstGet = waitWallet();
    await page.goto(url('/learner/wallet'));
    await firstGet;
    assert.ok(realAvailable !== null);
    await waitUntil(async () => assert.match(await page.locator('.wallet-card--available').innerText(), amountRe(realAvailable)));
    await waitUntil(async () => assert.match(await page.locator('.wallet-card--escrow').innerText(), amountRe(HELD_MINOR)));
    const pendingCard = page.locator('.wallet-card', { hasText: 'Đang xử lý' }).first();
    await waitUntil(async () => {
      assert.equal(await page.locator('.wallet-card', { hasText: 'Đang xử lý' }).count(), 1);
      assert.match(await pendingCard.innerText(), amountRe(PENDING_MINOR));
    }, 4000);
    mode = 'nullPending';
    const secondGet = waitWallet();
    await page.reload();
    await secondGet;
    await waitUntil(async () => {
      const txt = await pendingCard.innerText();
      assert.ok(txt.includes('Chưa có dữ liệu') && !amountRe(0).test(txt));
    }, 4000);
  } finally { await page.unroute(walletMeUrl, handler); }
});

test('FIN-03 desktop 1440x900: learner/tutor wallet transactions isolation, logout switch and detail 404 parity', async () => {
  const s = await seed();
  const page = learner.page;
  await page.setViewportSize(VIEWPORT);
  await page.goto(url('/learner/wallet'));
  const learnerListRes = await page.request.get(url('/api/wallet/me/transactions'));
  assert.equal(learnerListRes.status(), 200);
  const learnerTx = extractList(await learnerListRes.json()).find(t => t.id === s.learner.id);
  const learnerPostedAt = learnerTx?.posted_at ?? learnerTx?.postedAt;
  assert.ok(learnerTx && learnerPostedAt);
  await waitUntil(async () => {
    const txt = await page.locator('body').innerText();
    assert.ok(hasCode(txt, learnerTx) && viDates(learnerPostedAt).some(d => txt.includes(d)) && txt.includes('Đã ghi sổ'));
    assert.match(txt, amountRe(s.learner.amount));
  });
  const csrfRes = await page.request.get(url('/api/auth/csrf/session'), { headers: learner.headers ?? {} });
  assert.equal(csrfRes.status(), 200);
  const cj = await csrfRes.json();
  const csrfToken = cj?.csrfToken ?? cj?.csrf_token ?? cj?.token ?? cj?.data?.csrfToken ?? cj?.data?.token;
  assert.ok(typeof csrfToken === 'string' && csrfToken.length > 0);
  const logoutRes = await page.request.post(url('/api/auth/logout'), {
    headers: { ...(learner.headers ?? {}), Origin: live.origin, 'X-CSRF-Token': csrfToken },
    data: {},
  });
  assert.equal(logoutRes.status(), 204);
  await signIn(page, tutor, 'tutor', '/tutor/wallet');
  const tutorListRes = await page.request.get(url('/api/wallet/me/transactions'));
  assert.equal(tutorListRes.status(), 200);
  const tutorItems = extractList(await tutorListRes.json());
  const tutorTx = tutorItems.find(t => t.id === s.tutor.id);
  assert.ok(tutorTx && !tutorItems.some(t => t.id === s.learner.id));
  const ownRes = await page.request.get(url(`/api/wallet/me/transactions/${s.tutor.id}`));
  assert.equal(ownRes.status(), 200);
  const ownTx = extractTx(await ownRes.json());
  assert.equal(ownTx?.id, s.tutor.id);
  const foreignRes = await page.request.get(url(`/api/wallet/me/transactions/${s.learner.id}`));
  const missingRes = await page.request.get(url(`/api/wallet/me/transactions/${randomUUID()}`));
  assert.equal(foreignRes.status(), 404);
  assert.equal(missingRes.status(), 404);
  assert.deepEqual(sanitize404(await foreignRes.json()), sanitize404(await missingRes.json()), '404 parity mismatch');
  const tutorPostedAt = ownTx?.posted_at ?? ownTx?.postedAt ?? tutorTx.posted_at ?? tutorTx.postedAt;
  assert.ok(tutorPostedAt);
  const detailTokens = ['code', 'tx_code', 'reference_code', 'description', 'title', 'label', 'note', 'summary']
    .map(k => ownTx?.[k] ?? tutorTx?.[k]).filter(v => typeof v === 'string' && v.trim().length > 0);
  await waitUntil(async () => {
    const txt = await page.locator('body').innerText();
    assert.equal(amountRe(s.learner.amount).test(txt), false);
    assert.equal(hasCode(txt, learnerTx), false);
    assert.match(txt, amountRe(s.tutor.amount));
    assert.ok(viDates(tutorPostedAt).some(d => txt.includes(d)) && txt.includes('Đã ghi nhận'));
    assert.ok(hasCode(txt, ownTx) || detailTokens.some(tok => txt.includes(tok)));
  });
});
