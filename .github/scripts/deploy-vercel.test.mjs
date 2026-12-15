import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deploy } from './deploy-vercel.mjs';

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

test('main uses the release job after both test jobs, with no parallel Vercel Git deploy', () => {
  const config = JSON.parse(readFileSync(new URL('../../apps/web/vercel.json', import.meta.url)));
  assert.equal(config.git.deploymentEnabled.main, false);
  const workflow = readFileSync(new URL('../workflows/release.yml', import.meta.url), 'utf8');
  assert.match(workflow, /production:\s+name:[^\n]+\s+needs: \[api, web\]/);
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
    return new Response(u.pathname === '/' ? '<div id="root"></div>' : env.GITHUB_SHA);
  }, noDelay);
  assert.deepEqual(calls, ['/v13/deployments', '/v13/deployments/dpl_123', '/release.txt', '/']);
});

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
