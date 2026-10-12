import test from 'node:test';
import assert from 'node:assert/strict';
import { learnerWalletMetrics } from '../src/features/learner/workspaceMetrics.js';

const referenceDate = new Date(2026, 0, 15);
const record = (type, amount, date) => ({ type, amount, createdAt: date });

test('wallet metrics use historical amounts and local calendar month boundaries', () => {
  const metrics = learnerWalletMetrics([
    record('escrow_hold', -220000, new Date(2026, 0, 1).toISOString()),
    record('escrow_hold', -100000, new Date(2025, 11, 31, 23, 59).toISOString()),
    record('escrow_hold', -300000, new Date(2026, 1, 1).toISOString()),
    record('refund', 110000, new Date(2026, 0, 2).toISOString()),
    record('deposit', 500000, new Date(2025, 7, 1).toISOString()),
    record('deposit', 200000, new Date(2025, 11, 31, 23, 59).toISOString()),
    record('deposit', 700000, new Date(2026, 0, 1).toISOString()),
    record('deposit', 900000, new Date(2025, 6, 31, 23, 59).toISOString()),
    record('deposit', 1000000, new Date(2026, 1, 1).toISOString()),
  ], referenceDate);
  assert.equal(metrics.monthHeld, 220000);
  assert.deepEqual(metrics.depositMonths.map(month => month.amount), [500000, 0, 0, 0, 200000, 700000]);
  assert.equal(metrics.maximumDeposit, 700000);
});

test('empty and malformed records stay zero without invented dates or amounts', () => {
  const metrics = learnerWalletMetrics([
    record('deposit', 500000, 'invalid'),
    record('escrow_hold', -200000, undefined),
    record('deposit', NaN, '2026-01-10'),
    record('deposit', '500000', '2026-01-10'),
    record('deposit', -100000, '2026-01-10'),
    record(undefined, 200000, '2026-01-10'),
  ], referenceDate);
  assert.equal(metrics.monthHeld, 0);
  assert.deepEqual(metrics.depositMonths.map(month => month.amount), [0, 0, 0, 0, 0, 0]);
  assert.equal(metrics.maximumDeposit, 1);
  assert.equal(learnerWalletMetrics([], referenceDate).depositMonths.length, 6);
});
