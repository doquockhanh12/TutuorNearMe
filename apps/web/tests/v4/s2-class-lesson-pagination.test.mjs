import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadLearnerDomain } from '../../src/api/learner.js';

const user = { id: 'learner' };
const post = { id: 'matched-class', request_id: 'matched-request', status: 'matched' };
const open = { id: 'open-class', request_id: null, status: 'open' };
const lessons = Array.from({ length: 51 }, (_, index) => ({
  id: `lesson-${index + 1}`, learner_id: user.id, request_id: post.request_id,
  starts_at: new Date(Date.UTC(2026, 11, index + 1, 10)).toISOString(),
  ends_at: new Date(Date.UTC(2026, 11, index + 1, 10, 45)).toISOString(), status: 'scheduled',
}));

function mockClasses(t, { stalePage = false } = {}) {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async path => {
    const url = new URL(path, 'http://127.0.0.1');
    if (url.pathname === '/api/classes') return Response.json({ data: [post, open], meta: { page: 1, limit: 20, hasMore: false } });
    if (url.pathname === `/api/classes/${post.id}`) return Response.json(post);
    if (url.pathname === `/api/requests/${post.request_id}`) {
      return Response.json({ id: post.request_id, learner_id: user.id, status: 'accepted' });
    }
    assert.equal(url.pathname, '/api/lessons');
    assert.equal(url.searchParams.get('requestId'), post.request_id);
    const page = Number(url.searchParams.get('page'));
    const limit = Number(url.searchParams.get('limit'));
    requests.push(page);
    assert.ok(requests.length <= 4, 'a stale page must not cause repeated requests');
    const returnedPage = stalePage && page > 1 ? 1 : page;
    const begin = (returnedPage - 1) * limit;
    return Response.json({ data: lessons.slice(begin, begin + limit), meta: {
      page: returnedPage, limit, hasMore: begin + limit < lessons.length,
    } });
  });
  return requests;
}

test('LRN-28 uses all lesson pages for the same class totals in list and detail', async t => {
  const pages = mockClasses(t);
  const list = await loadLearnerDomain(user, { path: '/learner/my-classes' });
  const detail = await loadLearnerDomain(user, { path: `/learner/classes/${post.id}` });
  assert.deepEqual(pages, [1, 2, 1, 2]);
  assert.deepEqual(list.lessons.map(lesson => lesson.id), lessons.map(lesson => lesson.id));
  assert.deepEqual(detail.lessons.map(lesson => lesson.id), lessons.map(lesson => lesson.id));
});

test('LRN-28 mismatched server page stops rather than claiming a complete class', async t => {
  const pages = mockClasses(t, { stalePage: true });
  await assert.rejects(loadLearnerDomain(user, { path: `/learner/classes/${post.id}` }), { status: 502, code: 'INVALID_RESPONSE' });
  assert.deepEqual(pages, [1, 2]);
});
