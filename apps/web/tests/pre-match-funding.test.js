import test from 'node:test';
import assert from 'node:assert/strict';
import { createLearnerActions, mapRequest } from '../src/api/learner.js';
import { setSessionCsrf } from '../src/api/client.js';
import { wholeCourseAmount, hasRequestFunding, fundingLabel, financialError } from '../src/api/payments.js';

test('funding and lesson financial errors remain actionable and retain request IDs',()=>{
  for(const code of ['PRE_MATCH_FUNDING_REQUIRED','FUNDING_EXPIRED','TUITION_NOT_FUNDED','INVALID_REQUEST_STATE','REQUEST_ALREADY_MATCHED','LESSON_FUNDING_REQUIRED','DISPUTE_NOT_ALLOWED']){
    const message=financialError({code,status:409,requestId:'trace-id'});
    assert.match(message,/trace-id/);
    assert.doesNotMatch(message,/Chưa xác nhận được kết quả/);
  }
});

test('whole request funding uses exact decimal money and authoritative statuses', () => {
  assert.equal(wholeCourseAmount('9007199254740993', 3), '27021597764222979');
  assert.equal(wholeCourseAmount('bad', 3), null);
  assert.equal(wholeCourseAmount('100000', 0), null);
  const funding = { fundingStatus: 'reserved', amountMinor: '27021597764222979', sessionCount: 3, currency: 'VND' };
  assert.deepEqual(mapRequest({ funding }).funding, funding);
  assert.equal(hasRequestFunding(mapRequest({ funding })), true);
  for (const fundingStatus of ['unfunded', 'refunded', 'expired']) assert.equal(hasRequestFunding({ funding: { fundingStatus } }), false);
  assert.match(fundingLabel({ fundingStatus: 'unfunded' }), /Chưa thanh toán/);
  assert.match(fundingLabel({ fundingStatus: 'refunded' }), /Đã hoàn/);
  assert.match(fundingLabel({ fundingStatus: 'expired' }), /hết hạn/);
});

test('funding requires ownership and explicit consent without making a request', async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = () => { throw new Error('must not call API'); };
  const state = { requests: [{ id: 'request', learnerId: 'learner' }], classPosts: [{ id: 'class', learnerId: 'learner' }], proposals: [] };
  const actions = createLearnerActions({ user: { id: 'learner' }, getState: () => state, refresh: () => assert.fail('must not refresh') });
  try {
    assert.equal((await actions.fundRequest('request')).ok, false);
    assert.equal((await actions.fundRequest('foreign', { paymentConsent: true })).ok, false);
    assert.equal((await actions.selectProposal('application', 'class')).ok, false);
  } finally { globalThis.fetch = previous; }
});

test('creating a direct request never invokes a funding or wallet endpoint', async () => {
  const previous = globalThis.fetch, paths = [];
  setSessionCsrf('test-csrf');
  globalThis.fetch = async (path, options) => {
    paths.push(path);
    assert.deepEqual(JSON.parse(options.body).availabilitySlotIds, ['slot']);
    return new Response(JSON.stringify({ id: 'request', status: 'pending' }), { status: 201 });
  };
  const actions = createLearnerActions({ user: { id: 'learner' }, getState: () => ({}), refresh: async () => {} });
  try {
    assert.equal((await actions.createRequest({ operationId: crypto.randomUUID(), offeringId: 'offering', proposals: [{ id: 'slot' }], formats: ['online'], goal: 'Learn' })).ok, true);
    assert.deepEqual(paths, ['/api/requests']);
  } finally { globalThis.fetch = previous; setSessionCsrf(null); }
});

test('failed funding preserves operation id, reports insufficient balance, and refreshes only after success', async () => {
  const previous = globalThis.fetch, calls = [];
  let refreshes = 0;
  setSessionCsrf('test-csrf');
  globalThis.fetch = async (path, options) => {
    calls.push({ path, body: JSON.parse(options.body) });
    return calls.length === 1
      ? new Response(JSON.stringify({ code: 'INSUFFICIENT_BALANCE', message: 'private database detail' }), { status: 409 })
      : new Response(JSON.stringify({ requestId: 'request', fundingStatus: 'reserved', amountMinor: '300000', sessionCount: 2 }), { status: 200 });
  };
  const actions = createLearnerActions({ user: { id: 'learner' }, getState: () => ({ requests: [{ id: 'request', learnerId: 'learner' }] }), refresh: async () => { refreshes++; } });
  try {
    const failed = await actions.fundRequest('request', { paymentConsent: true });
    assert.equal(failed.ok, false); assert.match(failed.error, /Số dư khả dụng không đủ/); assert.doesNotMatch(failed.error, /database/);
    assert.equal(refreshes, 0);
    const success = await actions.fundRequest('request', { paymentConsent: true });
    assert.equal(success.fundingStatus, 'reserved'); assert.equal(refreshes, 1);
    assert.equal(calls[0].path, '/api/requests/request/fund');
    assert.deepEqual(calls[0].body, calls[1].body);
    assert.match(calls[0].body.operationId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    assert.deepEqual(Object.keys(calls[0].body), ['operationId']);
  } finally { globalThis.fetch = previous; setSessionCsrf(null); }
});

test('application acceptance sends explicit consent and one operation id across retries', async () => {
  const previous = globalThis.fetch, bodies = [];
  setSessionCsrf('test-csrf');
  globalThis.fetch = async (path, options) => {
    assert.equal(path, '/api/classes/class/applications/application/accept');
    bodies.push(JSON.parse(options.body));
    return new Response(JSON.stringify(bodies.length === 1 ? { code: 'INSUFFICIENT_BALANCE' } : { id: 'request' }), { status: bodies.length === 1 ? 409 : 200 });
  };
  const actions = createLearnerActions({ user: { id: 'learner' }, getState: () => ({ classPosts: [{ id: 'class', learnerId: 'learner' }] }), refresh: async () => {} });
  try {
    assert.equal((await actions.selectProposal('application', 'class', { paymentConsent: true })).ok, false);
    assert.equal((await actions.selectProposal('application', 'class', { paymentConsent: true })).ok, true);
    assert.deepEqual(bodies[0], bodies[1]); assert.equal(bodies[0].paymentConsent, true);
  } finally { globalThis.fetch = previous; setSessionCsrf(null); }
});
