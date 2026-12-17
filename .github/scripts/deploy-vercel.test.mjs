import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deploy, deployStaging, smokeApi } from './deploy-vercel.mjs';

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
  const preview = workflow.slice(workflow.indexOf('\n  staging:'), workflow.indexOf('\n  promotion:'));
  assert.match(preview, /needs: \[full\]/);
  assert.match(preview, /!cancelled\(\) && needs\.full\.result == 'success' && github\.repository_id == '1406280434'/);
  assert.match(preview, /github\.ref == 'refs\/heads\/staging' && github\.event_name == 'push'/);
  assert.match(preview, /if: steps\.head\.outputs\.current == 'true'/);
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

const stagingEnv = { ...env, GITHUB_REF: 'refs/heads/staging' };
const branchHost = 'tutuor-near-me-git-staging-dquockhanh2006-9516.vercel.app';
const preview = { ...result, target: null };
const aliasPath = '/v4/aliases/' + branchHost;
const challenge = () => new Response(
  '<title>Authentication Required</title><a href="https://vercel.com/sso-api?url=example">Vercel Authentication</a>',
  { status: 401, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
);

function stagingMock({ creation = preview, status = preview, alias = {},
  publicResponse = challenge, delays = false } = {}) {
  const calls = [];
  let deploymentReads = 0;
  let aliasReads = 0;
  return {
    calls,
    request: async (url, init) => {
      const u = new URL(url);
      calls.push(u.pathname);
      assert.equal(init.redirect, u.hostname === 'api.vercel.com' ? 'error' : 'manual');
      if (u.hostname === 'api.vercel.com') {
        assert.equal(init.headers.Authorization, 'Bearer unit-only');
        assert.equal(u.searchParams.get('teamId'), 'team_ys2ZLbH29jPjLfBGTDwGouvw');
        if (init.method === 'POST') {
          assert.equal(u.pathname, '/v13/deployments');
          const body = JSON.parse(init.body);
          assert.equal(body.project, preview.projectId);
          assert.equal(Object.hasOwn(body, 'target'), false);
          assert.deepEqual(body.gitSource, { type: 'github', repoId: env.GITHUB_REPOSITORY_ID, ref: 'staging', sha: env.GITHUB_SHA });
          return json(creation);
        }
        if (u.pathname === aliasPath) {
          aliasReads++;
          if (delays && aliasReads === 1) return new Response('', { status: 404 });
          if (delays && aliasReads === 2) return json({ alias: branchHost, projectId: preview.projectId, deploymentId: 'dpl_previous' });
          return json({ alias: branchHost, projectId: preview.projectId, deploymentId: preview.id, ...alias });
        }
        assert.equal(u.pathname, '/v13/deployments/' + preview.id);
        deploymentReads++;
        return json(delays && deploymentReads === 1 ? { ...status, readyState: 'BUILDING' } : status);
      }
      assert.equal(u.hostname, branchHost);
      assert.equal(u.search, '');
      assert.equal(init.method, 'GET');
      assert.equal(init.credentials, 'omit');
      assert.equal(new Headers(init.headers).has('authorization'), false);
      assert.equal(new Headers(init.headers).has('cookie'), false);
      assert.equal(new Headers(init.headers).has('x-vercel-protection-bypass'), false);
      return publicResponse(u.pathname);
    },
  };
}

test('Staging runs only after Full Staging on pushes and checks the latest branch SHA', () => {
  const config = JSON.parse(readFileSync(new URL('../../apps/web/vercel.json', import.meta.url)));
  assert.equal(config.git.deploymentEnabled.main, false);
  assert.equal(config.git.deploymentEnabled.staging, false);
  const workflow = readFileSync(new URL('../workflows/release.yml', import.meta.url), 'utf8');
  const job = workflow.match(/^  staging:\r?\n([\s\S]+?)(?=^  \w+:|(?![\s\S]))/m)?.[1] ?? '';
  assert.match(job, /needs: \[full\]/);
  assert.match(job, /needs\.full\.result == 'success'/);
  assert.match(job, /github\.repository_id == '1406280434'/);
  assert.match(job, /github\.ref == 'refs\/heads\/staging' && github\.event_name == 'push'/);
  assert.match(job, /gh api "repos\/\$GITHUB_REPOSITORY\/git\/ref\/heads\/staging"/);
  assert.match(job, /"\$current" == "\$GITHUB_SHA"/);
  assert.match(job, /if: steps\.head\.outputs\.current == 'true'/);
  assert.match(job, /deploy-vercel\.mjs --staging/);
});

test('Staging rejects a PR, manual run, other branch, fork, invalid SHA or missing token before requesting Vercel', async () => {
  for (const override of [{ GITHUB_EVENT_NAME: 'pull_request' }, { GITHUB_EVENT_NAME: 'workflow_dispatch' },
    { GITHUB_REF: 'refs/heads/main' }, { GITHUB_REPOSITORY_ID: '0' }, { GITHUB_SHA: 'staging' }, { VERCEL_TOKEN: ' ' }]) {
    const mock = stagingMock();
    await assert.rejects(deployStaging({ ...stagingEnv, ...override }, mock.request, noDelay));
    assert.deepEqual(mock.calls, []);
  }
});

test('Staging pins the commit, waits for READY and the exact branch alias, and checks both credential-free challenges', async () => {
  const mock = stagingMock({ delays: true, status: { ...preview, target: 'preview' } });
  await deployStaging(stagingEnv, mock.request, noDelay);
  assert.deepEqual(mock.calls.filter(path => path === '/v13/deployments'), ['/v13/deployments']);
  assert.deepEqual(mock.calls.filter(path => path === aliasPath), Array(4).fill(aliasPath));
  assert.deepEqual(mock.calls.slice(-3), ['/login', '/api/auth/me', aliasPath]);
});

test('Staging rejects production, a different project or commit, and failed builds', async () => {
  for (const wrong of [{ target: 'production' }, { projectId: 'wrong' },
    { meta: { githubCommitSha: 'b'.repeat(40) } }, { readyState: 'ERROR' }, { readyState: 'CANCELED' }]) {
    for (const phase of ['creation', 'status']) {
      const mock = stagingMock({ [phase]: { ...preview, ...wrong } });
      await assert.rejects(deployStaging(stagingEnv, mock.request, noDelay), /Vercel/);
      assert(!mock.calls.includes('/login'));
    }
  }
});


test('Staging can verify a missing create target only through explicit preview metadata in the GET', async () => {
  const valid = stagingMock({ creation: { ...preview, target: undefined } });
  await deployStaging(stagingEnv, valid.request, noDelay);
  for (const target of [undefined, 'production']) {
    const invalid = stagingMock({ creation: { ...preview, target: undefined }, status: { ...preview, target } });
    await assert.rejects(deployStaging(stagingEnv, invalid.request, noDelay), /preview target/);
    assert(!invalid.calls.includes('/login'));
  }
});

function redirectedChallenge(location = 'https://vercel.com/sso-api?url=fixture') {
  return new Response(
    '<title>Protected by Vercel Authentication</title><a href="https://vercel.com/sso-api?url=fixture">Vercel SSO</a>',
    { status: 302, headers: { 'Content-Type': 'text/html', Location: location } },
  );
}

test('Staging accepts the Vercel SSO 302 challenge without following it', async () => {
  const mock = stagingMock({ publicResponse: () => redirectedChallenge() });
  await deployStaging(stagingEnv, mock.request, noDelay);
  assert.deepEqual(mock.calls.slice(-3), ['/login', '/api/auth/me', aliasPath]);
});

test('Staging rejects noncanonical SSO redirect destinations without logging query parameters', async () => {
  for (const location of [
    'https://vercel.com.example.test/sso-api?token=fake-sensitive-value',
    'https://vercel.com@example.test/sso-api?token=fake-sensitive-value',
    'http://vercel.com/sso-api?token=fake-sensitive-value',
    'https://vercel.com/sso-api/other?token=fake-sensitive-value',
    'https://vercel.com/sso-api',
  ]) {
    const mock = stagingMock({ publicResponse: () => redirectedChallenge(location) });
    await assert.rejects(deployStaging(stagingEnv, mock.request, noDelay),
      error => error.message.includes('HTTP 302') && !error.message.includes('fake-sensitive-value'));
  }
});

test('Staging rejects an incorrect alias, project or deployment without probing another target', async () => {
  for (const alias of [{ alias: 'wrong.vercel.app' }, { projectId: 'wrong' },
    { deploymentId: 'dpl_previous' }, { deployment: { id: 'dpl_previous' } }]) {
    const mock = stagingMock({ alias });
    await assert.rejects(deployStaging(stagingEnv, mock.request, noDelay), /alias/);
    assert(!mock.calls.includes('/login'));
  }
});

test('Staging rejects a public login, app-level JSON 401, generic 401 and HTML without Vercel SSO', async () => {
  for (const [path, createResponse] of [
    ['/login', () => new Response('<title>TutorNearMe</title>')],
    ['/api/auth/me', () => Response.json({ statusCode: 401 }, { status: 401 })],
    ['/api/auth/me', () => new Response('<title>Authentication Required</title>', { status: 401, headers: { 'Content-Type': 'text/html' } })],
    ['/login', () => new Response('<title>Authentication Required</title><a href="https://other.example/sso-api">Login</a>', { status: 401, headers: { 'Content-Type': 'text/html' } })],
  ]) {
    const mock = stagingMock({ publicResponse: requested => requested === path ? createResponse() : challenge() });
    await assert.rejects(deployStaging(stagingEnv, mock.request, noDelay),
      error => error.message.includes('did not challenge Staging ' + path));
  }
});
