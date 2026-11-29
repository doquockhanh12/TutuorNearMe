import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { launch, loadFixtures, login, readAdminFixture, readStaging, transport } from './class-lifecycle-journey-staging.mjs';

const requestId = '34507e61-0ec4-40d8-9f50-549e57d26f6a';
const pendingRequestId = 'd7de3390-d8c1-4680-bbfb-3ef85a05078a';
const transactionId = '11b88bf2-20b9-46ef-92c7-a8ef64b2ac5b';
const requireLimited = process.argv.includes('--require-limited');
const role = process.argv.includes('--tutor') ? 'tutor' : 'learner';
const operations = {
  learner: {
    business: ['812cecfa-a462-452a-9df2-dcb3d3b45ff0', '93594832-62a3-466b-a2da-81c7f298e7d2'],
    limited: ['f340d084-ccca-4326-9e7b-a895c81af46f', 'fbb7d61d-fdab-4691-bde5-a10827a0e31a'],
  },
  tutor: {
    business: ['c4bfa5e9-569b-4b95-8000-2c1d4a80b400', '6230574d-63a6-4513-85e8-a0903203e822'],
    limited: ['bd10c672-2d79-441c-9fa7-9485afcd8d31', 'f1c07c26-fc99-46c4-80bd-8ac25f1c898a'],
  },
};
const [caseOperation, fileOperation] = operations[role][requireLimited ? 'limited' : 'business'];
const port = 44596;

const financialState = () => readStaging(`
  SELECT s.ledger_transaction_id,t.status,
    (SELECT jsonb_agg(e.amount_exact ORDER BY e.id) FROM public.ledger_entries e WHERE e.transaction_id=t.id) AS ledger,
    (SELECT count(*)::int FROM public.ledger_transactions x WHERE x.reference_id=s.request_id
      AND x.transaction_type='class_settlement') AS postings,
    (SELECT count(*)::int FROM tnm_private.class_appeal_cases c WHERE c.request_id=s.request_id) AS appeals,
    tnm_private.lesson_settlement_has_appeal_hold(s.request_id,NULL) AS held
  FROM tnm_private.class_financial_settlements s
  JOIN public.ledger_transactions t ON t.id=s.ledger_transaction_id WHERE s.request_id=$1`, requestId);

const before = await financialState();
assert.equal(before.ledger_transaction_id, transactionId);
assert.equal(before.status, 'posted');
assert.equal(before.postings, 1);
assert.equal(before.held, false);
assert.deepEqual([...before.ledger].sort((a, b) => a - b), [-280000, 280000]);
const { app } = await launch('status', port, 'node_modules/.cache/tnm-post-settlement-support/');
const call = transport(port);
const sessions = [];
const signIn = async fixture => {
  const session = await login(call, fixture);
  sessions.push(session);
  return session;
};

async function verifySupport() {
  const fixtures = loadFixtures();
  const owner = await signIn(fixtures[role]);
  if (requireLimited) {
    if (owner.accessScope !== 'limited') {
      const noWrite = await financialState();
      assert.deepEqual(noWrite, before);
      console.log(JSON.stringify({ result: 'SKIP', reason: 'AUTH_LOGIN_DID_NOT_ISSUE_LIMITED_SCOPE',
        requestId, role, issuedScope: owner.accessScope ?? null, postedTransactionPreserved: transactionId }));
      process.exitCode = 2;
      return;
    }
    await call('GET', '/auth/restrictions', owner, undefined, 200);
    const denied = await call('GET', '/users/me/profile', owner, undefined, 403);
    assert.equal(denied.code, 'AUTH_LIMITED_SCOPE');
  } else {
    assert.equal(owner.accessScope, 'business');
  }
  const counterpart = await signIn(fixtures[role === 'learner' ? 'tutor' : 'learner']);
  const admin = await signIn(readAdminFixture());
  const root = '/post-settlement-support';
  const input = { requestId, operationId: caseOperation,
    content: 'Kiểm thử Staging: đối chiếu xác nhận hoàn học phí 280.000 đồng với Ledger đã ghi sổ.' };
  await call('POST', root, null, input, 401);
  let preSettlementBoundary = 'SKIP_PROTECTED_FIXTURE';
  if (role === 'learner' && !requireLimited) {
    const pending = await readStaging('SELECT EXISTS (SELECT 1 FROM tnm_private.class_financial_settlements WHERE request_id=$1) AS posted', pendingRequestId);
    preSettlementBoundary = pending.posted ? 'SKIP_ALREADY_POSTED' : 'PASS';
    if (!pending.posted) await call('POST', root, owner, { ...input, requestId: pendingRequestId, operationId: fileOperation }, 409);
  }
  const ticket = await call('POST', root, owner, input, 201);
  assert.equal(ticket.status, 'received');
  assert.equal(ticket.requestId, requestId);
  assert.ok(Number.isFinite(Date.parse(ticket.receivedAt)));
  assert.deepEqual(await call('POST', root, owner, input, 201), ticket);
  await call('POST', root, owner, { ...input, content: 'Nội dung khác cho cùng mã thao tác' }, 409);
  const ticketPath = `${root}/${ticket.id}`;
  await call('GET', ticketPath, counterpart, undefined, 404);
  await call('GET', `/admin${ticketPath}`, owner, undefined, 403);

  const svg = `<svg width="740" height="100" xmlns="http://www.w3.org/2000/svg">
    <rect width="740" height="100" fill="white"/><text x="15" y="28" font-size="17">Staging — Ledger refund: VND 280,000</text>
    <text x="15" y="56" font-size="15">Class: ${requestId}</text>
    <text x="15" y="81" font-size="15">Transaction: ${transactionId}</text></svg>`;
  const evidence = await sharp(Buffer.from(svg)).removeAlpha().png().toBuffer();
  const upload = () => {
    const body = new FormData();
    body.append('file', new Blob([evidence], { type: 'image/png' }), 'staging-ledger-receipt.png');
    return call('POST', `${ticketPath}/evidence?operationId=${fileOperation}`, owner, body, 201);
  };
  const attachment = await upload();
  assert.deepEqual(await upload(), attachment);
  const filePath = `${ticketPath}/evidence/${attachment.id}`;
  await call('GET', filePath, counterpart, undefined, 404);
  for (const [path, session] of [[filePath, owner], [`/admin${filePath}`, admin]]) {
    const download = await call('GET', path, session, undefined, 200);
    assert.equal(createHash('sha256').update(download).digest('hex'), attachment.sha256);
    assert.equal(download.length, attachment.sizeBytes);
  }
  const detail = await call('GET', ticketPath, owner);
  assert.deepEqual(detail.evidence, [attachment]);
  assert.deepEqual(await call('GET', `/admin${ticketPath}`, admin), detail);
  assert.ok((await call('GET', `/admin${root}`, admin)).data.some(item => item.id === ticket.id));
  const after = await financialState();
  assert.deepEqual(after, before);
  console.log(JSON.stringify({ result: 'PASS', environment: 'Local API + Supabase Staging', requestId,
    role, issuedScope: owner.accessScope,
    acceptedAt: ticket.receivedAt, caseId: ticket.id, evidenceId: attachment.id, evidenceSha256: attachment.sha256,
    postedTransactionPreserved: transactionId, ledger: after.ledger, internalCases: after.appeals,
    held: after.held, preSettlementBoundary }));
}

try {
  await verifySupport();
} finally {
  try {
    for (const session of sessions.reverse()) await call('POST', '/auth/logout', session, undefined, 204);
  } finally {
    await app.close();
  }
}
