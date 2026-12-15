import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { learnerRenewalClassHref } from '../src/api/renewal-proposals.js';
import { loadLearnerDomain } from '../src/api/learner.js';

const user = { id: 'learner' };

function mockRead(t, routes) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async input => {
    const url = new URL(input, 'http://localhost');
    calls.push(url.pathname);
    if (url.pathname === '/api/lessons') {
      assert.equal(url.searchParams.get('requestId'), 'request-1');
      return Response.json({ data: [{ id: 'lesson-1', learner_id: user.id, request_id: 'request-1',
        starts_at: '2026-12-14T10:00:00Z', ends_at: '2026-12-14T10:45:00Z', status: 'completed' }],
        meta: { page: 1, limit: 50, hasMore: false } });
    }
    const value = routes[url.pathname];
    return value ? Response.json(value) : Response.json({ message: 'Not found' }, { status: 404 });
  });
  return calls;
}

test('a direct lesson links to its request and loads the same class lessons', async t => {
  const href = learnerRenewalClassHref({ requestId: 'request-1', id: 'lesson-1' });
  assert.equal(href, '/learner/classes/request-1?source=request');
  const calls = mockRead(t, { '/api/requests/request-1': { id: 'request-1', learner_id: user.id, status: 'accepted' } });
  const url = new URL(href, 'http://localhost');
  const state = await loadLearnerDomain(user, { path: url.pathname, search: url.search });
  assert.deepEqual(calls, ['/api/requests/request-1', '/api/lessons']);
  assert.equal(state.requests[0].id, 'request-1');
  assert.equal(state.lessons[0].id, 'lesson-1');
});

test('a lesson tied to a class post links to the post and its original request', async t => {
  const href = learnerRenewalClassHref({ classPostId: 'post-1', requestId: 'request-1' });
  assert.equal(href, '/learner/classes/post-1');
  mockRead(t, { '/api/classes/post-1': { id: 'post-1', request_id: 'request-1', status: 'matched' },
    '/api/requests/request-1': { id: 'request-1', learner_id: user.id, status: 'accepted' } });
  const state = await loadLearnerDomain(user, { path: href });
  assert.equal(state.classPosts[0].requestId, 'request-1');
  assert.equal(state.lessons[0].id, 'lesson-1');
});

test('the bridge requires a request and encodes its route identifier', () => {
  assert.equal(learnerRenewalClassHref({ classPostId: 'post-1' }), null);
  assert.equal(learnerRenewalClassHref(null), null);
  assert.equal(learnerRenewalClassHref({ requestId: 'id with space' }), '/learner/classes/id%20with%20space?source=request');
});

test('schedule scopes completed counts to the viewed API week and labels demo history accurately', () => {
  const source = readFileSync(new URL('../src/features/learner/LearnerSchedule.jsx', import.meta.url), 'utf8');
  assert.match(source, /const weekLessons = learnerLessons\.filter\(lesson => datesKeys\.includes\(lesson\.date\)\)/);
  assert.match(source, /\(isApiMode\(\) \? weekLessons : learnerLessons\)\.filter\(lesson => getEffectiveStatus\(lesson\) === 'completed'\)/);
  assert.ok(source.includes('Buổi hoàn tất tuần đang xem (trong trang)'));
  assert.ok(source.includes('Buổi hoàn tất trong lịch sử'));
  assert.match(source, /weekOffset === 0 \? 'Buổi học tuần này' : 'Buổi học tuần đang xem'/);
  assert.equal(source.includes('lịch sử 6 tháng'), false);
});

test('API lesson rating uses the server-aware panel; demo rating remains mode-gated', () => {
  const source = readFileSync(new URL('../src/features/learner/LearnerSchedule.jsx', import.meta.url), 'utf8');
  assert.match(source, /isApiMode\(\) && <LessonCompletionPanel lessonId=\{lesson\.id\} role="learner" enableRating/);
  assert.match(source, /\{!isApiMode\(\) && <>\s*<label htmlFor="lesson-rating">/);
  const ratingPanel = readFileSync(new URL('../src/features/wallet/LessonRatingPanel.jsx', import.meta.url), 'utf8');
  assert.ok(ratingPanel.includes('/api/lessons/${encodeURIComponent(lessonId)}/review'));
  assert.match(ratingPanel, /initialReview/);
});
