import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { approve, create, db, deposit, expectBound, launchedOfferings, learner, live, pathFor, post, total, tutor } from './s2-learner-direct-fixture.mjs';

test('LES-15 stored but unverified homework is private until native completion', { timeout: 120000 }, async () => {
  const request = await create(launchedOfferings[0], 'Kiểm tra quyền đọc bài đang xác minh.');
  await approve(request); await deposit(total); await post(learner, pathFor(request, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(request);
  const base = `/api/lessons/${lessons[0].id}/materials`, bucket = 'lesson-materials-private', objects = new Map();
  const originalFetch = globalThis.fetch;
  let pause = false, notifyRead, releaseRead;
  const entered = new Promise(resolve => { notifyRead = resolve; });
  const resume = new Promise(resolve => { releaseRead = resolve; });
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== '127.0.0.1') throw new Error('Blocked outbound storage request');
    if (url.pathname === `/storage/v1/bucket/${bucket}`) return Response.json({ id: bucket, public: false });
    const prefix = `/storage/v1/object/${bucket}/`;
    if (!url.pathname.startsWith(prefix)) return originalFetch(input, options);
    const key = decodeURIComponent(url.pathname.slice(prefix.length));
    if (options.method === 'POST') {
      const bytes = Buffer.from(options.body);
      await db.query('INSERT INTO storage.objects(bucket_id,name,metadata,version) VALUES($1,$2,$3,$4)', [bucket, key, JSON.stringify({ size: bytes.length }), randomUUID()]);
      objects.set(key, bytes); return new Response(null, { status: 200 });
    }
    if (!options.method || options.method === 'GET') {
      if (pause) { pause = false; notifyRead(); await resume; }
      return objects.has(key) ? new Response(objects.get(key)) : new Response(null, { status: 404 });
    }
    throw new Error('Unexpected local storage operation');
  };
  const file = text => ({ name: 'work.txt', mimeType: 'text/plain', buffer: Buffer.from(text) });
  async function upload(actor, path, fields) {
    const csrf = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
    return actor.page.request.post(path, { headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken }, multipart: fields });
  }
  try {
    const assignment = await upload(tutor, base, { operationId: randomUUID(), kind: 'homework', originalName: 'exercise.txt', submissionDeadlineAt: new Date(Date.now() + 86400000).toISOString(), file: file('Đề bài') });
    expect(assignment.status()).toBe(201);
    const subs = `${base}/${(await assignment.json()).id}/submissions`, operationId = randomUUID(), content = file('Bài đang xác minh');
    pause = true;
    const uploading = upload(learner, subs, { operationId, originalName: 'work.txt', file: content });
    await entered;
    const rows = (await db.query('SELECT id,result,rejected_at FROM tnm_private.homework_upload_intents WHERE operation_id=$1', [operationId])).rows;
    expect(rows).toEqual([{ id: expect.any(String), result: null, rejected_at: null }]);
    const id = rows[0].id;
    expect((await db.query('SELECT id FROM public.homework_submissions WHERE id=$1', [id])).rows).toEqual([]);
    for (const actor of [learner, tutor]) {
      const list = await actor.page.request.get(subs, { headers: actor.headers });
      expect(list.status()).toBe(200);
      expect((await list.json()).items).not.toEqual(expect.arrayContaining([expect.objectContaining({ id })]));
      expect((await actor.page.request.get(`${subs}/${id}/download`, { headers: actor.headers })).status()).toBe(404);
    }
    releaseRead();
    const result = await uploading;
    expect(result.status()).toBe(201);
    expect(await result.json()).toMatchObject({ id, contentRevision: 1 });
    const version = (await db.query('SELECT content_revision,tutor_download_requested_at FROM public.homework_submissions WHERE id=$1', [id])).rows;
    expect(version).toEqual([{ content_revision: 1, tutor_download_requested_at: null }]);
    const download = await tutor.page.request.get(`${subs}/${id}/download`, { headers: tutor.headers });
    expect(download.status()).toBe(200);
    expect(await download.body()).toEqual(content.buffer);
    expect((await db.query('SELECT content_revision,tutor_download_revision FROM public.homework_submissions WHERE id=$1', [id])).rows)
      .toEqual([{ content_revision: 1, tutor_download_revision: 1 }]);
  } finally { releaseRead(); globalThis.fetch = originalFetch; }
});
