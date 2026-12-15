import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadLearnerDomain } from '../src/api/learner.js';
import { learnerLessonClassHref } from '../src/features/scheduling/learnerTimetable.js';

const user = { id: 'learner' };
const request = { id: 'direct', learner_id: user.id, status: 'accepted' };
const post = { id: 'post', request_id: 'linked', status: 'matched' };

test('a timetable request opens its lesson without a failed class lookup', async t => {
  const calls = mockApi(t, { '/api/requests/direct': { body: request } });
  const href = learnerLessonClassHref({ id: 'lesson/4', requestId: 'direct' }, true);
  const url = new URL(href + '&action=absence', 'http://localhost');
  assert.equal(url.searchParams.get('lesson'), 'lesson/4');
  assert.equal(url.searchParams.get('action'), 'absence');
  await loadLearnerDomain(user, { path: url.pathname, search: url.search });
  assert.deepEqual(calls, ['/api/requests/direct', '/api/lessons']);
});

test('schedule class links keep class precedence and demo links never use request IDs', () => {
  const lesson = { id: 'one', requestId: 'direct' };
  assert.equal(learnerLessonClassHref(lesson, false), null);
  assert.equal(learnerLessonClassHref({ ...lesson, classPostId: 'post' }, true), '/learner/classes/post?lesson=one');
  assert.equal(learnerLessonClassHref({ ...lesson, courseId: 'course' }, false), '/learner/classes/course?lesson=one');
});

function mockApi(t, routes) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async input => {
    const url = new URL(input, 'http://localhost');
    calls.push(url.pathname);
    if (url.pathname === '/api/lessons') {
      assert.ok(['direct', 'linked'].includes(url.searchParams.get('requestId')));
      return Response.json({ data: [], meta: { page: 1, limit: 50, hasMore: false } });
    }
    const result = routes[url.pathname];
    return result ? Response.json(result.body, { status: result.status || 200 })
      : Response.json({ message: 'Not found' }, { status: 404 });
  });
  return calls;
}

test('known direct request loads its request and lessons without probing classes', async t => {
  const calls = mockApi(t, { '/api/requests/direct': { body: request } });
  const state = await loadLearnerDomain(user, { path: '/learner/classes/direct', search: '?source=request' });
  assert.deepEqual(calls, ['/api/requests/direct', '/api/lessons']);
  assert.equal(state.requests[0].id, 'direct');
  assert.deepEqual(state.classPosts, []);
});

test('legacy ambiguous links retain class-first lookup and request fallback', async t => {
  const calls = mockApi(t, { '/api/requests/direct': { body: request } });
  const state = await loadLearnerDomain(user, { path: '/learner/classes/direct', search: '?lesson=one' });
  assert.deepEqual(calls, ['/api/classes/direct', '/api/requests/direct', '/api/lessons']);
  assert.equal(state.requests[0].id, 'direct');
});

test('a stale request hint falls back to the class and its linked request', async t => {
  const calls = mockApi(t, { '/api/classes/post': { body: post }, '/api/requests/linked': { body: { ...request, id: 'linked' } } });
  const state = await loadLearnerDomain(user, { path: '/learner/classes/post', search: '?source=request' });
  assert.deepEqual(calls.slice(0, 2), ['/api/requests/post', '/api/classes/post']);
  assert.equal(state.classPosts[0].id, 'post');
  assert.equal(state.requests[0].id, 'linked');
  assert.ok(calls.includes('/api/lessons'));
});

test('forbidden source is propagated and cannot fall back to another entity', async t => {
  const calls = mockApi(t, { '/api/requests/direct': { status: 403, body: { message: 'Forbidden' } } });
  await assert.rejects(loadLearnerDomain(user, { path: '/learner/classes/direct', search: '?source=request' }), { status: 403 });
  assert.deepEqual(calls, ['/api/requests/direct']);
});

test('missing hinted request and class leave no fabricated data', async t => {
  const calls = mockApi(t, {});
  const state = await loadLearnerDomain(user, { path: '/learner/classes/missing', search: '?source=request' });
  assert.deepEqual(calls, ['/api/requests/missing', '/api/classes/missing']);
  assert.deepEqual(state.requests, []);
  assert.deepEqual(state.classPosts, []);
  assert.deepEqual(state.lessons, []);
});
