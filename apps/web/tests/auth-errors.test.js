import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authErrorMessage } from '../src/features/auth/authErrors.js';

test('auth errors never render internal exception text and include a valid support request ID', () => {
  const requestId = '11111111-1111-4111-8111-111111111111';
  const message = authErrorMessage({ status: 503, code: 'AUTH_SESSION_VALIDATION_UNAVAILABLE', requestId, error: 'SELECT secret-canary' });
  assert.match(message, /Không thể xác minh phiên đăng nhập/);
  assert.ok(message.includes(requestId));
  assert.doesNotMatch(message, /SELECT|secret-canary|temporarily/);
});

test('login infrastructure failures identify the failing stage without leaking backend details', () => {
  const lookup = authErrorMessage({ status: 503, code: 'AUTH_ACCOUNT_LOOKUP_UNAVAILABLE' });
  const timeout = authErrorMessage({ status: 503, code: 'AUTH_UPSTREAM_TIMEOUT' });
  assert.match(lookup, /hồ sơ tài khoản/);
  assert.match(timeout, /phản hồi quá chậm/);
  assert.doesNotMatch(lookup, /database|postgres|Prisma|SQL/i);
});

test('password outcomes distinguish no update, confirmed change and uncertainty without unsafe success', () => {
  const error = { status: 503, code: 'AUTH_SESSION_CLEANUP_UNCONFIRMED' };
  assert.match(authErrorMessage({ ...error, data: { passwordUpdate: 'not_started' } }, 'reset'), /chưa được thay đổi/);
  assert.match(authErrorMessage({ ...error, data: { passwordUpdate: 'confirmed' } }, 'reset'), /đã được thay đổi.*chưa thể xác nhận/);
  assert.match(authErrorMessage({ ...error, data: { passwordUpdate: 'unknown' } }, 'reset'), /thử đăng nhập bằng mật khẩu mới/);
  assert.match(authErrorMessage({ status: 0 }, 'reset'), /Chưa thể xác nhận kết quả/);
});

test('recovery send timeout asks the user to check mail without asserting delivery failed', () => {
  assert.match(authErrorMessage({ status: 503, code: 'AUTH_RECOVERY_OUTCOME_UNKNOWN' }, 'forgot'), /Email vẫn có thể được gửi/);
  assert.equal(authErrorMessage({ status: 401, code: 'AUTH_INVALID_CREDENTIALS' }), 'Email hoặc mật khẩu không chính xác.');
  assert.match(authErrorMessage({ status: 401, code: 'AUTH_RECOVERY_LINK_INVALID' }, 'reset'), /hết hạn/);
});