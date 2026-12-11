import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { expect } from '@playwright/test';

const require = createRequire(new URL('../../../api/package.json', import.meta.url));
const { ServiceUnavailableException } = require('@nestjs/common');
const dist = resolve(process.env.S1_API_DIST || 'tmp/s3-integrated/apps/api/dist');
const { SecurityScanGateService } = await import(pathToFileURL(resolve(dist, 'security/security-scan-gate.service.js')));
const prototype = SecurityScanGateService.prototype;
const original = { scope: prototype.scope, upload: prototype.upload, download: prototype.download };
let fixtureLesson, fixtureAccounts = [], pending = true;
const observed = [];
prototype.scope = async function (lesson, actor, purpose) {
  if (lesson === fixtureLesson && fixtureAccounts.includes(actor)) { this.lessons.add(lesson); this.accounts.add(actor); }
  return original.scope.call(this, lesson, actor, purpose);
};
async function clean(input, purpose) {
  if (purpose === 'upload' && input.object.storageKey.includes('/homework-submissions/') && pending) {
    pending = false;
    throw new ServiceUnavailableException({ code: 'FILE_SCAN_UNAVAILABLE', message: 'Synthetic scanner unavailable' });
  }
  const signal = new AbortController().signal;
  const bytes = await input.read(signal);
  expect(bytes.length).toBe(input.object.sizeBytes);
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(input.object.sha256);
  expect(await input.verify(signal)).toBe(true);
  observed.push({ purpose, object: input.object });
  return { signal, ...(purpose === 'download' ? { bytes } : {}), check: async () => { expect(await input.verify(signal)).toBe(true); } };
}
prototype.upload = function (input) { return clean(input, 'upload'); };
prototype.download = function (input) { return clean(input, 'download'); };
const direct = await import('./s2-learner-direct-fixture.mjs');

test('LES-15 synthetic scanner unavailable leaves private intent; CLEAN retry commits exact bytes', { timeout: 150000 }, async () => {
  const { approve, create, db, deposit, expectBound, launchedOfferings, learner, live, pathFor, post, total, tutor } = direct;
  const request = await create(launchedOfferings[0], 'Kiểm tra quét bài qua đường dẫn HTTP.');
  await approve(request); await deposit(total); await post(learner, pathFor(request, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(request);
  fixtureLesson = lessons[0].id; fixtureAccounts = [learner.id, tutor.id];
  await db.query('INSERT INTO tnm_private.learning_file_security_fixtures(lesson_id,account_id) SELECT $1,unnest($2::uuid[])', [fixtureLesson, fixtureAccounts]);
  const base = `/api/lessons/${fixtureLesson}/materials`, bucket = 'lesson-materials-private', objects = new Map(), originalFetch = globalThis.fetch;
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
  async function upload(actor, path, fields) {
    const csrf = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
    return actor.page.request.post(path, { headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken }, multipart: fields });
  }
  try {
    const assignment = await upload(tutor, base, { operationId: randomUUID(), kind: 'homework', originalName: 'exercise.txt', submissionDeadlineAt: new Date(Date.now() + 86400000).toISOString(), file: file('Đề bài') });
    expect(assignment.status()).toBe(201);
    const subs = `${base}/${(await assignment.json()).id}/submissions`, operationId = randomUUID(), content = file('Bản chờ kiểm tra');
    const fields = { operationId, originalName: 'work.txt', file: content };
    const unavailable = await upload(learner, subs, fields);
    expect(unavailable.status()).toBe(503);
    expect(await unavailable.json()).toMatchObject({ statusCode: 503, code: 'FILE_SCAN_UNAVAILABLE', requestId: expect.any(String) });
    expect(pending).toBe(false);
    const intents = (await db.query('SELECT id,result,rejected_at FROM tnm_private.homework_upload_intents WHERE operation_id=$1', [operationId])).rows;
    expect(intents).toEqual([{ id: expect.any(String), result: null, rejected_at: null }]);
    const id = intents[0].id;
    const stored = (await db.query("SELECT id,name,version FROM storage.objects WHERE bucket_id=$1 AND name LIKE $2", [bucket, `%/homework-submissions/${id}`])).rows;
    expect(stored).toHaveLength(1);
    expect((await db.query('SELECT id FROM public.homework_submissions WHERE id=$1', [id])).rows).toEqual([]);
    for (const actor of [learner, tutor]) {
      const list = await actor.page.request.get(subs, { headers: actor.headers });
      expect(list.status()).toBe(200);
      expect((await list.json()).items).toEqual([]);
      expect((await actor.page.request.get(`${subs}/${id}/download`, { headers: actor.headers })).status()).toBe(404);
    }
    const completed = await upload(learner, subs, fields);
    expect(completed.status()).toBe(201);
    expect(await completed.json()).toMatchObject({ id, contentRevision: 1 });
    expect((await db.query('SELECT id,version,name FROM storage.objects WHERE id=$1', [stored[0].id])).rows).toEqual(stored);
    const scans = observed.filter(item => item.object.fileId === id && item.purpose === 'upload');
    expect(scans).toHaveLength(1);
    expect(scans[0].object.objectVersion).toBe(JSON.stringify([stored[0].id, stored[0].version]));
    expect((await db.query('SELECT content_revision,tutor_download_requested_at FROM public.homework_submissions WHERE id=$1', [id])).rows).toEqual([{ content_revision: 1, tutor_download_requested_at: null }]);
    const response = await tutor.page.request.get(`${subs}/${id}/download`, { headers: tutor.headers });
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toBe('private, no-store');
    expect(response.headers()['content-type']).toBe('application/octet-stream');
    expect(response.headers()['content-disposition']).toMatch(/^attachment\b/u);
    expect(await response.body()).toEqual(content.buffer);
    expect((await db.query('SELECT content_revision,tutor_download_revision FROM public.homework_submissions WHERE id=$1', [id])).rows).toEqual([{ content_revision: 1, tutor_download_revision: 1 }]);
    expect((await db.query('SELECT count(*)::int AS n FROM public.homework_submissions WHERE assignment_id=$1', [(await assignment.json()).id])).rows).toEqual([{ n: 1 }]);
  } finally { globalThis.fetch = originalFetch; Object.assign(prototype, original); }
});
