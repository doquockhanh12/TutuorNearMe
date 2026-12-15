#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const LOCAL_HOST = '127.0.0.1';
const REPO_URL = new URL('../../', import.meta.url);
const REPO_ROOT = fileURLToPath(REPO_URL);
const DEFAULT_PG_BIN = join(REPO_ROOT, 'tmp', 's0-postgres', 'pg-17.12', 'pgsql', 'bin');
const DEFAULT_AUTH_BIN = join(REPO_ROOT, 'tmp', 's1-auth-portable', 'auth-v2.197.0.exe');

const USAGE = [
  'Usage: node tools/local/preview-desktop.mjs [--check | --help]',
  '',
  'Starts a disposable loopback-only TutorNearMe desktop stack (temporary Postgres 17,',
  'portable GoTrue auth, real Nest API dist, prebuilt API-mode Vite dist) with',
  'ephemeral synthetic learner and tutor accounts only.',
  '',
  'Options:',
  '  --check   Non-interactive mode: exercises real browser login + role picker',
  '            for learner and tutor via existing helpers, prints NO secrets, and stops.',
  '  --help    Show this message.',
  '',
  'Optional env overrides (same as S1/S0 harness):',
  '  S1_WEB_DIST, S1_API_DIST, S1_AUTH_BINARY, TNM_S0_PG_BIN',
].join('\n');

function parseArgs(argv) {
  let check = false;
  let help = false;
  for (const arg of argv) {
    if (arg === '--check') check = true;
    else if (arg === '--help' || arg === '-h') help = true;
    else throw new Error(`Unknown argument: ${arg}\n\n${USAGE}`);
  }
  return { check, help };
}

function assertPrerequisites() {
  const webDist = resolve(REPO_ROOT, process.env.S1_WEB_DIST || 'apps/web/dist');
  const apiDist = resolve(REPO_ROOT, process.env.S1_API_DIST || 'apps/api/dist');
  const pgBinDir = process.env.TNM_S0_PG_BIN ? resolve(process.env.TNM_S0_PG_BIN) : DEFAULT_PG_BIN;
  const authBinary = process.env.S1_AUTH_BINARY ? resolve(REPO_ROOT, process.env.S1_AUTH_BINARY) : DEFAULT_AUTH_BIN;
  const pgBinary = join(pgBinDir, process.platform === 'win32' ? 'postgres.exe' : 'postgres');

  assert.ok(fs.existsSync(join(webDist, 'index.html')), `Missing prebuilt web dist: ${join(webDist, 'index.html')}`);
  assert.ok(fs.existsSync(join(apiDist, 'app.module.js')), `Missing prebuilt API dist: ${join(apiDist, 'app.module.js')}`);
  assert.ok(fs.existsSync(join(apiDist, 'auth', 'account-password.js')), `Missing prebuilt API auth module in ${apiDist}`);
  assert.ok(fs.existsSync(pgBinary), `Missing portable PostgreSQL 17 binary: ${pgBinary}`);
  assert.ok(fs.existsSync(authBinary), `Missing portable GoTrue binary: ${authBinary}`);

  return { authBinary };
}

function redactSecrets(value, secrets) {
  let text = String(value ?? '');
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length > 0) {
      text = text.replaceAll(secret, '[redacted]');
    }
  }
  return text
    .replace(/postgres(?:ql)?:\/\/[^\s"'\\]+/gu, '[local-db-url]')
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/gu, '[redacted-jwt]')
    .replace(/S2-Fixture-[0-9a-f]+/giu, '[redacted-password]')
    .replace(/s2-[0-9a-f-]+@example\.test/giu, '[redacted-email]');
}

function loadChromium() {
  const webRequire = createRequire(new URL('apps/web/package.json', REPO_URL));
  const playwrightTestEntry = webRequire.resolve('@playwright/test');
  const playwrightRequire = createRequire(playwrightTestEntry);
  const { chromium } = playwrightRequire('playwright');
  return chromium;
}

async function verifyRoleFlow(browser, origin, signIn, account, role, targetPath) {
  const context = await browser.newContext({
    baseURL: origin,
    timezoneId: 'Asia/Ho_Chi_Minh',
  });
  try {
    const page = await context.newPage();
    const headers = await signIn(page, account, role, targetPath);
    assert.equal(headers['X-Account-Id'], account.id, `Expected authenticated ${role} account context`);
    assert.ok(headers['X-Account-Context'], `Expected non-empty ${role} session context`);
    const meResponse = await page.request.get('/api/auth/me');
    assert.equal(meResponse.status(), 200, `Expected 200 from /api/auth/me for ${role}`);
    const session = await meResponse.json();
    assert.equal(session.user?.role, role, `Expected ordinary role ${role} after role picker`);
    return { role, path: targetPath, authenticated: true };
  } finally {
    await context.close();
  }
}

