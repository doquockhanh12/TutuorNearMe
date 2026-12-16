import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const repository = fileURLToPath(new URL('../../', import.meta.url));
const web = resolve(repository, 'apps/web');
const tests = resolve(web, 'tests');
const nodeShards = 9;
const originalFinanceProfile = new Set([
  'v4/s4-payout-requests.live.test.mjs',
  'v4/s4-profile-health.test.mjs',
  'v4/s4-wallet-guards.live.test.mjs',
]);
const originalFinanceCases = /disabled profile: sub-VND|S4 profile \[original\]: loopback health|blocks escrow settle and payout request/;
const rewardsFile = 'v4/s4-rewards.live.test.mjs';
const playwrightFiles = [
  'e2e/live-v4-e01.spec.js',
  'e2e/live-v4-e02.spec.js',
  'e2e/live-v4-e03-offer-flow.spec.js',
  'e2e/live-v4-e03.spec.js',
  'e2e/live-v4-e04-post-flow.spec.js',
  'e2e/live-v4-e04.spec.js',
  'e2e/live-v4-security-a11y.spec.js',
  'e2e/local-api-auth-feedback.spec.js',
  'v4/s1-live/auth-web-uid.spec.js',
];

const nodeFiles = readdirSync(tests, { recursive: true }).sort().map(file => file.replaceAll('\\', '/')).filter(file => {
  if (!/\.test\.m?js$/.test(file)) return false;
  const code = readFileSync(resolve(tests, file), 'utf8');
  return file.includes('.live.test.') || file.startsWith('v4/s1-live/') ||
    /from\s+['"][^'"]*(?:s\d+-live\/|s2-learner-direct-fixture\.mjs)/.test(code);
});
assert.equal(nodeFiles.length, 139, 'Live Node inventory changed. Update the staging gate deliberately.');
assert.equal(playwrightFiles.length, 9);
assert(playwrightFiles.every(file => existsSync(resolve(tests, file))), 'A Playwright integration file is missing');

const args = process.argv.slice(2);
assert(/^[0-9]$/.test(args[0] ?? '') && (args.length === 1 || args.length === 2 && args[1] === '--list'),
  'Usage: node .github/scripts/run-live.mjs <0..9> [--list]');
const shard = Number(args[0]);
const isPlaywright = shard === nodeShards;
const rewardsShard = 1;
const otherShards = Array.from({ length: nodeShards }, (_, index) => index).filter(index => index !== rewardsShard);
const regularFiles = nodeFiles.filter(file => file !== rewardsFile);
assert.equal(regularFiles.length, nodeFiles.length - 1, 'The isolated Rewards suite must be in the live inventory');
let files;
if (isPlaywright) files = playwrightFiles;
else if (shard === rewardsShard) files = [rewardsFile];
else files = regularFiles.filter((_, index) => otherShards[index % otherShards.length] === shard);

async function command(command, args, options) {
  const child = spawn(command, args, { stdio: 'inherit', ...options });
  const [status, signal] = await once(child, 'exit');
  if (status !== 0 || signal) throw new Error(`${command} exited (${signal ?? status})`);
}

function localEnvironment() {
  // Only process/runtime paths and CI runtime flags can cross into a live test.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    /^(?:PATH|HOME|SystemRoot|WINDIR|PATHEXT|USERPROFILE|LANG|LC_ALL|TMP|TEMP|TMPDIR|CI|FORCE_COLOR|NO_COLOR|PLAYWRIGHT_BROWSERS_PATH|TNM_S0_PG_BIN|S0_WEB_BROWSER|S2_VIDEO_FFMPEG_DIR)$/i.test(key)));
  return { ...env, TZ: 'Asia/Ho_Chi_Minh', S1_API_DIST: resolve(repository, 'apps/api/dist'),
    S1_WEB_DIST: resolve(web, 'dist'), S0_WEB_DIST: resolve(web, 'dist'),
    TNM_S0_PG_BIN: env.TNM_S0_PG_BIN ?? '/usr/lib/postgresql/17/bin',
    S2_VIDEO_FFMPEG_DIR: env.S2_VIDEO_FFMPEG_DIR ?? '/usr/bin',
    S2_VIDEO_REAL_CODEC: '1',
  };
}

async function prepareGoTrue(env) {
  if (process.platform !== 'linux') {
    throw new Error('Full Staging live shards require Linux, PostgreSQL 17 and local Docker');
  }
  const parent = resolve(realpathSync(repository), 'tmp/s1-auth-portable');
  mkdirSync(parent, { recursive: true });
  assert.equal(realpathSync(parent), parent, 'GoTrue directory cannot point outside the checkout');
  const validate = (directory) => {
    const dir = realpathSync(directory);
    const location = relative(realpathSync(parent), dir);
    assert(location && !isAbsolute(location) && location !== '..' && !location.startsWith('..' + sep),
      'GoTrue must be an owned subdirectory of tmp/s1-auth-portable');
    const binary = join(dir, 'auth');
    const migrations = join(dir, 'migrations');
    assert.equal(realpathSync(binary), binary, 'GoTrue executable must be inside the supplied directory');
    assert.equal(realpathSync(migrations), migrations, 'GoTrue migrations must be inside the supplied directory');
    const scripts = readdirSync(migrations, { withFileTypes: true });
    assert(statSync(binary).isFile() && statSync(migrations).isDirectory() && scripts.some(file => file.name.endsWith('.sql')) &&
      scripts.every(file => file.isFile()), 'GoTrue binary and upstream SQL migrations are required');
    const version = spawnSync(binary, ['version'], { env, encoding: 'utf8', timeout: 5000 });
    assert(version.status === 0 && /\bv2\.197\.0\b/.test(version.stdout + version.stderr),
      'Cannot verify GoTrue build, expected v2.197.0');
    env.S1_AUTH_BINARY = binary;
  };
  if (process.env.TNM_GOTRUE_DIR !== undefined) {
    const supplied = process.env.TNM_GOTRUE_DIR;
    assert(isAbsolute(supplied), 'TNM_GOTRUE_DIR must be an absolute path inside the checkout');
    validate(supplied);
    return undefined;
  }
  const dir = mkdtempSync(join(parent, 'linux-'));
  const name = 'tnm-live-auth-' + randomUUID().slice(0, 8);
  const docker = (...args) => command('docker', ['--host', 'unix:///var/run/docker.sock', ...args], { env });
  let containerCreated = false;
  try {
    await docker('create', '--name', name, '--label', `tnm.web-live=${name}`, '--network=none',
      'public.ecr.aws/supabase/gotrue:v2.197.0');
    containerCreated = true;
    await docker('cp', `${name}:/usr/local/bin/auth`, join(dir, 'auth'));
    await docker('cp', `${name}:/usr/local/etc/auth/migrations`, dir);
    chmodSync(join(dir, 'auth'), 0o700);
    validate(dir);
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  } finally {
    if (containerCreated) {
      try { await docker('rm', name); }
      catch (error) { rmSync(dir, { recursive: true, force: true }); throw error; }
    }
  }
  return dir;
}

const contentTypes = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json' };
function staticWeb(dist) {
  const index = readFileSync(resolve(dist, 'index.html'));
  return createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end();
    const path = new URL(req.url, 'http://127.0.0.1').pathname;
    if (path.startsWith('/api/')) return res.writeHead(404).end();
    const file = resolve(dist, '.' + path);
    if (!file.startsWith(dist + sep) && file !== dist) return res.writeHead(404).end();
    const asset = contentTypes[extname(file)] && existsSync(file);
    return res.writeHead(200, { 'Content-Type': asset ? contentTypes[extname(file)] : 'text/html',
      'Cache-Control': 'no-store' }).end(req.method === 'HEAD' ? undefined : asset ? readFileSync(file) : index);
  });
}

