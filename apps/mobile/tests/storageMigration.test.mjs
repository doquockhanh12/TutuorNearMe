import test from 'node:test';
import assert from 'node:assert/strict';
import { DOMAIN_STORAGE_KEY, restoreDemoState } from '../src/shared/webSsotBridge.js';
import { buildRealLegacyDomainSnapshot } from '../src/store/legacySnapshot.js';

function createMemStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
  };
}

function sumLedger(ledger = []) {
  return ledger.reduce((sum, tx) => sum + Number(tx?.amount || 0), 0);
}

test('Clean storage boot produces valid symmetric SSOT wallets without legacy residue', () => {
  const state = restoreDemoState(createMemStorage());
  assert.ok(Object.keys(state.wallets || {}).length >= 2);
  for (const [accountId, wallet] of Object.entries(state.wallets)) {
    const expected = sumLedger(wallet.ledger);
    assert.equal(
      Number(wallet.availableBalance || 0),
      expected,
      `Clean wallet ${accountId} availableBalance must equal sum(ledger)`,
    );
  }
});

test('Real Prior-Version Legacy Snapshot (tx-t-001/tx-t-002 + runtime txs) upgrades cleanly to v2', () => {
  const legacy = buildRealLegacyDomainSnapshot();
  const storage = createMemStorage({
    [DOMAIN_STORAGE_KEY]: JSON.stringify(legacy),
  });
  const migrated = restoreDemoState(storage);

  const tutorWallet = migrated.wallets['demo-tutor'];
  const learnerWallet = migrated.wallets['demo-learner'];
  assert.ok(tutorWallet && learnerWallet);
  assert.ok(
    tutorWallet.walletSeedVersion >= 2,
    `Expected tutor walletSeedVersion >= 2, got ${tutorWallet.walletSeedVersion}`,
  );
  assert.ok(
    tutorWallet.ledger.some((tx) => tx.id === 'tx-runtime-user-01'),
    'Runtime tutor transaction must be preserved across migration',
  );
  assert.ok(
    learnerWallet.ledger.some((tx) => tx.id === 'tx-runtime-l-01'),
    'Runtime learner transaction must be preserved across migration',
  );

  // Confirm zero duplicate ledger IDs in migrated wallet
  const tutorIds = tutorWallet.ledger.map((tx) => tx.id);
  assert.equal(new Set(tutorIds).size, tutorIds.length, 'Migrated tutor ledger IDs must be unique');

  // Confirm Gate 8 arithmetic parity holds post-migration
  for (const [accountId, wallet] of Object.entries(migrated.wallets)) {
    assert.equal(
      Number(wallet.availableBalance || 0),
      sumLedger(wallet.ledger),
      `Migrated wallet ${accountId} availableBalance must match sum(ledger)`,
    );
  }
});
