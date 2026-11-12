import { describe, it, expect } from 'vitest';
import { compareAuthSnapshots } from '../../test/auth-v5-reconciliation.mjs';

const snapshot = () => ({
  schemaVersion: 1,
  accounts: {
    count: 9,
    authUidCount: 9,
    missingAuthOwner: 0,
    mappingDigest: 'a'.repeat(64),
  },
  ledger: {
    transactions: 2,
    entries: 4,
    entriesDigest: 'b'.repeat(64),
    unbalancedPosted: 0,
  },
  lessonOwnershipDigest: 'c'.repeat(64),
  identityOwnershipDigest: 'd'.repeat(64),
  auditCount: 10,
  foreignKeys: [
    {
      schema_name: 'public',
      table_name: 'lessons',
      constraint_name: 'lessons_learner',
      definition: 'FOREIGN KEY (learner_id) REFERENCES users(id)',
      validated: true,
    },
  ],
});
describe('Auth V5 migration data-integrity comparison', () => {
  it('accepts unchanged ownership/history and additional audit rows', () => {
    const before = snapshot(),
      after = snapshot();
    after.auditCount++;
    expect(compareAuthSnapshots(before, after).result).toBe('PASS');
  });
  for (const field of [
    'mappingDigest',
    'missingAuthOwner',
    'count',
    'authUidCount',
  ] as const)
    it(`rejects changed account invariant ${field}`, () => {
      const before = snapshot(),
        after = snapshot();
      if (field === 'mappingDigest') after.accounts[field] = 'f'.repeat(64);
      else after.accounts[field]++;
      expect(compareAuthSnapshots(before, after).result).toBe('FAIL');
    });
  it('rejects changed ledger content even when entry counts are unchanged', () => {
    const a = snapshot();
    a.ledger.entriesDigest = 'e'.repeat(64);
    expect(compareAuthSnapshots(snapshot(), a).result).toBe('FAIL');
  });
  it('rejects an unbalanced posted transaction', () => {
    const a = snapshot();
    a.ledger.unbalancedPosted = 1;
    expect(compareAuthSnapshots(snapshot(), a).result).toBe('FAIL');
  });
  it('rejects lesson or identity ownership changes', () => {
    for (const field of [
      'lessonOwnershipDigest',
      'identityOwnershipDigest',
    ] as const) {
      const a = snapshot();
      a[field] = 'e'.repeat(64);
      expect(compareAuthSnapshots(snapshot(), a).result).toBe('FAIL');
    }
  });
  it('does not allow loss of the original foreign keys or audit', () => {
    const a = snapshot();
    a.foreignKeys = [];
    a.auditCount--;
    expect(compareAuthSnapshots(snapshot(), a).result).toBe('FAIL');
  });
  it('accepts additional grant/account foreign keys without replacing the old ownership edge', () => {
    const a = snapshot();
    a.foreignKeys.push({
      ...a.foreignKeys[0],
      table_name: 'login_grants',
      constraint_name: 'login_grants_account',
    });
    expect(compareAuthSnapshots(snapshot(), a).result).toBe('PASS');
  });
  it('rejects changing a foreign key to an identity owner or marking it unvalidated', () => {
    for (const variant of ['definition', 'validated']) {
      const a = snapshot();
      if (variant === 'definition')
        a.foreignKeys[0].definition =
          'FOREIGN KEY (learner_id) REFERENCES auth.users(id)';
      else a.foreignKeys[0].validated = false;
      expect(compareAuthSnapshots(snapshot(), a).result).toBe('FAIL');
    }
  });
  it('fails closed on incomplete or duplicate input without exposing its contents', () => {
    expect(() =>
      compareAuthSnapshots({ password: 'do-not-echo' }, snapshot()),
    ).toThrow('Invalid Auth migration snapshot');
    const a = snapshot();
    a.foreignKeys.push(a.foreignKeys[0]);
    expect(() => compareAuthSnapshots(snapshot(), a)).toThrow(
      'Duplicate Auth migration foreign key',
    );
  });
});
