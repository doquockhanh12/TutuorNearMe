import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { seedAccount, signIn } from './s2-live/marketplace-fixture.mjs';
import { approve, create, db, deposit, expectBound, launchedOfferings, learner, live, pathFor, post, total, tutor } from './s2-learner-direct-fixture.mjs';

test('HOME native HTTP materials and submission version guards', { timeout: 120_000 }, async () => {
  const id = await create(launchedOfferings[0], 'Kiểm tra quyền tải và phiên bản bài tập.');
  await approve(id);
  await deposit(total);
  await post(learner, pathFor(id, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(id);
  const base = `/api/lessons/${lessons[0].id}/materials`;
  const outsiderContext = await learner.context.browser().newContext({ baseURL: live.origin });
  await outsiderContext.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const outsiderPage = await outsiderContext.newPage();
  const outsiderHeaders = await signIn(outsiderPage, await seedAccount(db, 'learner', 'Học viên ngoài lớp', 687), 'learner', '/requests');
  const originalFetch = globalThis.fetch;
  const bucket = 'lesson-materials-private', objects = new Map();
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== '127.0.0.1') throw new Error('Blocked outbound storage request');
    if (url.pathname === `/storage/v1/bucket/${bucket}`) return Response.json({ id: bucket, public: false });
    const prefix = `/storage/v1/object/${bucket}/`;
    if (!url.pathname.startsWith(prefix)) return originalFetch(input, options);
    const key = decodeURIComponent(url.pathname.slice(prefix.length));
    if (options.method === 'POST') {
      if (objects.has(key)) return new Response(null, { status: 409 });
      const bytes = Buffer.from(options.body);
      await db.query('INSERT INTO storage.objects(bucket_id,name,metadata,version) VALUES($1,$2,$3,$4)', [bucket, key, JSON.stringify({ size: bytes.length }), randomUUID()]);
      objects.set(key, bytes); return new Response(null, { status: 200 });
    }
    if (!options.method || options.method === 'GET') return objects.has(key) ? new Response(objects.get(key)) : new Response(null, { status: 404 });
    throw new Error('Unexpected local storage operation');
  };
  const file = text => ({ name: 'work.txt', mimeType: 'text/plain', buffer: Buffer.from(text) });
  async function multipart(actor, method, path, fields, expected) {
    const tokenResponse = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
    const { csrfToken } = await tokenResponse.json();
    const response = await actor.page.request.fetch(path, { method, headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': csrfToken }, multipart: fields });
    const data = await response.json(); expect(response.status(), `${method} ${data.code || ''}`).toBe(expected); return data;
  }
  async function del(actor, path, data, expected, withCsrf = true) {
    const tokenResponse = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
    const { csrfToken } = await tokenResponse.json();
    const response = await actor.page.request.delete(path, { headers: { ...actor.headers, Origin: live.origin, ...(withCsrf ? { 'X-CSRF-Token': csrfToken } : {}) }, data });
    const body = await response.json(); expect(response.status(), `DELETE ${body.code || ''}`).toBe(expected); return body;
  }
  try {
    const assignment = await multipart(tutor, 'POST', base, { operationId: randomUUID(), kind: 'homework', originalName: 'home.txt', submissionDeadlineAt: new Date(Date.now() + 86400000).toISOString(), file: file('Đề bài') }, 201);
    const dl = await learner.page.request.get(`${base}/${assignment.id}/download`, { headers: learner.headers });
    expect(dl.status()).toBe(200); expect(await dl.body()).toEqual(file('Đề bài').buffer);
    expect(dl.headers()['cache-control']).toBe('private, no-store');
    const wrongLesson = await learner.page.request.get(`/api/lessons/${lessons[1].id}/materials/${assignment.id}/download`, { headers: learner.headers });
    expect(wrongLesson.status()).toBe(404);
    const outside = await outsiderPage.request.get(`${base}/${assignment.id}/download`, { headers: outsiderHeaders });
    expect(outside.status()).toBe(404);
    const subs = `${base}/${assignment.id}/submissions`;
    const outsideList = await outsiderPage.request.get(subs, { headers: outsiderHeaders });
    expect(outsideList.status()).toBe(404);
    const submission = await multipart(learner, 'POST', subs, { operationId: randomUUID(), originalName: 'work.txt', file: file('Lần một') }, 201);
    for (const actor of [learner, tutor]) {
      const list = await actor.page.request.get(subs, { headers: actor.headers });
      expect(list.status()).toBe(200); expect((await list.json()).items).toEqual(expect.arrayContaining([expect.objectContaining({ id: submission.id })]));
    }
    const path = `${subs}/${submission.id}`;
    await del(learner, path, { operationId: randomUUID(), expectedRevision: 1 }, 403, false);
    await del(tutor, path, { operationId: randomUUID(), expectedRevision: 1 }, 403);
    await del(learner, path, { operationId: randomUUID(), expectedRevision: 0 }, 400);
    const replacement = await multipart(learner, 'PATCH', path, { operationId: randomUUID(), expectedRevision: '1', originalName: 'work.txt', file: file('Lần hai') }, 200);
    expect(replacement.id).toBe(submission.id);
    await del(learner, path, { operationId: randomUUID(), expectedRevision: 1 }, 409);
    await del(learner, path, { operationId: randomUUID(), expectedRevision: 2 }, 200);
    const list = await learner.page.request.get(subs, { headers: learner.headers });
    expect(list.status()).toBe(200); expect((await list.json()).items).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: submission.id })]));
  } finally { globalThis.fetch = originalFetch; await outsiderContext.close(); }
});
