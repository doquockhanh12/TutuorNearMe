import test from 'node:test';
import assert from 'node:assert/strict';
import { learnerPages, loadLearnerDomain } from '../src/api/learner.js';
import { tutorPages } from '../src/api/tutor.js';
import { financeView } from '../src/api/page.js';
test('finance tabs load their actual view on either existing route',()=>{
  assert.equal(financeView('/tutor/income','?tab=wallet'),'wallet');
  assert.equal(financeView('/tutor/wallet','?tab=income'),'income');
  assert.equal(financeView('/learner/wallet','?tab=income'),'wallet');
  assert.equal(financeView('/tutor/dashboard'),null);
});

test('page readers never follow hasMore or silently drop page metadata', async () => {
  const previous = globalThis.fetch, paths = [];
  globalThis.fetch = async path => { paths.push(path); return new Response(JSON.stringify({ data: [{ id: 'only-row' }], meta: { page: 3, limit: 20, hasMore: true } }), { status: 200, headers: { 'Content-Type': 'application/json' } }); };
  try {
    assert.equal((await learnerPages('/requests', { page: 3 })).length, 1);
    const result = await tutorPages('/api/classes', { page: 3, q: 'Math' });
    assert.equal(result.data.length, 1); assert.equal(result.meta.hasMore, true);
    assert.equal(paths.length, 2);
    for (const path of paths) { const url = new URL(path, 'http://127.0.0.1'); assert.equal(url.searchParams.get('page'), '3'); assert.equal(url.searchParams.get('limit'), '20'); }
  } finally { globalThis.fetch = previous; }
});
test('wallet route does not preload discovery, classes, requests, lessons or transcripts', async () => {
  const previous = globalThis.fetch, paths=[];
  globalThis.fetch=async path=>{paths.push(path);throw new Error('Unexpected unrelated load');};
  try {
    const state=await loadLearnerDomain({id:'owner',role:'learner'},{path:'/learner/wallet'});
    assert.equal(paths.length,0); assert.deepEqual(state.profiles,[]); assert.deepEqual(state.lessons,[]);
  } finally { globalThis.fetch=previous; }
});
