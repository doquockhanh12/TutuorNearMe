import test from 'node:test';
import assert from 'node:assert/strict';
import { clearApiSession } from '../src/api/client.js';
import { createAppeal, loadAppeals } from '../src/api/appeals.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const originalFetch = globalThis.fetch;
test.afterEach(() => { globalThis.fetch = originalFetch; clearApiSession(); });

test('loads participant appeals and eligible issues from the API with no demo fallback', async () => {
  const paths = [];
  globalThis.fetch = async path => {
    paths.push(path);
    if (path === '/api/appeals?limit=50') return json({ data: [{ id: 'appeal-1', issueId: 'issue-1', reason: 'other', content: 'Review this incident.', status: 'pending' }], meta: { page: 1, limit: 50, hasMore: false } });
    if (path === '/api/appeals/issues?limit=50') return json({ data: [{ id: 'issue-2', code: 'ISSUE-2', category: 'conduct' }], meta: { page: 1, limit: 50, hasMore: false } });
    return json({ message: 'No endpoint' }, 404);
  };
  const result = await loadAppeals();
  assert.equal(result.ok, true);
  assert.equal(result.appeals[0].id, 'appeal-1');
  assert.equal(result.issues[0].title, 'ISSUE-2 · conduct');
  assert.deepEqual(paths, ['/api/appeals?limit=50', '/api/appeals/issues?limit=50']);
});

test('reports API failures rather than substituting local appeals', async () => {
  globalThis.fetch = async () => json({ message: 'Appeals unavailable' }, 503);
  assert.deepEqual(await loadAppeals(), { ok: false, error: 'Appeals unavailable' });
});

test('submits only link metadata and uses the authenticated API mutation path', async () => {
  const calls = [];
  globalThis.fetch = async (path, options = {}) => {
    calls.push({ path, options });
    if (path === '/api/auth/csrf/session') return json({ csrfToken: 'csrf-test' });
    return json({ id: 'appeal-1', status: 'pending' });
  };
  const result = await createAppeal({ issueId: 'issue-1', reason: 'other', content: 'A sufficiently long explanation.', truthful: true,
    evidence: [{ kind: 'link', url: 'https://evidence.example/source', description: 'Source.' },
      { kind: 'file', data: 'data:image/png;base64,private', description: 'Not supported in API mode.' }] });
  assert.equal(result.ok, true);
  assert.equal(calls[1].path, '/api/appeals');
  assert.equal(calls[1].options.headers['X-CSRF-Token'], 'csrf-test');
  const body = JSON.parse(calls[1].options.body);
  assert.equal(body.issueId, 'issue-1');
  assert.deepEqual(body.evidence, [{ url: 'https://evidence.example/source', description: 'Source.' }]);
  assert.equal(Object.hasOwn(body, 'data'), false);
});
