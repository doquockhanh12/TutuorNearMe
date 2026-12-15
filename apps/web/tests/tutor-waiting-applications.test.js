import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = new URL('../src/features/tutor/TutorApiWorkspace.jsx', import.meta.url);
const code = readFileSync(source, 'utf8').replace(/from '([.][^']+)'/g, (_, path) => `from '${new URL(path, source).href}'`);
const { loadTutorDomain } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

async function loadApplications(t, options, statuses, classStatuses = []) {
  const queries = [];
  const applications = statuses.map((status, id) => ({
    id, status, class_post_id: id, classPost: { id, status: classStatuses[id] },
  }));
  t.mock.method(globalThis, 'fetch', async path => {
    const url = new URL(path, 'http://localhost');
    if (url.pathname.startsWith('/api/catalog/')) return Response.json([]);
    if (url.pathname !== '/api/tutors/me/applications') return Response.json({ data: [] });
    queries.push(url.searchParams);
    // Return a mixed page even when filtered to exercise the stale-data guard.
    return Response.json({ data: applications });
  });
  const state = await loadTutorDomain({ id: 'actor', tutorId: 'tutor' }, options);
  assert.equal(queries.length, 1);
  return { state, query: queries[0] };
}

test('initial tutor class list shows only the two waiting applications after a withdrawal', async t => {
  const { state, query } = await loadApplications(t, { path: '/tutor/classes' }, ['submitted', 'withdrawn', 'submitted']);
  assert.equal(query.get('status'), 'submitted');
  assert.deepEqual(state.proposals.map(row => [row.id, row.status]), [[0, 'pending'], [2, 'pending']]);
  assert.deepEqual(state.classPosts.map(row => row.id), [0, 2]);
});

test('waiting tab overrides stale status, preserves pagination and excludes resolved applications', async t => {
  const { state, query } = await loadApplications(t, {
    path: '/tutor/classes',
    queries: { view: { tab: 'applied' }, applications: { status: 'withdrawn', page: 2 } },
  }, ['rejected', 'selected', 'schedule_conflict', 'cancelled', 'withdrawn', 'submitted']);
  assert.equal(query.get('status'), 'submitted');
  assert.equal(query.get('page'), '2');
  assert.deepEqual(state.proposals.map(row => row.id), [5]);
  assert.deepEqual(state.classPosts.map(row => row.id), [5]);
});

test('marketplace application history retains withdrawn and rejected applications', async t => {
  const { state, query } = await loadApplications(t, {
    path: '/tutor/find-students', search: '?tab=applications',
  }, ['submitted', 'withdrawn', 'rejected']);
  assert.equal(query.has('status'), false);
  assert.deepEqual(state.proposals.map(row => row.status), ['pending', 'withdrawn', 'rejected']);
  assert.deepEqual(state.classPosts.map(row => row.id), [0, 1, 2]);
});

for (const tab of ['all', 'applied']) {
  test(`tutor classes on ${tab} omit submitted applications for already matched posts`, async t => {
    const { state } = await loadApplications(t, {
      path: '/tutor/classes', queries: { view: { tab } },
    }, ['submitted', 'submitted'], ['matched', 'open']);
    assert.deepEqual(state.proposals.map(row => row.id), [1]);
    assert.deepEqual(state.classPosts.map(row => row.id), [1]);
  });
}

test('marketplace history retains submitted applications even after the class is matched', async t => {
  const { state } = await loadApplications(t, {
    path: '/tutor/find-students', search: '?tab=applications',
  }, ['submitted'], ['matched']);
  assert.deepEqual(state.proposals.map(row => row.id), [0]);
  assert.equal(state.classPosts[0].status, 'matched');
});