function waitForInteractiveStop() {
  return new Promise(resolveStop => {
    let settled = false;
    const rl = createInterface({ input: process.stdin });
    const done = reason => {
      if (settled) return;
      settled = true;
      process.off('SIGINT', onSigInt);
      process.off('SIGTERM', onSigTerm);
      rl.close();
      resolveStop(reason);
    };
    const onSigInt = () => done('SIGINT');
    const onSigTerm = () => done('SIGTERM');
    process.once('SIGINT', onSigInt);
    process.once('SIGTERM', onSigTerm);
    rl.once('line', () => done('Enter'));
    rl.once('SIGINT', onSigInt);
    rl.once('close', () => done('EOF'));
  });
}

async function main() {
  const secrets = [];
  let runtime = null;
  let browser = null;
  let interrupted = false;
  let stopPromise = null;

  const onEarlyInterrupt = () => { interrupted = true; };

  const shutdown = async () => {
    if (browser) {
      const activeBrowser = browser;
      browser = null;
      await activeBrowser.close().catch(() => {});
    }
    if (runtime) {
      stopPromise ??= runtime.stop();
      await stopPromise;
    }
  };

  try {
    const { check, help } = parseArgs(process.argv.slice(2));
    if (help) {
      process.stdout.write(`${USAGE}\n`);
      return;
    }

    if (!check && (!process.stdout.isTTY || !process.stdin.isTTY)) {
      throw new Error(
        'Interactive preview requires a TTY so disposable credentials are never printed to redirected logs. '
        + 'Run in an interactive terminal or pass --check for non-interactive verification.',
      );
    }

    const { authBinary } = assertPrerequisites();
    const [
      { startLiveBackend },
      { startPortableAuthProfile },
      { seedAccount, seedPolicies, signIn },
    ] = await Promise.all([
      import('../../apps/web/tests/v4/s1-live/harness.mjs'),
      import('../../apps/web/tests/v4/s1-live/gotrue-profile.mjs'),
      import('../../apps/web/tests/v4/s2-live/marketplace-fixture.mjs'),
    ]);

    process.once('SIGINT', onEarlyInterrupt);
    process.once('SIGTERM', onEarlyInterrupt);

    runtime = await startLiveBackend(startPortableAuthProfile, authBinary);
    const { origin, profile } = runtime;
    secrets.push(profile.publishableKey, profile.serviceRoleKey, profile.runtimeDatabaseUrl, profile.otp);

    const parsedOrigin = new URL(origin);
    assert.equal(parsedOrigin.hostname, LOCAL_HOST, 'Preview must bind only to 127.0.0.1');
    assert.ok(parsedOrigin.port, 'Preview must bind an ephemeral loopback port');

    await seedPolicies(profile.operator);
    const learner = await seedAccount(profile.operator, 'learner', 'Local Preview Learner', '201');
    const tutor = await seedAccount(profile.operator, 'tutor', 'Local Preview Tutor', '202');
    secrets.push(learner.email, learner.password, learner.id, tutor.email, tutor.password, tutor.id, tutor.tutorId);

    if (interrupted) return;

    if (check) {
      const chromium = loadChromium();
      browser = await chromium.launch({ headless: true, handleSIGINT: false, handleSIGTERM: false });
      const learnerResult = await verifyRoleFlow(browser, origin, signIn, learner, 'learner', '/learner/search');
      const tutorResult = await verifyRoleFlow(browser, origin, signIn, tutor, 'tutor', '/tutor/dashboard');
      await browser.close();
      browser = null;

      process.stdout.write(`${JSON.stringify({
        ok: true,
        mode: 'check',
        loopbackOnly: true,
        checks: { learner: learnerResult, tutor: tutorResult },
      }, null, 2)}\n`);
      return;
    }

    process.off('SIGINT', onEarlyInterrupt);
    process.off('SIGTERM', onEarlyInterrupt);

    if (process.stdout.isTTY && process.stdin.isTTY) {
      process.stdout.write([
        'TutorNearMe local desktop preview (DISPOSABLE — isolated 127.0.0.1 only)',
        'No .env loaded, no production services, no log files, no credentials written to disk.',
        'Temporary PostgreSQL/Auth data is cleaned up on exit; the running API stops.',
        'The prebuilt API and web dist directories remain on disk unchanged.',
        '',
        `URL:          ${origin}`,
        `Login:        ${origin}/login`,
        'Role picker:  shown after login (/auth/select-role, ordinary learner/tutor roles only)',
        '',
        'Disposable synthetic accounts (this session only):',
        `  Learner -> email: ${learner.email} | password: ${learner.password}`,
        `  Tutor   -> email: ${tutor.email} | password: ${tutor.password}`,
        '',
        'Press Enter or Ctrl+C to stop and destroy the temporary database.',
        '',
      ].join('\n'));
    }

    await waitForInteractiveStop();
    if (process.stdout.isTTY) {
      process.stdout.write('Stopping disposable local preview and cleaning temporary database...\n');
    }
  } catch (error) {
    process.stderr.write(`${redactSecrets(error instanceof Error ? error.message : error, secrets)}\n`);
    process.exitCode = 1;
  } finally {
    process.off('SIGINT', onEarlyInterrupt);
    process.off('SIGTERM', onEarlyInterrupt);
    await shutdown();
  }
}

await main();
