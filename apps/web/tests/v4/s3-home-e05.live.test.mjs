import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { approve, booking, create, db, deposit, expectBound, launchedOfferings, learner, live, pathFor, post, total, tutor } from './s2-learner-direct-fixture.mjs';

test('E05 homework survives a desktop reload through the real API and local database', { timeout: 120_000 }, async () => {
  const id = await create(launchedOfferings[0], 'Bài tập kiểm thử tổng hợp.');
  await approve(id);
  await deposit(total);
  await post(learner, pathFor(id, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(id);
  const lesson = lessons[0].id;
  const originalFetch = globalThis.fetch;
  const objects = new Map();
  const bucket = 'lesson-materials-private';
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
      await db.query(`INSERT INTO storage.objects(bucket_id,name,metadata,version) VALUES($1,$2,$3,$4)`,
        [bucket, key, JSON.stringify({ size: bytes.length }), randomUUID()]);
      objects.set(key, bytes);
      return new Response(null, { status: 200 });
    }
    if (!options.method || options.method === 'GET') {
      const bytes = objects.get(key);
      return bytes ? new Response(bytes) : new Response(null, { status: 404 });
    }
    throw new Error('Unexpected local storage operation');
  };
  const base = `/api/lessons/${lesson}/materials`;
  const file = name => ({ name, mimeType: 'text/plain', buffer: Buffer.from('Bài làm kiểm thử tổng hợp.\n') });
  async function upload(actor, path, fields) {
    const csrf = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
    const { csrfToken } = await csrf.json();
    const response = await actor.page.request.post(path, { headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': csrfToken }, multipart: fields });
    expect(response.status(), `upload ${path.replace(/[a-f0-9-]{36}/g, ':id')}`).toBe(201);
    return response.json();
  }
  try {
    const assignment = await upload(tutor, base, { operationId: randomUUID(), kind: 'homework', originalName: 'de-bai.txt',
      submissionDeadlineAt: new Date(Date.now() + 86400_000).toISOString(), file: file('de-bai.txt') });
    const submissions = `${base}/${assignment.id}/submissions`;
    const work = await upload(learner, submissions, { operationId: randomUUID(), originalName: 'bai-lam.txt', file: file('bai-lam.txt') });
    const download = await tutor.page.request.get(`${submissions}/${work.id}/download`, { headers: tutor.headers });
    expect(download.status()).toBe(200);
    expect(await download.body()).toEqual(file('bai-lam.txt').buffer);
    const grade = await post(tutor, `${submissions}/${work.id}/grade`, { operationId: randomUUID(), expectedRevision: 0, score: 0, feedback: 'Cần bổ sung bước giải.' }, 200);
    expect(grade.score).toBe(0);
    const rows = await booking(id);
    expect(rows.lessons.some(row => row.id === lesson)).toBe(true);
    await tutor.page.goto(`/tutor/classes/${lesson}`);
    await expect(tutor.page.getByText('de-bai.txt', { exact: true })).toBeVisible();
    await tutor.page.reload();
    await expect(tutor.page.getByText('0/10', { exact: true })).toBeVisible();
    await expect(tutor.page.getByText('bai-lam.txt', { exact: false })).toBeVisible();
    await learner.page.goto(`/learner/classes/${id}?lesson=${lesson}`);
    await expect(learner.page.getByText('0/10', { exact: true })).toBeVisible();
    await learner.page.reload();
    await expect(learner.page.getByText('0/10', { exact: true })).toBeVisible();
  } finally { globalThis.fetch = originalFetch; }
});
