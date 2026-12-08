import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { apiClient, clearApiSession, setSessionCsrf } from '../../src/api/client.js';
import { apiPage } from '../../src/api/page.js';
import { financialMoney } from '../../src/api/payments.js';
import { tutorMoney, tutorTransactionLabel } from '../../src/api/tutor.js';
import { authErrorMessage } from '../../src/features/auth/authErrors.js';

const originalFetch = globalThis.fetch;
const response = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json' },
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  clearApiSession();
});

test('CORE-01 distinguishes missing money, a recorded zero and an exact VND string', () => {
  const precise = '9007199254740993';
  assert.equal(financialMoney(null), 'Chưa có dữ liệu');
  assert.equal(financialMoney('0'), '0 đ');
  assert.equal(financialMoney(precise), '9.007.199.254.740.993 đ');
  assert.equal(tutorMoney(null), 'Chưa có học phí');
  assert.equal(tutorMoney(undefined), 'Chưa có học phí');
  assert.equal(tutorMoney('0'), '0 đ');
  assert.equal(tutorMoney(precise), '9.007.199.254.740.993 đ');
});

test('CORE-01 preserves known ledger labels and gives a new type a neutral label', () => {
  assert.equal(tutorTransactionLabel('refund'), 'Hoàn tiền');
  assert.equal(tutorTransactionLabel('future_ledger_type'), 'Giao dịch sổ cái');
});

test('CORE-01 CORE-05 distinguish a valid empty API page from an incomplete response', async () => {
  const meta = { page: 1, limit: 20, total: 0, totalPages: 0 };
  const path = '/api/notifications';
  globalThis.fetch = async () => response({ data: [], meta });
  assert.deepEqual(await apiPage(path), { ok: true, status: 200, source: 'API', data: [], meta, summary: undefined });
  for (const payload of [null, {}, { data: null }, { data: {} }]) {
    globalThis.fetch = async () => response(payload);
    const result = await apiPage(path);
    assert.equal(result.ok, false);
    assert.equal(result.status, 502);
    assert.equal(result.code, 'INVALID_RESPONSE');
    assert.equal(result.data, undefined);
  }
});

test('CORE-05 preserves HTTP error status and presents a safe Auth action', async () => {
  const requestId = '22582d6d-04e9-4fa5-aad2-11d86a09ecb3';
  const privateMessage = 'synthetic provider exception';
  const cases = [
    [400, 'INVALID_INPUT', /kiểm tra lại dữ liệu/i],
    [401, 'AUTH_SESSION_INVALID', /đăng nhập lại/i],
    [403, 'FORBIDDEN', /tải lại trang/i],
    [404, 'NOT_FOUND', /thử lại sau/i],
    [409, 'AUTH_OPERATION_CONFLICT', /tải lại/i],
    [413, 'PAYLOAD_TOO_LARGE', /thử lại sau/i],
    [415, 'UNSUPPORTED_MEDIA_TYPE', /thử lại sau/i],
    [422, 'VALIDATION_FAILED', /thử lại sau/i],
    [429, 'RATE_LIMITED', /đợi.*thử lại/i],
    [500, 'INTERNAL_ERROR', /mã yêu cầu/i],
  ];
  for (const [status, code, action] of cases) {
    globalThis.fetch = async () => response({ code, message: privateMessage, requestId }, status);
    const result = await apiClient('/api/auth/csrf', { refresh: false });
    assert.equal(result.ok, false);
    assert.equal(result.status, status);
    assert.equal(result.code, code);
    assert.equal(result.requestId, requestId);
    const display = authErrorMessage(result, 'session');
    assert.match(display, action);
    assert.doesNotMatch(display, /synthetic provider exception|INVALID_INPUT|INTERNAL_ERROR/);
  }
});

test('CORE-05 passes AbortSignal to a pending read and consumes no successful result after cancellation', async () => {
  const controller = new AbortController();
  globalThis.fetch = (_, { signal }) => new Promise((_, reject) => {
    assert.equal(signal, controller.signal);
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
  const request = apiClient('/api/notifications', { signal: controller.signal, refresh: false });
  controller.abort();
  assert.equal((await request).ok, false);
});

test('CORE-02 waits for a confirmed response after the first write reached the server but lost its reply', async () => {
  setSessionCsrf('synthetic-session-nonce');
  const receipt = { state: 'updated', id: 'dd635002-d240-430c-b077-7dcda29086c4' };
  const operation = { operationId: '80152680-9ac8-433a-9c0e-c90550291db6', kind: 'email', value: 'secondary@example.test' };
  const recorded = new Map();
  const requests = [];
  globalThis.fetch = async (path, options) => {
    assert.equal(path, '/api/auth/contacts');
    assert.equal(options.method, 'POST');
    const sent = JSON.parse(options.body);
    requests.push(sent);
    if (!recorded.has(sent.operationId)) {
      recorded.set(sent.operationId, receipt);
      throw new Error('Synthetic response lost after commit');
    }
    return response(recorded.get(sent.operationId));
  };
  const submit = () => apiClient('/api/auth/contacts', { method: 'POST', body: operation });
  const unknown = await submit();
  assert.deepEqual({ ok: unknown.ok, status: unknown.status, code: unknown.code },
    { ok: false, status: 0, code: 'NETWORK_ERROR' });
  assert.equal(requests.length, 1);
  const confirmed = await submit();
  assert.equal(confirmed.ok, true);
  assert.deepEqual(confirmed.data, receipt);
  assert.deepEqual(requests, [operation, operation]);
  assert.equal(recorded.size, 1);
});