function safePlaywrightSuite(suite) {
  return { title: suite.title, file: suite.file, suites: (suite.suites ?? []).map(safePlaywrightSuite),
    specs: (suite.specs ?? []).map(spec => ({ title: spec.title, file: spec.file, line: spec.line, tests: spec.tests.map(test => ({
      status: test.status, expectedStatus: test.expectedStatus, projectName: test.projectName,
      results: test.results.map(result => ({
        status: result.status,
        duration: result.duration,
        errorLine: result.errorLocation?.line ?? result.error?.location?.line,
      })),
    })) })) };
}

async function playwright(env, output, scratch) {
  const rawReport = join(scratch, 'playwright.json');
  const server = staticWeb(env.S1_WEB_DIST);
  server.listen(47550, '127.0.0.1');
  await once(server, 'listening');
  try {
    try {
      await command(process.execPath, ['node_modules/@playwright/test/cli.js', 'test',
        '--config', 'tests/playwright.live-staging.config.mjs', '--reporter=json',
        '--output', join(scratch, 'playwright-results')], { cwd: web, env: { ...env, PLAYWRIGHT_JSON_OUTPUT_FILE: rawReport } });
    } finally {
      if (existsSync(rawReport)) {
        const { suites, stats, errors = [] } = JSON.parse(readFileSync(rawReport, 'utf8'));
        const report = { suites: suites.map(safePlaywrightSuite),
          errors: errors.map(() => ({ message: 'Playwright reported a suite error' })), stats: { expected: stats.expected,
          skipped: stats.skipped, unexpected: stats.unexpected, flaky: stats.flaky } };
        writeFileSync(output, JSON.stringify(report, null, 2), { flag: 'wx', mode: 0o600 });
        let firstRunFailures = 0;
        const observed = new Set();
        const visit = suite => {
          for (const spec of suite.specs) {
            assert(spec.tests.length > 0, 'Live Playwright spec has no result');
            for (const test of spec.tests) {
              if (test.expectedStatus === 'passed' && test.results.length === 1 && test.results[0].status === 'passed') continue;
              firstRunFailures += 1;
              const result = test.results.at(-1);
              console.error('Live Playwright case ' + (result?.status ?? 'missing') + ': ' +
                spec.file + ':' + (result?.errorLine ?? spec.line) + ' (' + (result?.duration ?? 0) + ' ms)');
            }
            observed.add(spec.file.replaceAll('\\', '/'));
          }
          suite.suites.forEach(visit);
        };
        report.suites.forEach(visit);
        assert.equal(report.errors.length, 0, 'Playwright reported a suite error');
        assert.equal(report.stats.skipped + report.stats.unexpected + report.stats.flaky, 0, 'Every live Playwright case must pass');
        assert.equal(firstRunFailures, 0, 'Live Playwright specs must pass in their first run');
        assert.deepEqual([...observed].sort(), [...playwrightFiles].sort(), 'Live Playwright file coverage is incomplete');
      }
    }
    assert(existsSync(output), 'Missing live Playwright report');
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
}

async function runNodeTests(env) {
  const { reporterArgs } = await import('./node-results.mjs');
  const finance = files.filter(file => file.startsWith('v4/s4-') ||
    readFileSync(resolve(tests, file), 'utf8').includes('s4-e07-fixture.mjs'));
  const groups = [
    { name: 'live', files: files.filter(file => !finance.includes(file)) },
    { name: 'finance policy', files: finance.filter(file => originalFinanceProfile.has(file)),
      namePattern: originalFinanceCases },
    { name: 'finance sandbox', files: finance.filter(file => file !== rewardsFile), simulated: true },
    { name: 'rewards history', files: finance.filter(file => file === rewardsFile), simulated: true,
      clock: true },
  ];
  const errors = [];
  for (const group of groups.filter(group => group.files.length)) {
    const args = ['--test', ...reporterArgs(), '--test-concurrency=1'];
    const groupEnv = { ...env };
    if (group.simulated) {
      groupEnv.TNM_S4_SIMULATED = '1';
      args.push('--import', './tests/v4/s4-profile-hook.mjs');
    }
    if (group.clock) args.push('--import', './tests/v4/s4-rewards-clock-hook.mjs');
    if (group.namePattern) args.push('--test-name-pattern', group.namePattern.source);
    const existingReports = group.namePattern ? new Set(readdirSync(env.TNM_REPORT_DIR)) : undefined;
    const started = performance.now();
    try {
      await command(process.execPath, [...args, ...group.files.map(file => 'tests/' + file)], { cwd: web, env: groupEnv });
      if (existingReports) {
        const observed = readdirSync(env.TNM_REPORT_DIR)
          .filter(file => /^node-[a-f0-9-]+\.jsonl$/.test(file) && !existingReports.has(file))
          .flatMap(file => readFileSync(join(env.TNM_REPORT_DIR, file), 'utf8').trim().split('\n'))
          .filter(Boolean)
          .map(line => JSON.parse(line))
          .filter(row => row.status === 'passed' && group.namePattern.test(row.name))
          .map(row => row.file);
        assert.deepEqual(observed.sort(), group.files.map(file => 'apps/web/tests/' + file).sort(),
          'Each finance policy check must pass once in the original profile');
      }
    } catch (error) {
      errors.push(new Error(group.name + ' failed', { cause: error }));
    } finally {
      console.log(group.name + ': ' + Math.round(performance.now() - started) + ' ms');
    }
  }
  if (errors.length) throw new AggregateError(errors, 'A live Node suite failed');
}

async function main() {
  const output = process.env.TNM_REPORT_DIR;
  assert(output && isAbsolute(output), 'Set TNM_REPORT_DIR to an absolute report directory');
  mkdirSync(output, { recursive: true });
  const env = { ...localEnvironment(), TNM_REPORT_DIR: output };
  assert(existsSync(join(env.S1_API_DIST, 'app.module.js')), 'Build apps/api before running a live shard');
  assert(existsSync(join(env.S1_WEB_DIST, 'index.html')), 'Build apps/web in API mode before running a live shard');
  assert.notEqual(process.getuid?.(), 0, 'Run Full Staging as an unprivileged runner: PostgreSQL initdb rejects root');
  const pgVersion = execFileSync(join(env.TNM_S0_PG_BIN, 'postgres'), ['--version'], { encoding: 'utf8', env });
  assert.match(pgVersion, /^postgres \(PostgreSQL\) 17\./, 'Install PostgreSQL 17 for the live cluster');
  for (const tool of ['initdb', 'pg_ctl']) assert(existsSync(join(env.TNM_S0_PG_BIN, tool)), 'Missing PostgreSQL tool: ' + tool);
  execFileSync('openssl', ['version'], { stdio: 'ignore', env });
  if (files.some(file => /s2-video-(?:final|mutations)\.live/.test(file))) {
    for (const tool of ['ffmpeg', 'ffprobe']) execFileSync(join(env.S2_VIDEO_FFMPEG_DIR, tool), ['-version'], { stdio: 'ignore', env });
  }
  const scratch = mkdtempSync(join(tmpdir(), 'tnm-web-live-'));
  let auth;
  try {
    auth = await prepareGoTrue(env);
    if (files.some(file => /s2-learner-class-status-matrix|s3-tutor-(?:mode-parity|timetable-preview)/.test(file))) {
      const demo = join(scratch, 'demo');
      await command(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--mode', 'demo', '--outDir', demo], { cwd: web, env });
      env.S2_CLASS_MATRIX_DEMO_DIST = demo;
      env.S3_TUTOR_DEMO_DIST = demo;
    }
    console.log(`Live web shard ${shard}: ${files.length} files`);
    if (isPlaywright) await playwright(env, join(output, 'web-live-playwright.json'), scratch);
    else await runNodeTests(env);
  } finally {
    if (auth) rmSync(auth, { recursive: true, force: true });
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (args[1] === '--list') console.log(JSON.stringify({ shard, kind: isPlaywright ? 'playwright' : 'node', files }));
else await main();
