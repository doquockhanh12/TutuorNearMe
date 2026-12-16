import { reporterArgs } from './node-results.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../apps/web/', import.meta.url));
const groups = { web: [], contracts: [], browser: [], live: [] };
const viteServers = new Set();
const oauthRedirects = new Set();
const mode = process.argv[2];
if (!['web', 'contracts', 'browser'].includes(mode)) throw Error('Expected web, contracts or browser');

// Only the isolated jobs below may run on an untrusted pull request.
// The live profiles require their own database, users and backend.
for (const entry of readdirSync(resolve(root, 'tests'), { recursive: true }).sort()) {
  const file = entry.replaceAll('\\', '/');
  if (!/\.test\.m?js$/.test(file)) continue;
  const path = 'tests/' + file;
  const code = readFileSync(resolve(root, path), 'utf8');
  if (file.includes('.live.test.') || file.startsWith('v4/s1-live/') ||
      /from\s+['"][^'"]*(?:s\d+-live\/|s2-learner-direct-fixture\.mjs)/.test(code)) {
    groups.live.push(path);
    continue;
  }
  if (/from\s+['"](?:@playwright\/test|playwright|.*s0-browser-fixture\.js)['"]/.test(code)) {
    groups.browser.push(path);
    if (code.includes('oauth-fixture.example.test')) oauthRedirects.add(path);
    else if (/\b(?:build|createServer)\s*\(/.test(code)) viteServers.add(path);
  } else if (/S1_API_DIST|\/api\/package\.json/.test(code)) {
    groups.contracts.push(path);
  } else {
    groups.web.push(path);
  }
}
console.log('Web test files by environment', Object.fromEntries(Object.entries(groups).map(([k,v]) => [k, v.length])));
const files = groups[mode];
if (!files.length) throw Error('No files discovered for ' + mode);
console.log('Running', mode, files.length, 'files');
// Avoid competing builds and cache invalidation between Vite servers in one checkout.
async function run(batch, concurrency) {
  if (!batch.length) return;
  const child = spawn(process.execPath, ['--test', ...reporterArgs(), '--test-concurrency=' + concurrency, ...batch], {
    cwd: root, stdio: 'inherit', env: { ...process.env, S1_API_DIST: resolve(root, '../api/dist') },
  });
  const [code] = await once(child, 'exit');
  if (code !== 0) process.exitCode = code ?? 1;
}
await run(files.filter(path => viteServers.has(path)), 1);
await run(files.filter(path => !viteServers.has(path) && !oauthRedirects.has(path)), 2);

// Chromium can follow the simulated OAuth 302 outside Playwright's route handler.
// Serve only the built callback document on the fixture origin, never a real API.
if (mode === 'browser' && oauthRedirects.size) {
  const index = readFileSync(resolve(root, 'dist/index.html'));
  const callback = createServer((req, res) => {
    if (req.method !== 'GET' || req.url.split('?')[0] !== '/auth/callback') {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(index);
  });
  callback.listen(47550, '127.0.0.1');
  await once(callback, 'listening');
  try {
    await run([...oauthRedirects], 1);
  } finally {
    callback.close();
  }
}
