import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import {
  db, learner, tutor, live, post, available, booking, hold, launchedOfferings,
  create, approve, openDetail, fundingName, confirmName, pathFor, total, deposit, expectBound,
} from './s2-learner-direct-fixture.mjs';

const simulated = process.env.TNM_S4_SIMULATED === '1';
const profile = simulated ? 'simulated' : 'original';
const codeOf = (body) => body?.error?.code ?? body?.code;
const requestIdOf = (body) => body?.requestId ?? body?.error?.requestId;

async function counts() {
  const { rows } = await db.query(
    'SELECT (SELECT count(*)::text FROM public.ledger_transactions) AS ledger, (SELECT count(*)::text FROM tnm_private.wallet_sandbox_operations) AS ops',
  );
  return rows[0];
}

function assertProfile() {
  assert.equal(new URL(live.origin).hostname, '127.0.0.1');
  assert.equal(new URL(live.profile.runtimeDatabaseUrl).hostname, '127.0.0.1');
}

if (!simulated) {
  test(`S4 [${profile}] blocks escrow settle and payout request with 503 and no ledger effects`, async () => {
    assertProfile();
    const before = await counts();
    const settle = await post(tutor, `/api/wallet/me/escrows/${randomUUID()}/settle`, { operationId: randomUUID() }, 503);
    // API error filter maps private PAYMENT_PROVIDER_UNAVAILABLE to SERVICE_UNAVAILABLE on wire.
    assert.equal(codeOf(settle), 'SERVICE_UNAVAILABLE');

    const payout = await post(
      tutor,
      '/api/payout-requests',
      { amountMinor: '10000', currency: 'VND', operationId: randomUUID() },
      503,
    );
    assert.equal(codeOf(payout), 'EXTERNAL_PAYOUT_BLOCKED');
    assert.deepEqual(await counts(), before);
  });
} else {
  test(`S4 [${profile}] API-297/298 WEB-0CALL browser funding skips legacy escrow POST endpoints`, { timeout: 100_000 }, async () => {
    assertProfile();
    const posts = [];
    const track = (who) => (req) => {
      if (req.method() === 'POST') posts.push({ who, path: new URL(req.url()).pathname });
    };
    const onLearner = track('learner');
    const onTutor = track('tutor');
    learner.page.on('request', onLearner);
    tutor.page.on('request', onTutor);

    let id;
    try {
      id = await create(launchedOfferings[0], 'Kiểm thử luồng giữ học phí v4.3 không gọi endpoint ví cũ.');
      await approve(id);
      await deposit(total);

      const main = await openDetail(id);
      const funding = main.getByRole('region', { name: fundingName });
      const check = funding.getByRole('checkbox');
      const confirm = funding.getByRole('button', { name: confirmName });
      await expect(funding.getByRole('alert')).toHaveCount(0);
      await check.check();
      await expect(confirm).toBeEnabled();
      await confirm.click();

      await expectBound(id);
      await learner.page.reload();
      await tutor.page.goto(`${live.origin}/tutor/wallet`);
      await expect(tutor.page.locator('main')).toBeVisible();
      await learner.page.goto(`${live.origin}/learner/wallet`);
      await expect(learner.page.locator('main')).toBeVisible();
    } finally {
      learner.page.off('request', onLearner);
      tutor.page.off('request', onTutor);
    }

    const fundPath = pathFor(id, 'fund');
    assert.equal(posts.filter((p) => p.who === 'learner' && p.path === fundPath).length, 1);
    assert.deepEqual(
      posts.filter((p) => p.path === '/api/wallet/me/escrows' || /^\/api\/wallet\/me\/escrows\/[^/]+\/settle$/.test(p.path)),
      [],
    );

    const { rows: allocs } = await db.query(
      'SELECT escrow_id, lesson_id FROM tnm_private.request_tuition_allocations WHERE request_id = $1',
      [id],
    );
    assert.equal(allocs.length, 4);

    const beforeDirect = await counts();
    const escrowErr = await post(learner, '/api/wallet/me/escrows', {
      lessonId: allocs[0].lesson_id,
      operationId: randomUUID(),
    }, 409);
    assert.equal(codeOf(escrowErr), 'PRE_MATCH_FUNDING_REQUIRED');

    const settleErr = await post(tutor, `/api/wallet/me/escrows/${allocs[0].escrow_id}/settle`, {
      operationId: randomUUID(),
    }, 403);
    assert.equal(codeOf(settleErr), 'LEARNER_CONFIRMATION_REQUIRED');

    assert.deepEqual(await counts(), beforeDirect);
    assert.deepEqual((await booking(id)).ledger, [hold]);
    assert.equal(await available(), '0');
  });
}

test(`S4 [${profile}] API-264/265/266/269/270 POST guards return 401 guest, 403 missing CSRF, 400 ApiError`, async () => {
  assertProfile();
  const guardCases = [
    { id: 'API-264', actor: () => learner, path: () => `/api/payments/${randomUUID()}/process`, payload: () => ({ operationId: randomUUID() }) },
    { id: 'API-265', actor: () => learner, path: () => `/api/payments/${randomUUID()}/refund-request`, payload: () => ({ operationId: randomUUID(), reason: 'Học viên yêu cầu hoàn tiền hợp lệ' }) },
    { id: 'API-266', actor: () => learner, path: () => '/api/payments/intents', payload: () => ({ operationId: randomUUID(), currency: 'VND', amountMinor: '10000' }) },
    { id: 'API-269', actor: () => tutor, path: () => '/api/payout-requests', payload: () => ({ operationId: randomUUID(), currency: 'VND', amountMinor: '10000' }) },
    { id: 'API-270', actor: () => tutor, path: () => `/api/payout-requests/${randomUUID()}/cancel`, payload: () => ({ operationId: randomUUID() }) },
  ];
  const before = await counts();
  for (const row of guardCases) {
    const path = row.path();
    const url = new URL(path, live.origin);
    assert.equal(url.hostname, '127.0.0.1');

    const guestRes = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', Origin: live.origin },
      body: JSON.stringify(row.payload()),
    });
    assert.equal(guestRes.status, 401, `${row.id} guest 401`);

    const actor = row.actor();
    const noCsrfRes = await actor.page.request.post(url.toString(), {
      headers: { ...actor.headers, Origin: live.origin },
      data: row.payload(),
    });
    assert.equal(noCsrfRes.status(), 403, `${row.id} missing CSRF 403`);
    assert.equal(codeOf(await noCsrfRes.json()), 'FORBIDDEN', `${row.id} CSRF ApiError`);

    const bad = await post(actor, path, { ...row.payload(), forbiddenField: 'unexpected' }, 400);
    const reqId = requestIdOf(bad);
    assert.ok(typeof reqId === 'string' && reqId.length > 0, `${row.id} 400 requestId`);
    assert.equal(codeOf(bad), 'INVALID_INPUT', `${row.id} 400 ApiError code`);
  }
  assert.deepEqual(await counts(), before);
});
