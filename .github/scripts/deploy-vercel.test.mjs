import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deploy, smokeApi } from './deploy-vercel.mjs';

const env = {
  GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/main', GITHUB_REPOSITORY_ID: '1406280434',
  GITHUB_SHA: 'a'.repeat(40), VERCEL_TOKEN: 'unit-only',
};
const result = {
  id: 'dpl_123', projectId: 'prj_HHptqmS2gpFpCXQBo9hr9blpVa1m', target: 'production',
  meta: { githubCommitSha: env.GITHUB_SHA }, readyState: 'READY',
};
const noDelay = async () => {};
const json = body => Response.json(body);
const publicPaths = ['/api/catalog/disciplines', '/api/catalog/education-levels', '/api/auth/csrf', '/api/auth/me'];
function apiResponse(path) {
  const headers = { 'Cache-Control': 'private, no-store' };
  switch (path) {
    case '/api/catalog/disciplines':
    case '/api/catalog/education-levels':
      return Response.json([{ id: 1 }], { headers });
    case '/api/auth/csrf':
      return Response.json({ csrfToken: 'test-only' }, {
        headers: { ...headers, 'Set-Cookie': 'csrf=test-only; HttpOnly; Secure; SameSite=Lax' },
      });
    case '/api/auth/me':
      return Response.json({ statusCode: 401 }, { status: 401, headers });
    default: throw Error('Unexpected API request');
  }
}

test('main requires verified staging results and live preflight before Vercel deploy', () => {
  const config = JSON.parse(readFileSync(new URL('../../apps/web/vercel.json', import.meta.url)));
  assert.equal(config.git.deploymentEnabled.main, false);
  const workflow = readFileSync(new URL('../workflows/release.yml', import.meta.url), 'utf8');
  assert.match(workflow, /production:\s+name:[^\n]+\s+needs: \[differences\]/);
  assert.match(workflow, /full:\s+name: Full Staging\s+needs: \[api, web, browser, integration, cloud, extended, report\]/);
  assert.match(workflow, /run: node \.github\/scripts\/release-gate\.mjs/);
  assert.match(workflow, /await smokeApi\(\)/);
  assert.match(workflow, /run: node \S*verify-sdd-lock\.mjs/);
  assert.match(workflow, /run: node \S*verify-backend\.mjs /);
  for (const group of ['contracts', 'web', 'browser']) {
    assert.match(workflow, new RegExp('run: node \\S*test-web\\.mjs ' + group + '\\s'));
  }
  assert.match(workflow, /if: steps\.head\.outputs\.current == 'true'/);
});

test('no deployment on a PR, fork, other branch, missing secret or invalid SHA', async () => {
  let calls = 0;
  for (const override of [{ GITHUB_EVENT_NAME: 'pull_request' }, { GITHUB_REF: 'refs/heads/rebuildallsrouce' },
    { GITHUB_REPOSITORY_ID: '0' }, { GITHUB_SHA: 'main' }, { VERCEL_TOKEN: '' }]) {
    await assert.rejects(deploy({ ...env, ...override }, () => calls++));
  }
  assert.equal(calls, 0);
});

test('one production POST pins the tested SHA and public checks never receive the token', async () => {
  const calls = [];
  await deploy(env, async (url, init) => {
    const u = new URL(url);
    calls.push(u.pathname);
    assert.equal(init.redirect, 'error');
    if (u.hostname === 'api.vercel.com') {
      assert.equal(init.headers.Authorization, 'Bearer unit-only');
      assert.equal(u.searchParams.get('teamId'), 'team_ys2ZLbH29jPjLfBGTDwGouvw');
      if (init.method === 'POST') {
        const body = JSON.parse(init.body);
        assert.equal(body.project, result.projectId);
        assert.equal(body.target, 'production');
        assert.deepEqual(body.gitSource, { type: 'github', repoId: env.GITHUB_REPOSITORY_ID, ref: 'main', sha: env.GITHUB_SHA });
        return json({ ...result, readyState: 'BUILDING' });
      }
      return json(result);
    }
    assert.equal(u.hostname, 'tutuor-near-me.vercel.app');
    assert.equal(init.headers.Authorization, undefined);
    if (u.pathname.startsWith('/api/')) {
      assert.equal(init.method, 'GET');
      assert.equal(new Headers(init.headers).has('cookie'), false);
      return apiResponse(u.pathname);
    }
    return new Response(u.pathname === '/' ? '<div id="root"></div>' : env.GITHUB_SHA);
  }, noDelay);
  assert.deepEqual(calls, ['/v13/deployments', '/v13/deployments/dpl_123', '/release.txt', '/', ...publicPaths]);
});

const privateHeaders = { 'Cache-Control': 'private, no-store' };
for (const [name, path, response] of [
  ['SPA fallback', publicPaths[0], new Response('<div id="root"></div>')],
  ['stopped backend', publicPaths[0], new Response('', { status: 502 })],
  ['empty catalog', publicPaths[1], Response.json([], { headers: privateHeaders })],
  ['missing cookie attributes', publicPaths[2], Response.json({ csrfToken:'secret-test-value' },
    { headers: { ...privateHeaders, 'Set-Cookie': 'csrf=secret-test-value; HttpOnly' } })],
  ['invalid token', publicPaths[2], Response.json({ csrfToken:'' },
    { headers: { ...privateHeaders, 'Set-Cookie': 'csrf=test; Secure; HttpOnly' } })],
  ['anonymous profile', publicPaths[3], Response.json({ id:'secret-test-value' }, { headers:privateHeaders })],
  ['cacheable response', publicPaths[3], Response.json({ statusCode:401 }, { status:401 })],
]) {
  test('smoke rejects ' + name + ' without printing the response', async () => {
    await assert.rejects(smokeApi(async url => {
      const requested = new URL(url).pathname;
      return requested === path ? response : apiResponse(requested);
    }), error => error.message.includes('failed for ' + path) && !error.message.includes('secret-test-value'));
  });
}

test('wrong commit, wrong target, failed builds, and HTTP errors fail the release', async () => {
  for (const override of [{ meta: { githubCommitSha: 'b'.repeat(40) } }, { target: 'preview' },
    { projectId: 'other' }, { readyState: 'ERROR' }, { readyState: 'CANCELED' }]) {
    await assert.rejects(deploy(env, async () => json({ ...result, ...override }), noDelay), /Vercel/);
  }
  await assert.rejects(deploy(env, async () => new Response('denied', { status: 403 }), noDelay), /403/);
});

test('a stale release or missing app shell cannot pass the production check', async () => {
  for (const version of ['previous', env.GITHUB_SHA]) {
    await assert.rejects(deploy(env, async url => {
      if (new URL(url).hostname === 'api.vercel.com') return json(result);
      return new Response(url.includes('/release.txt') ? version : 'empty');
    }, noDelay), /Timed out/);
  }
});
