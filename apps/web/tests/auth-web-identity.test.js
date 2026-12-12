import assert from 'node:assert/strict';
import test from 'node:test';
import * as auth from '../src/features/auth/authV5.js';

test('Web login resolves username, primary email and primary phone distinctly', () => {
  assert.deepEqual(auth.loginIdentityPayload(' GiaSu_01 '), { username: 'GiaSu_01' });
  assert.deepEqual(auth.loginIdentityPayload('name@example.test'), { email: 'name@example.test' });
  assert.deepEqual(auth.loginIdentityPayload('0901234567'), { phone: '+84901234567' });
  assert.throws(() => auth.loginIdentityPayload('bad@'));
  assert.throws(() => auth.identityPayload('GiaSu_01'));
});
