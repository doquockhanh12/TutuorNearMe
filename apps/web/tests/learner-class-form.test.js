import test from 'node:test';
import assert from 'node:assert/strict';
import { classOperation, fixedClassFee } from '../src/features/learner/learnerClassForm.js';
test('class fee accepts only bounded whole positive per-session amounts', () => {
  assert.equal(fixedClassFee('250000'), 250000);
  for (const value of ['', null, undefined, 'bad', -1, 0, 10.5, Infinity, 100000001]) assert.equal(fixedClassFee(value), null);
});
test('creation operation stays stable for retries and changes with edited payload', () => {
  const first = classOperation(null, { subject: 'Toán', budgetAmount: 250000 }, () => '034b4fc0-f079-4e64-8e11-56c8d6cd3abe');
  assert.equal(classOperation(first, { subject: 'Toán', budgetAmount: 250000 }, () => assert.fail('retry must reuse operation')), first);
  const edited = classOperation(first, { subject: 'Toán', budgetAmount: 300000 }, () => '6d42d9f3-1b81-4b6d-a214-e8ce21e1f5ff');
  assert.notEqual(edited.id, first.id);
  assert.match(edited.id, /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i);
});
