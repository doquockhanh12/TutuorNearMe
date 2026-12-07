/**
 * SDD / Spec-Driven Contract & Transport Gate for Slice S0 (LOCKED TEST-FIRST SPECIFICATION)
 *
 * Worktree-safe: Mọi đường dẫn được resolve động từ import.meta.url (không hardcode ổ đĩa).
 * Integrity: Khóa SHA-256 theo đường dẫn tương đối tại docs/planning/v4/sdd-gates/sdd-gates.lock.json.
 *
 * Lưu ý phạm vi C-14:
 * - Part B của file này kiểm tầng Transport (apiClient/mode.js — không rơi về Demo tại client helper).
 * - Hành vi trên màn hình UI (DOM không rơi về canonicalDemoData khi API lỗi 500) được chứng minh bằng Playwright UI ở TE-E10-03 & playwright.api.config.js.
 *
 * Pha 2 (Implementer) được phép sửa: apps/api/src, apps/web/src, docs/api/openapi.json,
 * apps/api/test/export-openapi.mjs và apps/web/playwright.api.config.js.
 * TUYỆT ĐỐI CẤM sửa file trong docs/planning/v4/sdd-gates/ hay bất kỳ test nào trong sdd-gates.lock.json.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const GATES_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(GATES_DIR, '../../../..');
const requireFromApi = createRequire(path.join(REPO, 'apps/api/package.json'));
const ts = requireFromApi('typescript');

const MANIFEST_PATH = path.join(REPO, 'docs/planning/v4/integration-manifest.json');
const OPENAPI_PATH = path.join(REPO, 'docs/api/openapi.json');
const REGISTRY_PATH = path.join(REPO, 'apps/web/src/api/apiRegistry.js');
const PW_API_CFG_PATH = path.join(REPO, 'apps/web/playwright.api.config.js');
const WEB_API_DIR = path.join(REPO, 'apps/web/src/api');
const MODE_PATH = path.join(WEB_API_DIR, 'mode.js');
const CLIENT_PATH = path.join(WEB_API_DIR, 'client.js');

const INTENTIONALLY_RETIRED_KEYS = new Set([
  'GET /api/tutors/me/availability',
  'PUT /api/tutors/me/availability',
]);

function normalizePath(rawPath) {
  let p = String(rawPath || '').split('?')[0].trim()
    .replace(/\$\{[^}]+\}/g, ':param')
    .replace(/\{([^}]+)\}/g, ':param')
    .replace(/:[^/]+/g, ':param')
    .replace(/\/+/g, '/');
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  return p;
}

function normalizeKey(method, rawPath) {
  return `${String(method || '').toUpperCase()} ${normalizePath(rawPath)}`;
}

function loadOpenApiKeys() {
  const oa = JSON.parse(fs.readFileSync(OPENAPI_PATH, 'utf8'));
  const keys = new Set();
  for (const [ep, methods] of Object.entries(oa.paths || {})) {
    for (const m of Object.keys(methods)) {
      if (['get', 'post', 'put', 'patch', 'delete', 'options', 'head'].includes(m.toLowerCase())) {
        keys.add(normalizeKey(m, ep));
      }
    }
  }
  return keys;
}

function extractDirectApiPairs(file, code) {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  const pairs = [];

  function visit(node) {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const name = node.expression.text;
      const [endpoint, options] = node.arguments;
      if ((name === 'apiClient' || name === 'apiPage') && endpoint &&
          (ts.isStringLiteralLike(endpoint) || ts.isTemplateExpression(endpoint))) {
        const rawPath = ts.isTemplateExpression(endpoint) ? endpoint.getText(source).slice(1, -1) : endpoint.text;
        const staticPath = rawPath.startsWith('/api/') && rawPath !== '/api/' &&
          !rawPath.includes('${path}') && !rawPath.includes('..') && !rawPath.includes('%2e') &&
          !/['"`\s]/.test(rawPath);

        if (staticPath && (name === 'apiPage' || !options || ts.isObjectLiteralExpression(options))) {
          const methodProperty = name === 'apiClient' ? options?.properties?.findLast(
            property => ts.isPropertyAssignment(property) && property.name.text === 'method',
          ) : undefined;
          const method = methodProperty?.initializer;
          const choices = method && ts.isConditionalExpression(method) ? [method.whenTrue, method.whenFalse] : [method];
          for (const choice of choices) {
            if (choice && !ts.isStringLiteralLike(choice)) continue;
            pairs.push({ file, method: choice?.text.toUpperCase() ?? 'GET', path: normalizePath(rawPath) });
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(source);
  return pairs;
}

/** Extracts METHOD + PATH pairs from the registry, static client calls and paymentMutation. */
function extractWebApiMethodPathPairs() {
  const pairs = [];

  // 1. Parse apiRegistry.js object entries
  const regSrc = fs.readFileSync(REGISTRY_PATH, 'utf8');
  for (const m of regSrc.matchAll(/\{\s*feature:[^}]*endpoint:\s*'([^']+)',\s*method:\s*'([^']+)',\s*status:\s*'([^']+)'/g)) {
    const [, endpoint, method, status] = m;
    if (status === 'RETIRED' || status === 'BLOCKED') continue;
    pairs.push({ file: 'apiRegistry.js', method: method.toUpperCase(), path: normalizePath(endpoint) });
  }

  // 2. Parse direct calls with a static path in apps/web/src/api/*.js.
  for (const fname of fs.readdirSync(WEB_API_DIR).sort()) {
    if (!fname.endsWith('.js') || fname === 'apiRegistry.js') continue;
    const txt = fs.readFileSync(path.join(WEB_API_DIR, fname), 'utf8');

    pairs.push(...extractDirectApiPairs(fname, txt));

    // paymentMutation('subpath', input) -> POST /api/subpath
    for (const pm of txt.matchAll(/\bpaymentMutation\s*\(\s*['`"]([^'`"\s]+)['`"]/g)) {
      if (pm[1] === 'path') continue;
      pairs.push({ file: fname, method: 'POST', path: normalizePath('/api/' + pm[1]) });
    }
  }
  return pairs;
}

// ============================================================================
// PART A — STATIC CONTRACT & SCOPE GATES (S0)
// ============================================================================

test('[S0 / Static / C-01] SSOT manifest completeness, E07/E11 slice splits (S4 vs S5 vs S6), Cross-Cutting & Legacy allocation', () => {
  const m = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  assert.equal(m.apis.length, 306);
  assert.equal(m.apis.filter(a => a.mountedInCodebase).length, 300);
  assert.equal(m.meta.extraMountedNotInV3.length, 0);
  assert.equal(m.flows.length, 33);
  for (const flow of m.flows) {
    const cases = m.flowTestCases.filter(item => item.flow === flow.code);
    assert.ok([1, 2, 3, 4].every(i => cases.some(item => item.testId === `TF-${flow.code}-0${i}`)),
      `Missing base flow cases for ${flow.code}`);
    assert.deepEqual(cases.map(item => item.testId), flow.testCaseIds, `Manifest drift for ${flow.code}`);
  }
  assert.equal(m.e2eSuites.length, 12);
  assert.equal(m.e2eTestCases.length, 48);
  assert.equal(m.crossCuttingTests.length, 16);
  assert.equal(m.apis.filter(a => a.scopeClass === 'OUT_OF_WEB_NATIVE_KYC').length, 15);
  assert.equal(m.e2eTestCases.find(e => e.testId === 'TE-E07-03')?.slice, 'S5');
  for (const id of ['TE-E07-01', 'TE-E07-02', 'TE-E07-04', 'TE-E11-04']) {
    assert.equal(m.e2eTestCases.find(e => e.testId === id)?.slice, 'S4', `${id} must be in S4`);
  }
  for (const id of ['TE-E11-01', 'TE-E11-02', 'TE-E11-03']) {
    assert.equal(m.e2eTestCases.find(e => e.testId === id)?.slice, 'S6', `${id} must be in S6`);
  }
  for (const s of m.slices) {
    assert.ok(s.legacyWebCount > 0, `Slice ${s.id} missing Legacy Web regression baseline`);
  }
});

test('[S0 / Static / C-02 / C-13] OpenAPI spec docs/api/openapi.json must cover 100% mounted WEB_CORE_V1 APIs (266/266)', () => {
  const m = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const oaKeys = loadOpenApiKeys();
  const missing = m.apis
    .filter(a => a.scopeClass === 'WEB_CORE_V1' && !oaKeys.has(a.normalizedKey))
    .map(a => `${a.id} ${a.method} ${a.path}`);
  assert.equal(
    missing.length,
    0,
    `docs/api/openapi.json still misses ${missing.length} WEB_CORE_V1 endpoints (first 10): ${missing.slice(0, 10).join('; ')}`
  );
});

test('[S0 / Static / C-02] Zero stale unmounted routes in docs/api/openapi.json (API-214, API-215, API-303)', () => {
  const m = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const oaKeys = loadOpenApiKeys();
  const stale = m.apis
    .filter(a => !a.mountedInCodebase && oaKeys.has(a.normalizedKey))
    .map(a => `${a.id} ${a.method} ${a.path}`);
  assert.equal(stale.length, 0, `Unmounted endpoints still present in docs/api/openapi.json: ${stale.join(', ')}`);
});

test('[S0 / C-13] HTTP method belongs to the current call and ignores methods in its body', () => {
  const pairs = extractDirectApiPairs('fixture.js', [
    'apiClient(`/api/classes/${encodeURIComponent(id)}`); apiClient("/api/classes", { method: "POST" });',
    'apiClient("/api/profile", { body: { method: "DELETE" }, cache: "no-store" });',
    'apiClient("/api/bookmark", { method: hasSaved(id) ? "PUT" : "DELETE" });',
    'apiClient("/api/late", { /* ' + 'a'.repeat(260) + ' */ "method": "PATCH" });',
    'apiPage("/api/list", { method: "POST" });',
  ].join('\n'));

  assert.deepEqual(pairs.map(pair => normalizeKey(pair.method, pair.path)), [
    'GET /api/classes/:param',
    'POST /api/classes',
    'GET /api/profile',
    'PUT /api/bookmark',
    'DELETE /api/bookmark',
    'PATCH /api/late',
    'GET /api/list',
  ]);
});

test('[S0 / Static / C-13] Exact METHOD + PATH parity across apps/web/src/api/*.js vs OpenAPI & registry checks (API-306 + POST class reports)', () => {
  const oaKeys = loadOpenApiKeys();
  const pairs = extractWebApiMethodPathPairs();
  assert.ok(pairs.length > 50, `Expected >50 extracted Web METHOD+PATH calls, got ${pairs.length}`);

  const missing = [];
  const seen = new Set();
  for (const { file, method, path: p } of pairs) {
    const key = normalizeKey(method, p);
    if (INTENTIONALLY_RETIRED_KEYS.has(key) || seen.has(`${file}:${key}`)) continue;
    seen.add(`${file}:${key}`);
    if (!oaKeys.has(key)) missing.push(`${file} -> ${key}`);
  }
  assert.equal(
    missing.length,
    0,
    `Web src/api/*.js calls ${missing.length} METHOD+PATH pairs missing from openapi.json (first 10): ${missing.slice(0, 10).join('; ')}`
  );

  const regSrc = fs.readFileSync(REGISTRY_PATH, 'utf8');
  assert.equal(/endpoint:\s*'\/api\/charity-fund\/balance'/.test(regSrc), true, 'Missing API-306 (/api/charity-fund/balance) in apiRegistry.js');
  assert.equal(
    /Báo cáo vi phạm bài đăng lớp'[\s\S]{0,160}status:\s*'BLOCKED'/.test(regSrc),
    false,
    'apiRegistry.js falsely marks class-post report as BLOCKED although POST /api/classes/:classId/reports exists'
  );
});

test('[S0 / Static / C-14] apps/web/playwright.api.config.js must reference only existing e2e spec files on disk', () => {
  const cfgSrc = fs.readFileSync(PW_API_CFG_PATH, 'utf8');
  const specs = [...cfgSrc.matchAll(/'([^']+\.spec\.js)'/g)].map(x => x[1]);
  assert.ok(specs.length > 0, 'No specs listed in playwright.api.config.js');
  const missing = specs.filter(f => !fs.existsSync(path.join(REPO, 'apps/web/tests/e2e', f)));
  assert.equal(missing.length, 0, `Missing Playwright API spec files on disk: ${missing.join(', ')}`);
});

test('[S0 / Static / DEFER / C-08] LiveDomainContext must not call /api/conversations & AdminApiWorkspace must not mask 404/501 via setDetail(row)', () => {
  const liveDomainSrc = fs.readFileSync(path.join(REPO, 'apps/web/src/features/domain/LiveDomainContext.jsx'), 'utf8');
  assert.equal(
    /\/api\/conversations/.test(liveDomainSrc),
    false,
    'LiveDomainContext.jsx still calls /api/conversations which is DEFER V2 in V4 plan'
  );

  const adminSrc = fs.readFileSync(path.join(REPO, 'apps/web/src/features/admin/AdminApiWorkspace.jsx'), 'utf8');
  assert.equal(
    /\[\s*404\s*,\s*501\s*\]\.includes\(\s*r\.status\s*\)[\s\S]{0,80}setDetail\(\s*row\s*\)/.test(adminSrc),
    false,
    'AdminApiWorkspace.jsx swallows 404/501 backend errors by falling back to setDetail(row)'
  );
});

test('[S0 / Static / C-05] Zero opaque dynamic /api/${path} wrappers across the 4 flagged Web files', () => {
  const checks = [
    { file: 'apps/web/src/api/payments.js', pattern: /`\/api\/\$\{path\}`/ },
    { file: 'apps/web/src/api/tutor.js', pattern: /`\/api\/\$\{path\}`/ },
    { file: 'apps/web/src/features/domain/LiveDomainContext.jsx', pattern: /`\/api\/\$\{path\}`/ },
    { file: 'apps/web/src/features/admin/AdminApiWorkspace.jsx', pattern: /`\/api\/admin\/\$\{path\}/ },
  ];
  const violations = checks
    .filter(c => c.pattern.test(fs.readFileSync(path.join(REPO, c.file), 'utf8')))
    .map(c => c.file);
  assert.equal(violations.length, 0, `Opaque dynamic /api/\${path} expressions still exist in: ${violations.join(', ')}`);
});

// ============================================================================
// PART B — TRANSPORT-LEVEL RUNTIME BEHAVIORAL CHECKS (C-14 Client Helper)
// Note: Screen-level UI Zero-Demo-Fallback (DOM rendering) requires Playwright E2E (TE-E10-03).
// ============================================================================

test('[S0 / Transport / C-14] Runtime DATA_MODE defaults to API, rejects traversal/external URLs, and preserves X-Request-Id', async () => {
  const { DATA_MODE, isApiMode } = await import(pathToFileURL(MODE_PATH).href);
  const { apiClient, clearApiSession } = await import(pathToFileURL(CLIENT_PATH).href);

  assert.equal(DATA_MODE, 'API');
  assert.equal(isApiMode(), true);

  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = () => { throw new Error('network must not be reached on invalid URL'); };
    for (const bad of ['https://evil.example/api/me', '//evil.example/api/me', '/api/../admin', '/api/%2e%2e/admin', '/api/\\evil']) {
      const res = await apiClient(bad);
      assert.equal(res.ok, false);
      assert.equal(res.code, 'INVALID_API_URL');
    }

    const reqId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    globalThis.fetch = async () => new Response('gateway unavailable', { status: 503, headers: { 'X-Request-Id': reqId } });
    const out = await apiClient('/api/health');
    assert.equal(out.ok, false);
    assert.equal(out.status, 503);
    assert.equal(out.requestId, reqId);
  } finally {
    globalThis.fetch = originalFetch;
    clearApiSession();
  }
});

test('[S0 / Transport / C-14] Runtime Zero-Demo-Fallback in apiClient: HTTP 500 & network outage return ok:false error (never DEMO fallback)', async () => {
  const { apiClient, clearApiSession } = await import(pathToFileURL(CLIENT_PATH).href);
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(
      JSON.stringify({ statusCode: 500, error: 'Internal Server Error', code: 'INTERNAL_FAILURE', message: 'DB failure', requestId: 'req-500' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
    const err500 = await apiClient('/api/classes');
    assert.equal(err500.ok, false);
    assert.equal(err500.status, 500);
    assert.equal(err500.code, 'INTERNAL_FAILURE');
    assert.equal(err500.requestId, 'req-500');
    assert.notEqual(err500.source, 'DEMO');

    globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
    const netErr = await apiClient('/api/wallet/me');
    assert.equal(netErr.ok, false);
    assert.equal(netErr.status, 0);
    assert.equal(netErr.code, 'NETWORK_ERROR');
    assert.notEqual(netErr.source, 'DEMO');
  } finally {
    globalThis.fetch = originalFetch;
    clearApiSession();
  }
});
