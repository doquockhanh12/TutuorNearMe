import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { seedAccount, signIn } from './s2-live/marketplace-fixture.mjs';
import { approve, booking, create, db, deposit, expectBound, launchedOfferings, learner, live, pathFor, post, total, tutor } from './s2-learner-direct-fixture.mjs';

test('API-005, 159, 258–260 native homework mutations preserve the authorized revision and held tuition', { timeout: 140_000 }, async () => {
  const id = await create(launchedOfferings[0], 'Kiểm tra quyền tải và phiên bản bài tập.');
  await approve(id);
  await deposit(total);
  await post(learner, pathFor(id, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(id);
  const base = `/api/lessons/${lessons[0].id}/materials`;
  const outsiderContext = await learner.context.browser().newContext({ baseURL: live.origin });
  await outsiderContext.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const foreignTutorContext = await learner.context.browser().newContext({ baseURL: live.origin });
  await foreignTutorContext.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const outsiderPage = await outsiderContext.newPage();
  const outsiderHeaders = await signIn(outsiderPage, await seedAccount(db, 'learner', 'Học viên ngoài lớp', 687), 'learner', '/requests');
  const outsider = { page: outsiderPage, headers: outsiderHeaders };
  const foreignTutorPage = await foreignTutorContext.newPage();
  const foreignTutorHeaders = await signIn(foreignTutorPage, await seedAccount(db, 'tutor', 'Gia sư ngoài lớp', 688), 'tutor', '/tutor/requests');
  const foreignTutor = { page: foreignTutorPage, headers: foreignTutorHeaders };
  const guest = await learner.context.browser().newContext({ baseURL: live.origin });
  const held = await booking(id);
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
  const csrfTokens = new Map();
  async function getCsrf(actor) {
    if (!csrfTokens.has(actor)) {
      const response = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
      expect(response.status()).toBe(200);
      csrfTokens.set(actor, (await response.json()).csrfToken);
    }
    return csrfTokens.get(actor);
  }
  async function mutate(actor, method, path, payload, expected, withCsrf = true) {
    const request = actor?.page.request || guest.request;
    const headers = { ...actor?.headers, Origin: live.origin };
    if (actor && withCsrf) headers['X-CSRF-Token'] = await getCsrf(actor);
    const response = await request.fetch(path, { method, headers, ...payload });
    const body = await response.json();
    expect([expected].flat(), `${method} ${response.status()} ${body.code || ''}`).toContain(response.status());
    return { status: response.status(), body };
  }
  async function guardMatrix({ owner, wrongRole, other, method, path, payload, invalid }) {
    const size = objects.size;
    await mutate(null, method, path, payload, 401);
    await mutate(owner, method, path, payload, 403, false);
    await mutate(wrongRole, method, path, payload, 403);
    await mutate(other, method, path, payload, [403, 404]);
    await mutate(owner, method, path, invalid, 400);
    expect(objects.size).toBe(size);
  }
  async function replay(actor, method, path, payload, success, transient = []) {
    await getCsrf(actor);
    const attempts = await Promise.all(Array.from({ length: 2 }, () => mutate(actor, method, path, payload, [success, ...transient])));
    expect(attempts.map(row => row.status)).toContain(success);
    const committed = attempts.find(row => row.status === success).body;
    for (const attempt of attempts.filter(row => row.status === success)) expect(attempt.body).toEqual(committed);
    expect((await mutate(actor, method, path, payload, success)).body).toEqual(committed);
    return committed;
  }
  try {
    const assignmentParams = { operationId: randomUUID(), kind: 'homework', originalName: 'home.txt', submissionDeadlineAt: new Date(Date.now() + 86400000).toISOString(), file: file('Đề bài') };
    const assignmentPayload = { multipart: assignmentParams };
    await guardMatrix({ owner: tutor, wrongRole: learner, other: foreignTutor, method: 'POST', path: base, payload: assignmentPayload,
      invalid: { multipart: { ...assignmentParams, submissionDeadlineAt: 'invalid' } } });
    const deadlineMissing = await mutate(tutor, 'POST', base, { multipart: { ...assignmentParams, submissionDeadlineAt: new Date(Date.now() - 86400000).toISOString() } }, 400);
    expect(deadlineMissing.body.code).toBe('HOMEWORK_DEADLINE_REQUIRED');
    const assignment = await replay(tutor, 'POST', base, assignmentPayload, 201, [409, 503]);
    expect(objects.size).toBe(1);
    const materials = await learner.page.request.get(base, { headers: learner.headers });
    expect((await materials.json()).items).toEqual([expect.objectContaining({ id: assignment.id, originalName: 'home.txt' })]);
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
    const submissionParams = { operationId: randomUUID(), originalName: 'work.txt', file: file('Lần một') };
    const submitPayload = { multipart: submissionParams };
    await guardMatrix({ owner: learner, wrongRole: tutor, other: outsider, method: 'POST', path: subs, payload: submitPayload,
      invalid: { multipart: { ...submissionParams, operationId: 'invalid' } } });
    const submission = await replay(learner, 'POST', subs, submitPayload, 201, [409, 503]);
    await mutate(learner, 'POST', subs, { multipart: { ...submissionParams, operationId: randomUUID() } }, 409);
    expect(objects.size).toBe(2);
    for (const actor of [learner, tutor]) {
      const list = await actor.page.request.get(subs, { headers: actor.headers });
      expect(list.status()).toBe(200); expect((await list.json()).items).toEqual(expect.arrayContaining([expect.objectContaining({ id: submission.id })]));
    }
    const path = `${subs}/${submission.id}`;
    const replace = { operationId: randomUUID(), expectedRevision: '1', originalName: 'work.txt', file: file('Lần hai') };
    await guardMatrix({ owner: learner, wrongRole: tutor, other: outsider, method: 'PATCH', path, payload: { multipart: replace },
      invalid: { multipart: { ...replace, expectedRevision: '0' } } });
    const replacement = await replay(learner, 'PATCH', path, { multipart: replace }, 200, [409, 503]);
    expect(replacement).toMatchObject({ id: submission.id, contentRevision: 2 });
    await mutate(learner, 'PATCH', path, { multipart: { ...replace, operationId: randomUUID() } }, 409);
    const deletion = { operationId: randomUUID(), expectedRevision: 2 };
    await guardMatrix({ owner: learner, wrongRole: tutor, other: outsider, method: 'DELETE', path, payload: { data: deletion },
      invalid: { data: { ...deletion, expectedRevision: 0 } } });
    await mutate(learner, 'DELETE', path, { data: { ...deletion, expectedRevision: 1 } }, 409);
    expect(await replay(learner, 'DELETE', path, { data: deletion }, 200)).toMatchObject({ id: submission.id, deletedAt: expect.any(String) });
    const list = await learner.page.request.get(subs, { headers: learner.headers });
    expect(list.status()).toBe(200); expect((await list.json()).items).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: submission.id })]));
    const work = (await mutate(learner, 'POST', subs, { multipart: { ...submissionParams, operationId: randomUUID(), file: file('Nộp lại trước hạn') } }, 201)).body;
    const gradePath = `${subs}/${work.id}/grade`;
    const grade = { operationId: randomUUID(), expectedRevision: 0, score: 0, feedback: 'Cần làm đủ các bước.' };
    await guardMatrix({ owner: tutor, wrongRole: learner, other: foreignTutor, method: 'POST', path: gradePath, payload: { data: grade },
      invalid: { data: { ...grade, score: 10.01 } } });
    expect((await mutate(tutor, 'POST', gradePath, { data: grade }, 409)).body.code).toBe('HOMEWORK_DOWNLOAD_REQUIRED');
    const storedFile = await tutor.page.request.get(`${subs}/${work.id}/download`, { headers: tutor.headers });
    expect(storedFile.status()).toBe(200);
    expect(await storedFile.body()).toEqual(file('Nộp lại trước hạn').buffer);
    expect(await replay(tutor, 'POST', gradePath, { data: grade }, 200)).toMatchObject({ score: 0, feedback: grade.feedback });
    expect((await mutate(tutor, 'POST', gradePath, { data: { ...grade, operationId: randomUUID(), score: 9 } }, 409)).body.code).toBe('HOMEWORK_GRADE_CONFLICT');
    const after = await learner.page.request.get(subs, { headers: learner.headers });
    expect((await after.json()).items).toEqual([expect.objectContaining({ id: work.id, grade: expect.objectContaining({ score: 0 }) })]);
    expect(await booking(id)).toEqual(held);
  } finally { globalThis.fetch = originalFetch; await Promise.all([outsiderContext.close(), foreignTutorContext.close(), guest.close()]); }
});
