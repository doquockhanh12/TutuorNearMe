import { setTimeout as delay } from 'node:timers/promises';

const team = 'team_ys2ZLbH29jPjLfBGTDwGouvw';
const project = 'prj_HHptqmS2gpFpCXQBo9hr9blpVa1m';
const repoId = '1406280434';
const origin = 'https://tutuor-near-me.vercel.app';
const api = 'https://api.vercel.com/v13/deployments';

// Public, read-only requests with no deployment credentials and no cookie jar.
export async function smokeApi(request = fetch) {
  for (const [path, expected] of [
    ['/api/catalog/disciplines', 200],
    ['/api/catalog/education-levels', 200],
    ['/api/auth/csrf', 200],
    ['/api/auth/me', 401],
  ]) {
    const res = await request(origin + path, {
      method: 'GET', redirect: 'error', signal: AbortSignal.timeout(15_000),
      headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
    });
    const fail = reason => { throw new Error(`Production smoke check failed for ${path} (${reason})`); };
    if (res.status !== expected) fail('HTTP ' + res.status);
    if (!/^application\/json\b/i.test(res.headers.get('content-type') ?? '')) fail('expected JSON');
    if (!/\bno-store\b/i.test(res.headers.get('cache-control') ?? '')) fail('cache policy');
    const data = await res.json().catch(() => null);
    if (!data || typeof data !== 'object') fail('invalid JSON');
    if (path.startsWith('/api/catalog/') && (!Array.isArray(data) || !data.length)) fail('empty catalog');
    if (path === '/api/auth/me' && data.statusCode !== 401) fail('unexpected auth response');
    if (path === '/api/auth/csrf') {
      const safe = res.headers.getSetCookie().some(cookie =>
        /;\s*secure(?:;|$)/i.test(cookie) && /;\s*httponly(?:;|$)/i.test(cookie));
      if (!safe || typeof data.csrfToken !== 'string' || !data.csrfToken.trim()) fail('CSRF bootstrap');
    }
    console.log('Verified GET %s (HTTP %d)', path, res.status);
  }
}

