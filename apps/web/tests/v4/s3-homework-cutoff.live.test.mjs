import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { approve, create, db, deposit, expectBound, launchedOfferings, learner, live, pathFor, post, total, tutor } from './s2-learner-direct-fixture.mjs';

test('native homework Storage before, exactly at, and after cutoff; replay and cleanup', { timeout: 130_000 }, async () => {
  const id = await create(launchedOfferings[0], 'Kiểm tra biên thời gian lưu bài tập.');
  await approve(id); await deposit(total);
  await post(learner, pathFor(id, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(id);
  const base = `/api/lessons/${lessons[0].id}/materials`, bucket = 'lesson-materials-private';
  const originalFetch = globalThis.fetch, objects = new Map(), removed = [], keys = {};
  const deadline = new Date(Date.now() + 18_000).toISOString();
  const until = async ms => new Promise(resolve => setTimeout(resolve, Math.max(0, ms - Date.now())));
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== '127.0.0.1') throw new Error('Blocked outbound storage request');
    if (url.pathname === `/storage/v1/bucket/${bucket}`) return Response.json({ id: bucket, public: false });
    if (url.pathname === `/storage/v1/object/${bucket}` && options.method === 'DELETE') {
      const { prefixes } = JSON.parse(options.body);
      await db.query('DELETE FROM storage.objects WHERE bucket_id=$1 AND name=ANY($2)', [bucket, prefixes]);
      for (const key of prefixes) { objects.delete(key); removed.push(key); }
      return Response.json([]);
    }
    const prefix = `/storage/v1/object/${bucket}/`;
    if (!url.pathname.startsWith(prefix)) return originalFetch(input, options);
    const key = decodeURIComponent(url.pathname.slice(prefix.length));
    if (options.method === 'POST') {
      if (objects.has(key)) return new Response(null, { status: 409 });
      const bytes = Buffer.from(options.body), marker = bytes.toString();
      const mode = ['before', 'exact', 'after'].find(value => marker === `boundary-${value}`);
      if (mode === 'before') await until(Date.parse(deadline) - 1500);
      if (mode === 'exact') await until(Date.parse(deadline));
      if (mode === 'after') await until(Date.parse(deadline) + 150);
      // Exact equality is injected as in the existing race test; before/after use the DB clock.
      await db.query(`INSERT INTO storage.objects(bucket_id,name,metadata,version,created_at)
        VALUES($1,$2,$3,$4,COALESCE($5::timestamptz,clock_timestamp()))`,
        [bucket, key, JSON.stringify({ size: bytes.length }), randomUUID(), mode === 'exact' ? deadline : null]);
      objects.set(key, bytes);
      if (mode) keys[mode] = key;
      if (mode === 'before') await until(Date.parse(deadline) + 250);
      return new Response(null, { status: 200 });
    }
    if (!options.method || options.method === 'GET') return objects.has(key) ? new Response(objects.get(key)) : new Response(null, { status: 404 });
    throw new Error('Unexpected local storage operation');
  };
  const file = text => ({ name: 'work.txt', mimeType: 'text/plain', buffer: Buffer.from(text) });
  async function multipart(actor, path, fields, status) {
    const token = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
    expect(token.status()).toBe(200);
    const response = await actor.page.request.post(path, { headers: { ...actor.headers, Origin: live.origin,
      'X-CSRF-Token': (await token.json()).csrfToken }, multipart: fields });
    const data = await response.json();
    expect(response.status(), `${path}: ${data.code || ''}`).toBe(status); return data;
  }
  try {
    const assignments = {};
    for (const mode of ['before', 'exact', 'after']) {
      assignments[mode] = await multipart(tutor, base, { operationId: randomUUID(), kind: 'homework',
        originalName: `${mode}.txt`, submissionDeadlineAt: deadline, file: file(`assignment-${mode}`) }, 201);
    }
    const payloads = Object.fromEntries(['before', 'exact', 'after'].map(mode => [mode,
      { operationId: randomUUID(), originalName: `${mode}.txt`, file: file(`boundary-${mode}`) }]));
    const submit = (mode, status) => multipart(learner, `${base}/${assignments[mode].id}/submissions`, payloads[mode], status);
    const [before, exact, after] = await Promise.all([submit('before', 201), submit('exact', 409), submit('after', 409)]);
    expect(exact.code).toBe('HOMEWORK_SUBMISSION_CLOSED'); expect(after.code).toBe('HOMEWORK_SUBMISSION_CLOSED');
    const { rows: [times] } = await db.query(`SELECT s.created_at<a.submission_deadline_at AS before_cutoff,
      s.created_at>=a.submission_deadline_at-interval '3 seconds' AS near_cutoff,
      h.submitted_at=s.created_at AS exact_submitted,h.ready_at>=a.submission_deadline_at AS ready_after,
      h.ready_at>h.submitted_at AS distinct_times FROM public.homework_submissions h
      JOIN tnm_private.lesson_material_uploads a ON a.id=h.assignment_id
      JOIN storage.objects s ON s.bucket_id=$2 AND s.name=h.storage_key WHERE h.id=$1`, [before.id, bucket]);
    expect(times).toEqual({ before_cutoff: true, near_cutoff: true, exact_submitted: true, ready_after: true, distinct_times: true });
    const { rows: boundary } = await db.query(`SELECT o.name,o.created_at=a.submission_deadline_at AS at_cutoff,
      o.created_at>a.submission_deadline_at AS after_cutoff,i.id,i.operation_id,i.rejection_reason,i.result
      FROM tnm_private.homework_upload_intents i JOIN tnm_private.lesson_material_uploads a ON a.id=i.assignment_id
      JOIN tnm_private.homework_storage_cleanup c ON c.intent_id=i.id
      JOIN storage.objects o ON o.name=c.storage_key AND o.bucket_id=$1 WHERE i.operation_id=ANY($2::uuid[])`,
      [bucket, [payloads.exact.operationId, payloads.after.operationId]]);
    expect(boundary).toHaveLength(2);
    expect(boundary.find(row => row.operation_id === payloads.exact.operationId)).toMatchObject({ name: keys.exact, at_cutoff: true, rejection_reason: 'deadline', result: null });
    expect(boundary.find(row => row.operation_id === payloads.after.operationId)).toMatchObject({ name: keys.after, after_cutoff: true, rejection_reason: 'deadline', result: null });
    expect(await submit('before', 201)).toEqual(before);
    await db.query("UPDATE tnm_private.homework_upload_intents SET upload_lease_until=clock_timestamp()-interval '1 second' WHERE operation_id=ANY($1::uuid[])", [[payloads.exact.operationId, payloads.after.operationId]]);
    expect((await submit('exact', 409)).code).toBe('HOMEWORK_SUBMISSION_CLOSED');
    expect((await submit('after', 409)).code).toBe('HOMEWORK_SUBMISSION_CLOSED');
    await expect.poll(async () => (await db.query(`SELECT count(*)::int AS completed FROM tnm_private.homework_storage_cleanup c
      JOIN tnm_private.homework_upload_intents i ON i.id=c.intent_id WHERE i.operation_id=ANY($1::uuid[]) AND c.completed_at IS NOT NULL`, [[payloads.exact.operationId, payloads.after.operationId]])).rows[0].completed).toBe(2);
    expect(removed.sort()).toEqual([keys.exact, keys.after].sort());
    const { rows: counts } = await db.query(`SELECT assignment_id,count(*)::int AS count FROM public.homework_submissions
      WHERE assignment_id=ANY($1::uuid[]) GROUP BY assignment_id`, [Object.values(assignments).map(row => row.id)]);
    expect(counts).toEqual([{ assignment_id: assignments.before.id, count: 1 }]);
    console.log('HOME_CUTOFF', JSON.stringify({ beforeClock: 'DB clock', exactClock: 'fixture injected equality', afterClock: 'DB clock', readyAfterCutoff: true, rejectedCleanup: 2, acceptedReceipts: 1 }));
  } finally { globalThis.fetch = originalFetch; }
});
