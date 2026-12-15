import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, isAbsolute, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const repository = fileURLToPath(new URL('../../', import.meta.url));
const web = resolve(repository, 'apps/web');
const tests = resolve(web, 'tests');
const nodeShards = 9;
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
const files = isPlaywright ? playwrightFiles : nodeFiles.filter((_, index) => index % nodeShards === shard);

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
    S2_VIDEO_REAL_CODEC: '1', TNM_S4_SIMULATED: '1',
  };
}

async function prepareGoTrue(env) {
  if (process.platform !== 'linux') {
    throw new Error('Full Staging live shards require Linux, PostgreSQL 17 and local Docker');
  }
  const parent = resolve(repository, 'tmp/s1-auth-portable');
  mkdirSync(parent, { recursive: true });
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
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  } finally {
    if (containerCreated) await docker('rm', name);
  }
  env.S1_AUTH_BINARY = join(dir, 'auth');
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
    specs: (suite.specs ?? []).map(spec => ({ title: spec.title, file: spec.file, tests: spec.tests.map(test => ({
      status: test.status, expectedStatus: test.expectedStatus, results: test.results.map(result => ({ status: result.status })),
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
        const { suites, stats } = JSON.parse(readFileSync(rawReport, 'utf8'));
        const report = { suites: suites.map(safePlaywrightSuite), stats: { expected: stats.expected,
          skipped: stats.skipped, unexpected: stats.unexpected, flaky: stats.flaky } };
        writeFileSync(output, JSON.stringify(report, null, 2), { flag: 'wx', mode: 0o600 });
        assert.equal(report.stats.skipped + report.stats.unexpected + report.stats.flaky, 0, 'Every live Playwright case must pass');
        const observed = new Set();
        const visit = suite => {
          for (const spec of suite.specs) {
            assert(spec.tests.length > 0 && spec.tests.every(test => test.expectedStatus === 'passed' &&
              test.results.length === 1 && test.results[0].status === 'passed'), 'Live Playwright spec did not pass in its first run');
            observed.add(spec.file.replaceAll('\\', '/'));
          }
          suite.suites.forEach(visit);
        };
        report.suites.forEach(visit);
        assert.deepEqual([...observed].sort(), [...playwrightFiles].sort(), 'Live Playwright file coverage is incomplete');
      }
    }
    assert(existsSync(output), 'Missing live Playwright report');
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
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
    else {
      const { reporterArgs } = await import('./node-results.mjs');
      // A few tests build with Vite and bind fixed fixture origins in one worktree.
      await command(process.execPath, ['--test', ...reporterArgs(), '--test-concurrency=1',
        ...files.map(file => 'tests/' + file)], { cwd: web, env });
    }
  } finally {
    if (auth) rmSync(auth, { recursive: true, force: true });
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (args[1] === '--list') console.log(JSON.stringify({ shard, kind: isPlaywright ? 'playwright' : 'node', files }));
else await main();
