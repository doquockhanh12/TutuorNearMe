import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { seedAccount, signIn } from './s2-live/marketplace-fixture.mjs';
import { approve, create, db, deposit, expectBound, launchedOfferings, learner, live, pathFor, post, total, tutor } from './s2-learner-direct-fixture.mjs';

test('LES-13 invalid reads do not lock; accepted tutor download locks before storage failure', { timeout: 150000 }, async () => {
  const request = await create(launchedOfferings[0], 'Kiểm tra khóa bài tập trước khi tải.');
  await approve(request); await deposit(total); await post(learner, pathFor(request, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(request);
  const base = `/api/lessons/${lessons[0].id}/materials`;
  const context = await tutor.context.browser().newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  const outsider = { page, headers: await signIn(page, await seedAccount(db, 'tutor', 'Gia sư ngoài lớp', 691), 'tutor', '/tutor/requests') };
  const originalFetch = globalThis.fetch, bucket = 'lesson-materials-private', objects = new Map();
  let failRead = false, observedLock;
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== '127.0.0.1') throw new Error('Blocked outbound storage request');
    if (url.pathname === `/storage/v1/bucket/${bucket}`) return Response.json({ id: bucket, public: false });
    if (url.pathname === `/storage/v1/object/${bucket}` && options.method === 'DELETE') {
      const { prefixes } = JSON.parse(options.body);
      await db.query('DELETE FROM storage.objects WHERE bucket_id=$1 AND name=ANY($2)', [bucket, prefixes]);
      for (const key of prefixes) objects.delete(key);
      return Response.json([]);
    }
    const prefix = `/storage/v1/object/${bucket}/`;
    if (!url.pathname.startsWith(prefix)) return originalFetch(input, options);
    const key = decodeURIComponent(url.pathname.slice(prefix.length));
    if (options.method === 'POST') {
      const bytes = Buffer.from(options.body);
      await db.query('INSERT INTO storage.objects(bucket_id,name,metadata,version) VALUES($1,$2,$3,$4)', [bucket, key, JSON.stringify({ size: bytes.length }), randomUUID()]);
      objects.set(key, bytes); return new Response(null, { status: 200 });
    }
    if (!options.method || options.method === 'GET') {
      if (failRead) {
        observedLock = (await db.query('SELECT content_revision,tutor_download_revision,tutor_download_requested_at,storage_key FROM public.homework_submissions WHERE storage_key=$1', [key])).rows[0];
        return new Response(null, { status: 503 });
      }
      return objects.has(key) ? new Response(objects.get(key)) : new Response(null, { status: 404 });
    }
    throw new Error('Unexpected local storage operation');
  };
  const file = text => ({ name: 'work.txt', mimeType: 'text/plain', buffer: Buffer.from(text) });
  async function mutate(actor, method, path, body, status, multipart = true) {
    const csrf = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
    const response = await actor.page.request.fetch(path, { method, headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken }, [multipart ? 'multipart' : 'data']: body });
    const result = await response.json(); expect(response.status(), `${method} ${result.code || ''}`).toBe(status); return result;
  }
  const state = async id => (await db.query('SELECT content_revision,tutor_download_revision,tutor_download_requested_at,storage_key FROM public.homework_submissions WHERE id=$1', [id])).rows[0];
  const version = async key => (await db.query('SELECT id,version,name FROM storage.objects WHERE bucket_id=$1 AND name=$2', [bucket, key])).rows;
  try {
    const assignment = await mutate(tutor, 'POST', base, { operationId: randomUUID(), kind: 'homework', originalName: 'exercise.txt', submissionDeadlineAt: new Date(Date.now() + 86400000).toISOString(), file: file('Đề bài') }, 201);
    const subs = `${base}/${assignment.id}/submissions`;
    const submission = await mutate(learner, 'POST', subs, { operationId: randomUUID(), originalName: 'work.txt', file: file('Bản đầu') }, 201);
    const resource = `${subs}/${submission.id}`, initial = await state(submission.id), initialVersion = await version(initial.storage_key);
    expect(initial).toMatchObject({ content_revision: 1, tutor_download_revision: null, tutor_download_requested_at: null });
    expect((await outsider.page.request.get(`${resource}/download`, { headers: outsider.headers })).status()).toBe(404);
    expect((await tutor.page.request.get(`/api/lessons/${lessons[1].id}/materials/${assignment.id}/submissions/${submission.id}/download`, { headers: tutor.headers })).status()).toBe(404);
    expect((await tutor.page.request.get(subs, { headers: tutor.headers })).status()).toBe(200);
    expect((await learner.page.request.get(`${resource}/download`, { headers: learner.headers })).status()).toBe(200);
    expect(await state(submission.id)).toEqual(initial);
    expect(await version(initial.storage_key)).toEqual(initialVersion);
    const changed = await mutate(learner, 'PATCH', resource, { operationId: randomUUID(), expectedRevision: '1', originalName: 'work.txt', file: file('Bản sửa') }, 200);
    expect(changed).toMatchObject({ id: submission.id, contentRevision: 2 });
    const edited = await state(submission.id);
    expect(edited).toMatchObject({ content_revision: 2, tutor_download_revision: null, tutor_download_requested_at: null });
    expect(await mutate(learner, 'DELETE', resource, { operationId: randomUUID(), expectedRevision: 2 }, 200, false)).toMatchObject({ id: submission.id, deletedAt: expect.any(String) });
    const second = await mutate(learner, 'POST', subs, { operationId: randomUUID(), originalName: 'work.txt', file: file('Bản mới') }, 201);
    const secondResource = `${subs}/${second.id}`, before = await state(second.id), beforeVersion = await version(before.storage_key);
    failRead = true;
    const failed = await tutor.page.request.get(`${secondResource}/download`, { headers: tutor.headers });
    expect(failed.status()).toBeGreaterThanOrEqual(500);
    expect(observedLock).toMatchObject({ content_revision: 1, tutor_download_revision: 1, tutor_download_requested_at: expect.any(Date), storage_key: before.storage_key });
    const locked = await state(second.id);
    expect(locked).toEqual(observedLock);
    failRead = false;
    await mutate(learner, 'PATCH', secondResource, { operationId: randomUUID(), expectedRevision: '1', originalName: 'work.txt', file: file('Không được sửa') }, 409);
    await mutate(learner, 'DELETE', secondResource, { operationId: randomUUID(), expectedRevision: 1 }, 409, false);
    expect(await state(second.id)).toEqual(locked);
    expect(await version(before.storage_key)).toEqual(beforeVersion);
  } finally { globalThis.fetch = originalFetch; await context.close(); }
});
