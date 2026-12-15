import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadLearnerDomain } from '../src/api/learner.js';
import { resolveClassLifecycleMeta } from '../src/features/domain/statusMetadata.js';

const user = { id: 'learner', role: 'learner' };
const load = (classes = {}) => loadLearnerDomain(user, { path: '/learner/my-classes', queries: { classes } });
const direct = id => ({ id, learner_id: user.id, tutor_id: 'tutor', source_type: 'direct', status: 'accepted' });
const open = { id: 'open', status: 'open' };
const lesson = (requestId, index) => ({
  id: requestId + '-' + index, learner_id: user.id, request_id: requestId, status: 'scheduled',
  starts_at: new Date(Date.UTC(2027, 0, index + 1, 10)).toISOString(),
  ends_at: new Date(Date.UTC(2027, 0, index + 1, 11)).toISOString(),
});

function mockApi(t, { posts = [], requests = [], lessons = {}, requestError = false } = {}) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async path => {
    const { pathname, searchParams } = new URL(path, 'http://localhost');
    const params = Object.fromEntries(searchParams);
    calls.push({ pathname, params });
    const page = Number(params.page), limit = Number(params.limit);
    const send = rows => Response.json({
      data: rows.slice((page - 1) * limit, page * limit),
      meta: { page, limit, hasMore: rows.length > page * limit },
    });
    if (pathname === '/api/classes') return send(posts);
    if (pathname === '/api/requests') {
      if (requestError) return Response.json({ message: 'Unavailable' }, { status: 503, headers: { 'X-Request-Id': 'trace' } });
      return send(requests);
    }
    if (pathname === '/api/lessons') {
      if (lessons[params.requestId] === null) return Response.json({ message: 'Unavailable' }, { status: 503 });
      return send(lessons[params.requestId] ?? []);
    }
    if (pathname.startsWith('/api/requests/')) return Response.json(requests.find(row => row.id === pathname.split('/').at(-1)));
    return Response.json({}, { status: 404 });
  });
  return calls;
}

test('my classes keeps owned posts and accepted direct courses with their own scheduled lessons', async t => {
  const course = direct('course');
  const linked = { ...direct('linked'), source_type: 'class_application' };
  const rows = Array.from({ length: 4 }, (_, i) => lesson(course.id, i));
  const calls = mockApi(t, {
    posts: [open, { id: 'matched', status: 'matched', request_id: linked.id }],
    requests: [linked, direct('linked'), course, course, { ...direct('other'), learner_id: 'other' },
      { ...direct('waiting'), status: 'pending' }, { ...direct('stopped'), status: 'cancelled' },
      { ...direct('another-post'), source_type: 'class_application' }, { ...direct('offer'), source_type: 'chat_offer' }],
    lessons: { linked: [lesson(linked.id, 0)], course: rows },
  });
  const list = await load();
  assert.equal(list.requestLoadError, null);
  assert.deepEqual(list.classPosts.map(row => row.id), ['open', 'matched']);
  assert.deepEqual(list.requests.map(row => row.id), ['linked', 'course']);
  assert.equal(list.lessons.find(row => row.requestId === 'linked').classPostId, 'matched');
  assert.deepEqual(calls.filter(c => c.pathname === '/api/lessons').map(c => c.params.requestId), ['linked', 'course']);
  const scheduled = list.lessons.filter(row => row.requestId === 'course');
  assert.equal(scheduled.length, 4);
  assert.ok(scheduled.every(row => row.status === 'confirmed' && !row.classPostId));
  const detail = await loadLearnerDomain(user, { path: '/learner/classes/course', search: '?source=request' });
  assert.deepEqual(scheduled, detail.lessons);
});

test('the open tab skips requests, matched and closed use search and corresponding completion filters', async t => {
  const calls = mockApi(t, { requests: [direct('active'), { ...direct('done'), completed: true }] });
  const waiting = await load({ status: 'open' });
  assert.deepEqual(waiting.requests, []);
  assert.deepEqual(calls.map(c => c.pathname), ['/api/classes']);
  const active = await load({ status: 'matched', q: 'Toán' });
  const done = await load({ statuses: ['closed', 'expired', 'cancelled'], q: 'Toán' });
  assert.deepEqual(active.requests.map(row => row.id), ['active']);
  assert.deepEqual(done.requests.map(row => row.id), ['done']);
  assert.deepEqual(calls.filter(c => c.pathname === '/api/requests').map(({ params }) =>
    [params.status, params.completion, params.q, params.statuses]), [
    ['accepted', 'incomplete', 'Toán', undefined], ['accepted', 'completed', 'Toán', undefined],
  ]);
});

test('a single pager spans posts and eligible direct rows even beyond an entire page of applications', async t => {
  const posts = [open, { id: 'second', status: 'open' }, { id: 'third', status: 'open' }];
  const applications = Array.from({ length: 50 }, (_, i) => ({ ...direct('a' + i), source_type: 'class_application' }));
  const calls = mockApi(t, { posts, requests: [...applications, direct('one'), direct('two'), direct('three')] });
  const ids = [];
  for (let page = 1; page <= 3; page++) {
    const state = await load({ page, limit: 2 });
    assert.deepEqual(state.listMeta.classes, { page, limit: 2, hasMore: page < 3 });
    ids.push([...state.classPosts, ...state.requests].map(item => item.id));
  }
  assert.deepEqual(ids, [['open', 'second'], ['third', 'one'], ['two', 'three']]);
  assert.deepEqual(calls.filter(c => c.pathname === '/api/lessons').map(c => c.params.requestId), ['one', 'two', 'three']);
});

test('all lesson pages count toward progress, excluding cancelled, duplicate and unrelated lessons', async t => {
  const rows = Array.from({ length: 51 }, (_, i) => lesson('course', i));
  rows[0].status = 'completed';
  rows[1].status = 'cancelled';
  rows.push(rows[0], lesson('another', 1), { ...lesson('course', 80), learner_id: 'other' });
  mockApi(t, { requests: [direct('course')], lessons: { course: rows } });
  const { requests, lessons } = await load();
  assert.equal(lessons.length, 51);
  const meta = resolveClassLifecycleMeta({}, requests[0], lessons);
  assert.equal(meta.totalCount, 50);
  assert.equal(meta.completedCount, 1);
  assert.equal(meta.group, 'ongoing');
});

test('failure of the direct class query preserves the post and a retryable error', async t => {
  mockApi(t, { posts: [open], requestError: true });
  const state = await load();
  assert.deepEqual(state.requestLoadError, { status: 503, requestId: 'trace' });
  assert.deepEqual(state.classPosts.map(row => row.id), ['open']);
  assert.deepEqual(state.requests, []);
  assert.deepEqual(state.lessons, []);
});

test('a failed lesson query keeps other classes and avoids showing inaccurate progress', async t => {
  mockApi(t, {
    posts: [open], requests: [direct('unavailable'), direct('available')],
    lessons: { unavailable: null, available: [lesson('available', 0)] },
  });
  const state = await load();
  assert.equal(state.requestLoadError.status, 503);
  assert.deepEqual(state.classPosts.map(row => row.id), ['open']);
  assert.deepEqual(state.requests.map(row => row.id), ['available']);
  assert.deepEqual(state.lessons.map(row => row.id), ['available-0']);
});
