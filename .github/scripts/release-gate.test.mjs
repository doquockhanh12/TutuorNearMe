import test from 'node:test';
import assert from 'node:assert/strict';
import { verify } from './release-gate.mjs';
const repo = 'doquockhanh12/TutuorNearMe';
const sha = 'a'.repeat(40), head = 'b'.repeat(40);
function fixture(push = false) {
  const env = { GITHUB_REPOSITORY: repo, GITHUB_EVENT_NAME: push ? 'push' : 'pull_request', GITHUB_REF:'refs/heads/main', GITHUB_SHA:sha };
  const pr = { head: {repo:{full_name:repo}, ref:'staging', sha:head}, base:{ref:'main'}, merged_at:'date', merge_commit_sha:sha };
  const run = {head_sha:head, head_branch:'staging', event:'push', status:'completed', conclusion:'success', id:123};
  const jobs = ['api','web','browser','Integration auth','Integration db','Integration scan','Supabase Staging','Test report',
    ...['extra', ...Array.from({ length: 5 }, (_, i) => 'demo-' + (i + 1)), ...Array.from({ length: 10 }, (_, i) => 'live-' + i)].map(x => 'Additional tests (' + x + ')'),
    'Full Staging']
    .map(name => ({name, conclusion:'success'}));
  const merge = {tree:{sha}, parents:[{}, {sha:head}]};
  const get = async path => {
    if(path === '/git/commits/'+sha) return merge;
    if(path === '/git/commits/'+head) return {tree:{sha}};
    if(path === '/git/ref/heads/staging') return {object:{sha:head}};
    if(path === '/commits/'+sha+'/pulls') return [pr];
    if(path.includes('release.yml/runs?')) return {workflow_runs:[run]};
    if(path.includes('runs/123/jobs')) return {jobs};
    throw Error(path);
  };
  return {pr,run,jobs,merge,check:()=>verify({pull_request:pr},env,get)};
}
test('same staging tree and complete push evidence on PR and main',async()=>{
  await fixture().check();
  await fixture(true).check();
});
test('reject wrong branch, fork, changed tree, missing merge and stale SHA',async()=>{
  for (const edit of [f=>f.pr.head.ref='feature',f=>f.pr.head.repo.full_name='fork',f=>f.merge.tree.sha=head,
    f=>f.run.head_sha=sha, f=>f.run.event='pull_request',f=>f.run.conclusion='cancelled']) {
    const f=fixture();edit(f);await assert.rejects(f.check);
  }
  const f=fixture(true);f.pr.merged_at=null;await assert.rejects(f.check);
});
test('green parent status cannot hide failed, missing or skipped jobs',async()=>{
  for(const status of ['skipped','failure','neutral','cancelled',null]){
    const f=fixture();f.jobs[4].conclusion=status;await assert.rejects(f.check);
  }
  const f=fixture();f.jobs.pop();await assert.rejects(f.check);
});
