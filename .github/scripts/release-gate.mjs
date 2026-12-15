import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const repo = 'doquockhanh12/TutuorNearMe';
const sha = value => {
  assert.match(value, /^[0-9a-f]{40}$/);
  return value;
};

export async function verify(event, env, get) {
  assert.equal(env.GITHUB_REPOSITORY, repo);
  const target = sha(env.GITHUB_SHA);
  const current = await get('/git/commits/' + target);
  let head;
  if (env.GITHUB_EVENT_NAME === 'pull_request') {
    const pr = event.pull_request;
    assert.equal(pr.base.ref, 'main');
    assert.equal(pr.head.repo.full_name, repo);
    assert.equal(pr.head.ref, 'staging');
    head = sha(pr.head.sha);
    assert.equal((await get('/git/ref/heads/staging')).object.sha, head);
    assert.equal(current.parents[1]?.sha, head, 'Test merge is stale');
  } else {
    assert.equal(env.GITHUB_EVENT_NAME, 'push');
    assert.equal(env.GITHUB_REF, 'refs/heads/main');
    const prs = await get('/commits/' + target + '/pulls');
    const merged = prs.find(p => p.merged_at && p.merge_commit_sha === target && p.base.ref === 'main'
      && p.head.repo?.full_name === repo && p.head.ref === 'staging');
    assert(merged, 'No matching merged staging PR for this main commit');
    head = sha(merged.head.sha);
  }
  const tested = await get('/git/commits/' + head);
  assert.equal(current.tree.sha, tested.tree.sha, 'Merged tree differs from tested staging tree');
  const { workflow_runs: runs } = await get('/actions/workflows/release.yml/runs?event=push&branch=staging&head_sha=' + head + '&per_page=1');
  const run = runs[0];
  assert(run && run.head_sha === head && run.head_branch === 'staging' && run.event === 'push'
    && run.conclusion === 'success' && run.status === 'completed', 'Latest staging push has not passed for ' + head);
  const { jobs } = await get('/actions/runs/' + run.id + '/jobs?per_page=100');
  for (const name of ['api','web','browser','Integration auth','Integration db','Integration scan','Supabase Staging','Test report',
    ...['extra', ...Array.from({ length: 5 }, (_, i) => 'demo-' + (i + 1)), ...Array.from({ length: 10 }, (_, i) => 'live-' + i)].map(x => 'Additional tests (' + x + ')'),
    'Full Staging']) {
    const matches = jobs.filter(job => job.name === name);
    assert.equal(matches.length, 1, 'Missing or ambiguous job ' + name);
    assert.equal(matches[0].conclusion, 'success', name + ' did not succeed');
  }
  console.log('Verified full staging run %s for tree %s', run.id, tested.tree.sha);
}

if (import.meta.main) {
  await verify(JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH)), process.env, async path => {
    const response = await fetch('https://api.github.com/repos/' + repo + path, {
      headers: { Authorization: 'Bearer ' + process.env.GH_TOKEN, Accept: 'application/vnd.github+json' },
      redirect: 'error', signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw Error('GitHub verification request failed ' + response.status);
    return response.json();
  });
}