// No dependency installation or project build has access to the deployment token.
export async function deploy(env, request = fetch, wait = delay) {
  const { GITHUB_SHA: sha, VERCEL_TOKEN: token } = env;
  if (!/^[a-f0-9]{40}$/.test(sha) || env.GITHUB_REPOSITORY_ID !== repoId ||
      env.GITHUB_REF !== 'refs/heads/main' || !['push', 'workflow_dispatch'].includes(env.GITHUB_EVENT_NAME)) {
    throw new Error('Unexpected repository, commit or event');
  }
  if (!token?.trim()) throw new Error('Configure VERCEL_TOKEN in GitHub Actions secrets');

  async function vercel(path, payload) {
    const response = await request(api + path + '?teamId=' + team, {
      method: payload ? 'POST' : 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
      headers: { Authorization: 'Bearer ' + token.trim(), 'Content-Type': 'application/json' },
      body: payload ? JSON.stringify(payload) : undefined,
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const code = result.error?.code;
      throw new Error('Vercel returned HTTP ' + response.status +
        (/^[a-z0-9_-]{1,60}$/i.test(code ?? '') ? ' (' + code + ')' : ''));
    }
    if (result.target !== 'production' || (result.projectId ?? result.project?.id) !== project ||
        (result.gitSource?.sha ?? result.meta?.githubCommitSha) !== sha) {
      throw new Error('Vercel returned a different project, target or commit');
    }
    return result;
  }

  const created = await vercel('', {
    name: 'tutuor-near-me',
    project,
    target: 'production',
    gitSource: { type: 'github', repoId, ref: 'main', sha },
    projectSettings: { rootDirectory: 'apps/web', framework: 'vite' },
  });
  if (!/^dpl_[A-Za-z0-9]+$/.test(created.id)) throw new Error('Invalid Vercel deployment ID');
  console.log('Checking deployment %s for %s', created.id, sha);
  let state = created.readyState ?? created.state;
  for (let attempt = 0; attempt < 55; attempt++) {
    if (['ERROR', 'CANCELED', 'CANCELLED'].includes(state)) {
      throw new Error('Vercel deployment ' + created.id + ' ended in ' + state);
    }
    if (state === 'READY') {
      // Check the production alias, not a preview or the deployment-specific URL.
      const read = async path => {
        const res = await request(origin + path + '?check=' + sha + '-' + attempt, {
          headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(10_000), redirect: 'error',
        });
        return res.ok ? res.text() : '';
      };
      if ((await read('/release.txt')).trim() === sha && (await read('/')).includes('id="root"')) {
        await smokeApi(request);
        console.log('Published %s on %s', sha, origin);
        return;
      }
    }
    await wait(10_000);
    const status = await vercel('/' + created.id);
    state = status.readyState ?? status.state;
  }
  throw new Error('Timed out verifying the deployment on ' + origin);
}


const stagingHost = 'tutuor-near-me-git-staging-dquockhanh2006-9516.vercel.app';
const vercelOrigin = 'https://api.vercel.com';

export async function deployStaging(env, request = fetch, wait = delay) {
  const { GITHUB_SHA: sha, VERCEL_TOKEN: token } = env;
  if (!/^[a-f0-9]{40}$/.test(sha) || env.GITHUB_REPOSITORY_ID !== repoId ||
      env.GITHUB_REF !== 'refs/heads/staging' || env.GITHUB_EVENT_NAME !== 'push') {
    throw new Error('Unexpected repository, commit or event for Staging');
  }
  if (!token?.trim()) throw new Error('Configure VERCEL_TOKEN in GitHub Actions secrets');

  async function vercel(path, payload, pendingAlias = false) {
    const res = await request(vercelOrigin + path + '?teamId=' + team, {
      method: payload ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(30_000),
      headers: { Authorization: 'Bearer ' + token.trim(), 'Content-Type': 'application/json' },
      body: payload ? JSON.stringify(payload) : undefined,
    });
    if (pendingAlias && res.status === 404) return null;
    if (!res.ok) throw new Error('Vercel Staging API returned HTTP ' + res.status);
    return res.json();
  }

  function deploymentMatches(result, id, allowMissingTarget = false) {
    const previewTarget = result?.target === null || result?.target === 'preview' ||
      (allowMissingTarget && result?.target === undefined);
    if (!result || !previewTarget ||
        (result.projectId ?? result.project?.id) !== project ||
        (result.gitSource?.sha ?? result.meta?.githubCommitSha) !== sha ||
        !/^dpl_[A-Za-z0-9]+$/.test(result.id) || (id && result.id !== id)) {
      throw new Error('Vercel returned a different Staging project, preview target, commit or deployment');
    }
  }

  async function aliasMatches(id) {
    const alias = await vercel('/v4/aliases/' + stagingHost, undefined, true);
    if (!alias) return false;
    if (alias.alias !== stagingHost || alias.projectId !== project) {
      throw new Error('Vercel returned a different Staging alias or project');
    }
    return alias.deploymentId === id && (alias.deployment == null || alias.deployment.id === id);
  }

  const created = await vercel('/v13/deployments', {
    name: 'tutuor-near-me',
    project,
    gitSource: { type: 'github', repoId, ref: 'staging', sha },
    projectSettings: { rootDirectory: 'apps/web', framework: 'vite' },
  });
  deploymentMatches(created, undefined, true);
  const id = created.id;
  function readyState(result) {
    const state = result.readyState ?? result.state;
    if (['ERROR', 'CANCELED', 'CANCELLED'].includes(state)) {
      throw new Error('Vercel Staging deployment ' + id + ' ended in ' + state);
    }
    return state;
  }
  readyState(created);
  for (let attempt = 0; attempt < 55; attempt++) {
    const deployment = await vercel('/v13/deployments/' + id);
    deploymentMatches(deployment, id);
    if (readyState(deployment) === 'READY' && await aliasMatches(id)) {
      for (const path of ['/login', '/api/auth/me']) {
        const res = await request('https://' + stagingHost + path, {
          method: 'GET', credentials: 'omit', redirect: 'manual', signal: AbortSignal.timeout(15_000),
          headers: { Accept: 'text/html', 'Cache-Control': 'no-cache' },
        });
        const hasHtml = /^text\/html\b/i.test(res.headers.get('content-type') ?? '');
        const html = hasHtml && [302, 401].includes(res.status) ? await res.text() : '';
        const referencesSso = /https:\/\/vercel\.com\/sso-api(?:[/?#"'&\s]|$)/i.test(html);
        const location = res.headers.get('location') ?? '';
        const sso = URL.canParse(location) ? new URL(location) : null;
        const redirectedToSso = location.startsWith('https://vercel.com/sso-api?') &&
          sso?.origin === 'https://vercel.com' && sso.pathname === '/sso-api' &&
          Boolean(sso.search) && !sso.hash &&
          /<title>\s*Protected by Vercel Authentication\s*<\/title>/i.test(html);
        const challenge = referencesSso && (res.status === 302 ? redirectedToSso :
          res.status === 401 && /<title>\s*Authentication Required\s*<\/title>/i.test(html));
        if (!challenge) {
          throw new Error('Vercel Authentication did not challenge Staging ' + path + ' (HTTP ' + res.status + ')');
        }
      }
      if (await aliasMatches(id)) {
        console.log('Verified protected Staging preview %s for %s', stagingHost, sha);
        return;
      }
    }
    await wait(10_000);
  }
  throw new Error('Timed out verifying the protected Staging deployment alias');
}

if (import.meta.main) {
  if (process.argv[2] === '--staging') await deployStaging(process.env);
  else await deploy(process.env);
}
