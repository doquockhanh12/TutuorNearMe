/**
 * SDD Approved-Test Integrity Verifier (Repository-Wide SHA-256 + Git Lock).
 *
 * Locks and verifies approved SDD test suites across ALL approved V4 test directories:
 *   1. docs/planning/v4/sdd-gates/*.test.{mjs,js}
 *   2. apps/api/test/v4/*.spec.ts
 *   3. apps/web/tests/v4/*.test.{js,mjs}
 *   4. apps/web/tests/e2e/live-v4-*.spec.js
 *
 * All locked paths in sdd-gates.lock.json are stored as POSIX relative paths from REPO_ROOT
 * so verification works identically across any git worktree or checkout.
 *
 * Usage:
 *   node docs/planning/v4/sdd-gates/verify-sdd-lock.mjs --update-lock
 *   node docs/planning/v4/sdd-gates/verify-sdd-lock.mjs --add apps/api/test/v4/s1-session.v4.spec.ts
 *   node docs/planning/v4/sdd-gates/verify-sdd-lock.mjs
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const GATES_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(GATES_DIR, '../../../..');
const LOCK_PATH = path.join(GATES_DIR, 'sdd-gates.lock.json');

const APPROVED_SCOPE_SPECS = [
  { dir: 'docs/planning/v4/sdd-gates', pattern: /\.(test|spec)\.(mjs|js)$/, label: 'docs/planning/v4/sdd-gates/*.{test,spec}.{mjs,js}' },
  { dir: 'apps/api/test/v4', pattern: /\.(spec|test)\.ts$/, label: 'apps/api/test/v4/*.{spec,test}.ts' },
  { dir: 'apps/web/tests/v4', pattern: /\.(test|spec)\.(js|mjs)$/, label: 'apps/web/tests/v4/*.{test,spec}.{js,mjs}' },
  { dir: 'apps/web/tests/e2e', pattern: /^live-v4-.*\.spec\.js$/, label: 'apps/web/tests/e2e/live-v4-*.spec.js' },
];

function toPosixRel(absPath) {
  return path.relative(REPO_ROOT, absPath).replace(/\\/g, '/');
}

function collectApprovedScopeFiles() {
  const found = [];
  for (const spec of APPROVED_SCOPE_SPECS) {
    const absDir = path.join(REPO_ROOT, spec.dir);
    if (!fs.existsSync(absDir)) continue;
    for (const ent of fs.readdirSync(absDir, { withFileTypes: true })) {
      if (ent.isFile() && spec.pattern.test(ent.name)) {
        found.push(toPosixRel(path.join(absDir, ent.name)));
      }
    }
  }
  return found.sort();
}

function sha256File(relPosixPath) {
  const abs = path.join(REPO_ROOT, relPosixPath);
  return crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
}

function stripComments(code) {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

function checkNoTestSkipOrOnly(relFiles) {
  for (const rel of relFiles) {
    const code = stripComments(fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8'));
    if (/\b(?:test|it|describe)\.(skip|only|todo)\s*\(/.test(code) || /\{\s*(?:skip|only|todo)\s*:/.test(code)) {
      throw new Error(`Forbidden test modifier (.skip/.only/.todo) detected in locked SDD file: ${rel}`);
    }
  }
}

function tryGitCmd(args) {
  try {
    return execFileSync('git', ['-C', REPO_ROOT, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch {
    return null;
  }
}

function writeLockFile(relFiles) {
  checkNoTestSkipOrOnly(relFiles);
  const hashes = {};
  for (const rel of relFiles) {
    hashes[rel] = sha256File(rel);
  }
  const lockObj = {
    version: 'SDD-LOCK-V2',
    lockedAt: new Date().toISOString(),
    baseHeadSha: tryGitCmd(['rev-parse', 'HEAD']) || 'UNAVAILABLE',
    approvedScopes: APPROVED_SCOPE_SPECS.map(s => s.label),
    files: hashes,
  };
  fs.writeFileSync(LOCK_PATH, JSON.stringify(lockObj, null, 2) + '\n', 'utf8');
  console.log(`LOCK UPDATED (${relFiles.length} approved test file(s) in ${toPosixRel(LOCK_PATH)}):`);
  for (const [k, v] of Object.entries(hashes)) {
    console.log(`  ${k}: ${v}`);
  }
}

function main() {
  const args = process.argv.slice(2);
  const updateAll = args.includes('--update-lock');
  const addIdx = args.indexOf('--add');
  const discovered = collectApprovedScopeFiles();

  if (updateAll) {
    if (discovered.length === 0) throw new Error('No SDD test files found in approved scopes.');
    writeLockFile(discovered);
    return;
  }

  if (addIdx !== -1) {
    const targetArg = args[addIdx + 1];
    if (!targetArg) throw new Error('Usage: --add <repo-relative-path>');
    const rel = targetArg.replace(/\\/g, '/').replace(/^\/+/, '');
    const abs = path.join(REPO_ROOT, rel);
    if (!fs.existsSync(abs)) throw new Error(`File not found for --add: ${rel}`);
    const existing = fs.existsSync(LOCK_PATH) ? JSON.parse(fs.readFileSync(LOCK_PATH, 'utf8')).files || {} : {};
    const merged = [...new Set([...Object.keys(existing), rel])].sort();
    writeLockFile(merged);
    return;
  }

  if (!fs.existsSync(LOCK_PATH)) {
    throw new Error(`Missing ${LOCK_PATH}. Run with --update-lock in Pha 1 first.`);
  }
  const lock = JSON.parse(fs.readFileSync(LOCK_PATH, 'utf8'));
  const lockedNames = Object.keys(lock.files || {}).sort();

  const missingFiles = lockedNames.filter(f => !fs.existsSync(path.join(REPO_ROOT, f)));
  const extraFiles = discovered.filter(f => !lockedNames.includes(f));
  if (missingFiles.length || extraFiles.length) {
    throw new Error(
      `Locked test set mismatch across approved SDD scopes.\n  Missing: [${missingFiles.join(', ')}]\n  Unapproved extra: [${extraFiles.join(', ')}]`
    );
  }

  checkNoTestSkipOrOnly(lockedNames);

  const changed = [];
  for (const rel of lockedNames) {
    const actualHash = sha256File(rel);
    if (actualHash !== lock.files[rel]) {
      changed.push(`${rel} (expected ${lock.files[rel].slice(0, 12)}, got ${actualHash.slice(0, 12)})`);
    }
    const tracked = tryGitCmd(['ls-files', '--error-unmatch', rel]);
    if (tracked !== null) {
      const diff = tryGitCmd(['diff', '--', rel]);
      if (diff) changed.push(`${rel} (has uncommitted git diff)`);
    }
  }

  if (changed.length) {
    throw new Error(`LOCK VIOLATION — Approved SDD test files were modified:\n  - ${changed.join('\n  - ')}`);
  }

  console.log(
    `PASS SDD LOCK VERIFIED: ${lockedNames.length} repo-relative approved test file(s) match SHA-256 lock across ${APPROVED_SCOPE_SPECS.length} configured scopes.`
  );
}

main();
