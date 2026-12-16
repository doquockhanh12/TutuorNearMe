import { randomUUID } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { expect } from '@playwright/test';

process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE = '1';
const direct = await import('./s2-learner-direct-fixture.mjs');
delete process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE;

test('LES-27 prior and current Web builds read and update retained class data', { timeout: 150000 }, async () => {
  const { approve, booking, create, db, deposit, expectBound, launchedOfferings, learner, live, pathFor, post, total, tutor } = direct;
  const oldDist = resolve('tmp/s3-integrated/v12-web-dist');
  expect((await stat(resolve(oldDist, 'index.html'))).isFile()).toBe(true);
  const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
  const oldBuild = async route => {
    const url = new URL(route.request().url());
    if (url.origin !== live.origin || url.pathname.startsWith('/api/')) return route.fallback();
    const candidate = resolve(oldDist, '.' + url.pathname);
    const valid = candidate.startsWith(oldDist + sep) && (await stat(candidate).catch(() => null))?.isFile();
    const path = valid ? candidate : resolve(oldDist, 'index.html');
    await route.fulfill({ status: 200, contentType: mime[extname(path)] || 'application/octet-stream', body: await readFile(path) });
  };
  const contexts = [learner.context, tutor.context];
  for (const context of contexts) await context.route('**/*', oldBuild);
  const bucket = 'lesson-materials-private', objects = new Map(), originalFetch = globalThis.fetch;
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
    if (!options.method || options.method === 'GET') return objects.has(key) ? new Response(objects.get(key)) : new Response(null, { status: 404 });
    throw new Error('Unexpected local storage operation');
  };
  async function upload(actor, path, fields) {
    const csrf = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
    const response = await actor.page.request.post(path, { headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken }, multipart: fields });
    expect(response.status()).toBe(201); return response.json();
  }
  const file = text => ({ name: 'work.txt', mimeType: 'text/plain', buffer: Buffer.from(text) });
  let originalFunction;
  try {
    await deposit(total * 2);
    const ids = [];
    for (const offering of launchedOfferings.slice(0, 2)) {
      const id = await create(offering, 'Dữ liệu lớp cần đọc qua hai phiên bản.');
      await approve(id); await post(learner, pathFor(id, 'fund'), { operationId: randomUUID() }, 200); await expectBound(id); ids.push(id);
    }
    const [futureId, completedId] = ids;
    // The completion-window migration creates windows on future BINDs and has no historical backfill.
    // Remove only this isolated fixture's derived rows to model an older already-bound class.
    expect((await db.query('SELECT tnm_private.canonical_bound_funding_valid($1) AS valid', [futureId])).rows).toEqual([{ valid: true }]);
    expect((await db.query('DELETE FROM tnm_private.lesson_completion_windows WHERE request_id=$1 RETURNING lesson_id', [futureId])).rows).toHaveLength(4);
    expect((await db.query('SELECT tnm_private.canonical_bound_funding_valid($1) AS valid', [futureId])).rows).toEqual([{ valid: true }]);
    const priorFuture = await booking(futureId);
    expect(priorFuture.lessons).toHaveLength(4);
    expect(priorFuture.lessons.map(row => row.status)).toEqual(Array(4).fill('scheduled'));
    expect(priorFuture.reservations).toEqual([{ amount: '720000', sessions: 4, status: 'bound' }]);
    expect(priorFuture.ledger).toHaveLength(1);
    const historicalReads = async () => {
      for (const actor of [learner, tutor]) {
        const list = await actor.page.request.get(`/api/lessons?requestId=${futureId}&order=asc`, { headers: actor.headers });
        expect(list.status()).toBe(200);
        expect((await list.json()).data.map(row => ({ id: row.id, status: row.status, starts: Date.parse(row.starts_at), ends: Date.parse(row.ends_at) })))
          .toEqual(priorFuture.lessons.map(row => ({ id: row.id, status: row.status, starts: +row.starts_at, ends: +row.ends_at })));
        const detail = await actor.page.request.get(`/api/lessons/${priorFuture.lessons[0].id}`, { headers: actor.headers });
        expect(detail.status()).toBe(200);
        expect(await detail.json()).toMatchObject({ id: priorFuture.lessons[0].id, request_id: futureId, status: 'scheduled' });
      }
      expect((await db.query('SELECT lesson_id FROM tnm_private.lesson_completion_windows WHERE request_id=$1', [futureId])).rows).toEqual([]);
    };
    await historicalReads();
    const lesson = (await booking(completedId)).lessons[0], base = `/api/lessons/${lesson.id}/materials`;
    const assignment = await upload(tutor, base, { operationId: randomUUID(), kind: 'homework', originalName: 'exercise.txt', submissionDeadlineAt: new Date(Date.now() + 86400000).toISOString(), file: file('Đề bài phiên bản trước') });
    const subs = `${base}/${assignment.id}/submissions`;
    const submission = await upload(learner, subs, { operationId: randomUUID(), originalName: 'work.txt', file: file('Bài làm phiên bản trước') });
    const work = `${subs}/${submission.id}`;
    const download = await tutor.page.request.get(`${work}/download`, { headers: tutor.headers });
    expect(download.status()).toBe(200); expect(await download.body()).toEqual(file('Bài làm phiên bản trước').buffer);
    await post(tutor, `${work}/grade`, { operationId: randomUUID(), expectedRevision: 0, score: 0, feedback: 'Điểm gốc bằng không.' }, 200);
    const window = (await db.query('SELECT opens_at,revision FROM tnm_private.lesson_completion_windows WHERE lesson_id=$1', [lesson.id])).rows[0];
    originalFunction = (await db.query("SELECT pg_get_functiondef('tnm_private.confirm_lesson_teaching(uuid,uuid,uuid,jsonb)'::regprocedure) AS source")).rows[0].source;
    await db.query(originalFunction.replaceAll('clock_timestamp()', `TIMESTAMPTZ '${new Date(window.opens_at.getTime() + 1).toISOString()}'`));
    expect(await post(learner, `/api/lessons/${lesson.id}/completion-review`, { operationId: randomUUID(), expectedRevision: window.revision, decision: 'approve', assessment: 'Đã hoàn thành đầy đủ nội dung buổi học.', tutorOnTime: true, tutorTaughtFullDuration: true }, 200)).toMatchObject({ status: 'completed' });
    await db.query(originalFunction); originalFunction = null;
    const retained = await booking(completedId);
    expect(retained.lessons.find(row => row.id === lesson.id).status).toBe('scheduled');
    const list = async actor => { const response = await actor.page.request.get(subs, { headers: actor.headers }); expect(response.status()).toBe(200); return response.json(); };
    for (const actor of [learner, tutor]) expect((await list(actor)).items).toEqual(expect.arrayContaining([expect.objectContaining({ id: submission.id, grade: expect.objectContaining({ score: 0, revision: 1 }) })]));
    async function desktop() {
      await learner.page.clock.setFixedTime(priorFuture.lessons[0].starts_at);
      await learner.page.goto('/learner/schedule'); await learner.page.reload();
      await expect(learner.page.locator('.weekly-timeline').getByRole('button', { name: new RegExp(`Đại số kiểm tra yêu cầu.*${priorFuture.lessons[0].starts_at.toISOString().slice(0, 10)}`) })).toHaveCount(1);
      await tutor.page.goto(`/tutor/classes/${lesson.id}`); await tutor.page.reload();
      await expect(tutor.page.getByRole('main')).toContainText('exercise.txt');
    }
    await desktop();
    await historicalReads();
    for (const context of contexts) await context.unroute('**/*', oldBuild);
    await desktop();
    await historicalReads();
    expect(await booking(futureId)).toEqual(priorFuture);
    expect(await booking(completedId)).toEqual(retained);
    expect(await post(tutor, `${work}/grade`, { operationId: randomUUID(), expectedRevision: 1, score: 7, feedback: 'Nhận xét cập nhật.' }, 200)).toMatchObject({ score: 7, revision: 2 });
    for (const actor of [learner, tutor]) expect((await list(actor)).items).toEqual(expect.arrayContaining([expect.objectContaining({ id: submission.id, grade: expect.objectContaining({ score: 7, revision: 2 }) })]));
    for (const context of contexts) await context.route('**/*', oldBuild);
    await desktop();
    await historicalReads();
    expect((await list(tutor)).items).toEqual(expect.arrayContaining([expect.objectContaining({ id: submission.id, grade: expect.objectContaining({ score: 7, revision: 2 }) })]));
    expect(await booking(futureId)).toEqual(priorFuture);
    expect(await booking(completedId)).toEqual(retained);
  } finally {
    if (originalFunction) await db.query(originalFunction);
    for (const context of contexts) await context.unroute('**/*', oldBuild);
    globalThis.fetch = originalFetch;
  }
});
