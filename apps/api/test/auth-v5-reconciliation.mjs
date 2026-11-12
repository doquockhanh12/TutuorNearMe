// Read-only comparison gate for the migration window, before test accounts or
// new business transactions are created. This does not prove Auth V5 works.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const digest = /^[0-9a-f]{64}$/;
function validate(snapshot) {
  if (
    !snapshot ||
    snapshot.schemaVersion !== 1 ||
    !snapshot.accounts ||
    !snapshot.ledger ||
    !Array.isArray(snapshot.foreignKeys) ||
    !Number.isSafeInteger(snapshot.auditCount) ||
    snapshot.auditCount < 0
  )
    throw Error('Invalid Auth migration snapshot');
  for (const value of [
    snapshot.accounts.count,
    snapshot.accounts.authUidCount,
    snapshot.accounts.missingAuthOwner,
    snapshot.ledger.transactions,
    snapshot.ledger.entries,
    snapshot.ledger.unbalancedPosted,
  ])
    if (!Number.isSafeInteger(value) || value < 0)
      throw Error('Invalid Auth migration snapshot');
  for (const value of [
    snapshot.accounts.mappingDigest,
    snapshot.ledger.entriesDigest,
    snapshot.lessonOwnershipDigest,
    snapshot.identityOwnershipDigest,
  ])
    if (typeof value !== 'string' || !digest.test(value))
      throw Error('Invalid Auth migration digest');
  const seen = new Set();
  for (const fk of snapshot.foreignKeys) {
    if (
      !fk ||
      !['schema_name', 'table_name', 'constraint_name', 'definition'].every(
        (k) => typeof fk[k] === 'string' && fk[k].length > 0,
      ) ||
      typeof fk.validated !== 'boolean'
    )
      throw Error('Invalid Auth migration foreign key');
    const key = JSON.stringify([
      fk.schema_name,
      fk.table_name,
      fk.constraint_name,
    ]);
    if (seen.has(key)) throw Error('Duplicate Auth migration foreign key');
    seen.add(key);
  }
}

export function compareAuthSnapshots(before, after) {
  validate(before);
  validate(after);
  const checks = [];
  const check = (name, pass) =>
    checks.push({ name, result: pass ? 'PASS' : 'FAIL' });
  check(
    'existing_account_count_unchanged',
    before.accounts.count === after.accounts.count,
  );
  check(
    'existing_identity_mapping_unchanged',
    before.accounts.mappingDigest === after.accounts.mappingDigest,
  );
  check(
    'auth_uid_count_unchanged',
    before.accounts.authUidCount === after.accounts.authUidCount,
  );
  check('no_orphan_accounts', after.accounts.missingAuthOwner === 0);
  check(
    'ledger_transactions_unchanged',
    before.ledger.transactions === after.ledger.transactions,
  );
  check(
    'ledger_entries_unchanged',
    before.ledger.entries === after.ledger.entries &&
      before.ledger.entriesDigest === after.ledger.entriesDigest,
  );
  check('ledger_balanced', after.ledger.unbalancedPosted === 0);
  check(
    'lesson_ownership_unchanged',
    before.lessonOwnershipDigest === after.lessonOwnershipDigest,
  );
  check(
    'identity_proof_ownership_unchanged',
    before.identityOwnershipDigest === after.identityOwnershipDigest,
  );
  check('audit_not_removed', after.auditCount >= before.auditCount);
  const key = (fk) =>
    JSON.stringify([fk.schema_name, fk.table_name, fk.constraint_name]);
  const next = new Map(after.foreignKeys.map((fk) => [key(fk), fk]));
  check(
    'existing_account_foreign_keys_preserved',
    before.foreignKeys.every((fk) => {
      const current = next.get(key(fk));
      return (
        current?.definition === fk.definition &&
        (!fk.validated || current.validated)
      );
    }),
  );
  return {
    result: checks.every((c) => c.result === 'PASS') ? 'PASS' : 'FAIL',
    scope: 'migration_integrity_only',
    checks,
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    if (process.argv.length !== 4)
      throw Error(
        'Usage: node test/auth-v5-reconciliation.mjs before.json after.json',
      );
    const result = compareAuthSnapshots(
      JSON.parse(fs.readFileSync(process.argv[2], 'utf8')),
      JSON.parse(fs.readFileSync(process.argv[3], 'utf8')),
    );
    console.log(JSON.stringify(result, null, 2));
    if (result.result !== 'PASS') process.exitCode = 1;
  } catch {
    console.error(
      'Auth migration reconciliation could not be confirmed; validate both snapshot files.',
    );
    process.exitCode = 1;
  }
}
