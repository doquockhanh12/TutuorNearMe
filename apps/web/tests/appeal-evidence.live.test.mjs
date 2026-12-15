import { randomUUID, createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { test } from 'node:test';
import { expect } from '@playwright/test';

// S4 already supplies the isolated simulated payment provider used by the real
// workflow. The S3 override is exclusively for disabled-payment profiles.
if (process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE === '1') {
  throw new Error('Use the isolated S4 simulated profile without the S3 lesson workflow override');
}
const fixture = await import('./v4/s4-e07-fixture.mjs');

function png(rgb) {
  const crc32 = bytes => {
    let crc = 0xffffffff;
    for (const byte of bytes) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    return (crc ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, content) => {
    const name = Buffer.from(type), length = Buffer.alloc(4), checksum = Buffer.alloc(4);
    length.writeUInt32BE(content.length);
    checksum.writeUInt32BE(crc32(Buffer.concat([name, content])));
    return Buffer.concat([length, name, content, checksum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(2, 0); header.writeUInt32BE(2, 4); header[8] = 8; header[9] = 2;
  const row = Buffer.from([0, ...rgb, ...rgb]);
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat([row, row]))), chunk('IEND', Buffer.alloc(0))]);
}

test('both participants submit new case-bound evidence after initial appeal decision', { timeout: 240_000 }, async () => {
  const { approve, create, createClockFreezer, db, deposit, expectBound, get, launchedOfferings,
    learner, live, openAdmin, pathFor, post, prepare, total, tutor } = fixture;
  await prepare();
  const admin = await openAdmin();
  const clock = createClockFreezer();
  const originalFetch = globalThis.fetch;
  const objects = new Map();
  const bucket = 'lesson-evidence-private';
  // Only the private object store is stubbed. All application endpoints run against the local server.
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== '127.0.0.1') throw new Error('Outbound request blocked by isolated evidence fixture');
    if (url.pathname === `/storage/v1/bucket/${bucket}`) return Response.json({ id: bucket, public: false });
    const sign = `/storage/v1/object/sign/${bucket}/`;
    if (url.pathname.startsWith(sign)) {
      const key = decodeURIComponent(url.pathname.slice(sign.length));
      return objects.has(key) ? Response.json({ signedURL: `/object/sign/${bucket}/${key}?token=local-fixture` }) : new Response(null, { status: 404 });
    }
    const put = `/storage/v1/object/${bucket}/`;
    const read = `/storage/v1/object/authenticated/${bucket}/`;
    if (url.pathname.startsWith(put) && options.method === 'POST') {
      const key = decodeURIComponent(url.pathname.slice(put.length));
      if (objects.has(key)) return new Response(null, { status: 409 });
      objects.set(key, Buffer.from(options.body));
      return new Response(null, { status: 200 });
    }
    if (url.pathname.startsWith(read)) {
      const key = decodeURIComponent(url.pathname.slice(read.length)), bytes = objects.get(key);
      if (!bytes) return new Response(null, { status: 404 });
      const etag = `"${createHash('sha256').update(bytes).digest('hex')}"`;
      const match = new Headers(options.headers).get('if-match');
      if (match && match !== etag) return new Response(null, { status: 412 });
      return new Response(options.method === 'HEAD' ? null : bytes, { status: 200,
        headers: { etag, 'content-length': String(bytes.length), 'content-type': 'image/png' } });
    }
    return originalFetch(input, options);
  };

  try {
    await deposit(Number(total), learner.id);
    const requestId = await create(launchedOfferings[0], 'Đối chiếu minh chứng mới cho khiếu nại buổi học.');
    await approve(requestId);
    await post(learner, pathFor(requestId, 'fund'), { operationId: randomUUID() }, 200);
    await expectBound(requestId);
    const { rows: windows } = await db.query(`SELECT lesson_id,opens_at,revision FROM tnm_private.lesson_completion_windows
      WHERE request_id=$1 ORDER BY original_ordinal`, [requestId]);
    expect(windows).toHaveLength(4);
    const lessonId = windows[0].lesson_id;
    await clock.freeze('tnm_private.submit_early_teaching_appeal(uuid,uuid,uuid,jsonb)', new Date(windows[0].opens_at.getTime() + 9000));
    const receipt = await post(learner, `/api/lessons/${lessonId}/disputes`, {
      operationId: randomUUID(), expectedRevision: windows[0].revision,
      reason: 'Buổi học bị gián đoạn và cần đối chiếu thêm nội dung.',
    }, 201);
    const caseId = receipt.canonicalCaseId;
    expect(caseId).toBeTruthy();
    const resolve = `/api/admin/finance/disputes/${caseId}/resolve`;
    let detail = await get(admin, `/api/admin/finance/disputes/${caseId}`);
    await post(admin, resolve, { operationId: randomUUID(), action: 'assign', expectedRevision: detail.canonicalAppeal.revision }, 201);
    detail = await get(admin, `/api/admin/finance/disputes/${caseId}`);
    await post(admin, resolve, { operationId: randomUUID(), action: 'initial', expectedRevision: detail.canonicalAppeal.revision,
      outcome: 'release', reason: 'Đối chiếu ban đầu ghi nhận buổi học đã được thực hiện.' }, 201);
    const verdict = await get(learner, `/api/appeals/${caseId}`);
    expect(Date.parse(verdict.reconsiderationDeadlineAt) - Date.parse(verdict.resolvedAt)).toBe(24 * 3_600_000);
    expect(verdict.finalizedAt).toBeNull();

    const firstImage = png([25, 90, 140]), secondImage = png([180, 50, 30]);
    const page = learner.page;
    await page.goto('/appeals');
    const [opened] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname === `/api/appeals/${caseId}`),
      page.getByRole('button', { name: 'Xem chi tiết & phán quyết', exact: true }).first().click(),
    ]);
    expect(opened.status()).toBe(200);
    const form = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Yêu cầu xem xét lại phán quyết' }) });
    await form.getByLabel('Chọn ảnh PNG (tối đa 5 MiB)').setInputFiles({ name: 'empty.png', mimeType: 'image/png', buffer: Buffer.alloc(0) });
    await expect(form.getByRole('alert')).toContainText('Chọn ảnh PNG');
    await form.getByLabel('Chọn ảnh PNG (tối đa 5 MiB)').setInputFiles({ name: 'learner.png', mimeType: 'image/png', buffer: firstImage });
    const [intentResponse, uploadResponse] = await Promise.all([
      page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/lessons/${lessonId}/evidence/upload-intent`),
      page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname.startsWith(`/api/lessons/${lessonId}/evidence/`) && new URL(r.url()).pathname.endsWith('/content')),
      form.getByRole('button', { name: 'Tải ảnh minh chứng', exact: true }).click(),
    ]);
    expect(intentResponse.status()).toBe(201);
    expect(intentResponse.request().postDataJSON().appealCaseId).toBe(caseId);
    const learnerIntent = await intentResponse.json();
    expect(uploadResponse.status()).toBe(201);
    expect(new URL(uploadResponse.url()).searchParams.get('appealCaseId')).toBe(caseId);
    expect(await uploadResponse.json()).toMatchObject({ evidenceId: learnerIntent.evidenceId, evidenceStatus: 'ready' });
    await expect(form.getByRole('status')).toContainText('Đã tải minh chứng');

    const metadataPath = `/api/lessons/${lessonId}/completion?appealCaseId=${caseId}`;
    const mine = await get(learner, metadataPath);
    expect(mine.evidence.find(row => row.id === learnerIntent.evidenceId)).toMatchObject({ purpose: 'appeal', ownedByMe: true, status: 'ready' });
    const otherBefore = await get(tutor, metadataPath);
    expect(otherBefore.evidence.some(row => row.id === learnerIntent.evidenceId)).toBe(false);
    const wrongCase = await post(tutor, `/api/lessons/${lessonId}/evidence/upload-intent`, { operationId: randomUUID(), appealCaseId: randomUUID() }, 404);
    expect(wrongCase.statusCode).toBe(404);

    const upload = async (actor, evidenceId, bytes, caseRef = caseId) => {
      const csrf = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
      expect(csrf.status()).toBe(200);
      return actor.page.request.post(`/api/lessons/${lessonId}/evidence/${evidenceId}/content?appealCaseId=${caseRef}`, {
        headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken },
        multipart: { file: { name: 'evidence.png', mimeType: 'image/png', buffer: bytes } },
      });
    };
    expect((await upload(tutor, learnerIntent.evidenceId, firstImage)).status()).toBe(404);
    const replay = await upload(learner, learnerIntent.evidenceId, firstImage);
    expect(replay.status()).toBe(201);
    expect(await replay.json()).toMatchObject({ evidenceId: learnerIntent.evidenceId, evidenceStatus: 'ready' });
    expect((await upload(learner, learnerIntent.evidenceId, secondImage)).status()).toBe(409);

    await form.getByRole('checkbox', { name: /Minh chứng đã tải #1/ }).check();
    await form.getByLabel('Nội dung giải trình', { exact: true }).fill('Tôi cung cấp ảnh mới để đối chiếu lại nội dung buổi học.');
    await form.getByRole('checkbox', { name: /Tôi cam kết nội dung giải trình trung thực/ }).check();
    const [learnerResponse] = await Promise.all([
      page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/appeals/${caseId}/responses`),
      form.getByRole('button', { name: 'Gửi yêu cầu xem xét lại', exact: true }).click(),
    ]);
    expect(learnerResponse.status()).toBe(201);
    expect(learnerResponse.request().postDataJSON()).toMatchObject({ canonicalAction: 'reconsider', evidenceIds: [learnerIntent.evidenceId] });

    const tutorDetail = await get(tutor, `/api/appeals/${caseId}`);
    expect(tutorDetail.reconsiderationDeadlineAt).toBe(verdict.reconsiderationDeadlineAt);
    expect((await get(tutor, metadataPath)).evidence.find(row => row.id === learnerIntent.evidenceId)).toMatchObject({ ownedByMe: false });
    const crossActor = await post(tutor, `/api/appeals/${caseId}/responses`, {
      operationId: randomUUID(), canonicalAction: 'reconsider', expectedRevision: tutorDetail.revision,
      content: 'Tôi đề nghị đối chiếu chứng cứ do bên còn lại cung cấp.', truthful: true, evidenceIds: [learnerIntent.evidenceId],
    }, 400);
    expect(crossActor.statusCode).toBe(400);
    const duplicateIntent = await post(tutor, `/api/lessons/${lessonId}/evidence/upload-intent`, { operationId: randomUUID(), appealCaseId: caseId }, 201);
    const duplicate = await upload(tutor, duplicateIntent.evidenceId, firstImage);
    expect(duplicate.status()).toBe(400);
    expect((await duplicate.json()).code).toBe('INVALID_APPEAL_EVIDENCE');
    const tutorIntent = await post(tutor, `/api/lessons/${lessonId}/evidence/upload-intent`, { operationId: randomUUID(), appealCaseId: caseId }, 201);
    const tutorUpload = await upload(tutor, tutorIntent.evidenceId, secondImage);
    expect(tutorUpload.status()).toBe(201);
    expect(await tutorUpload.json()).toMatchObject({ evidenceId: tutorIntent.evidenceId, evidenceStatus: 'ready' });
    const tutorEvidence = (await get(tutor, metadataPath)).evidence.find(row => row.id === tutorIntent.evidenceId);
    expect(tutorEvidence).toMatchObject({ ownedByMe: true, purpose: 'appeal', status: 'ready' });
    const current = await get(tutor, `/api/appeals/${caseId}`);
    await post(tutor, `/api/appeals/${caseId}/responses`, {
      operationId: randomUUID(), canonicalAction: 'reconsider', expectedRevision: current.revision,
      content: 'Gia sư cung cấp ảnh mới để làm rõ diễn biến của buổi học.', truthful: true, evidenceIds: [tutorIntent.evidenceId],
    }, 201);
    const updated = await get(learner, `/api/appeals/${caseId}`);
    expect(updated.reconsiderationDeadlineAt).toBe(verdict.reconsiderationDeadlineAt);
    const reconsiderations = updated.submissions.filter(row => row.kind === 'reconsideration');
    expect(reconsiderations.map(row => row.actorRole).sort()).toEqual(['learner', 'tutor']);
    expect(reconsiderations.flatMap(row => row.evidenceIds)).toEqual(expect.arrayContaining([learnerIntent.evidenceId, tutorIntent.evidenceId]));
    const adminEvidence = await get(admin, `/api/admin/finance/disputes/${caseId}/evidence/${tutorIntent.evidenceId}`);
    expect(new URL(adminEvidence.url).hostname).toBe('127.0.0.1');
    expect(adminEvidence.id).toBe(tutorIntent.evidenceId);
    for (const id of [learnerIntent.evidenceId, tutorIntent.evidenceId]) expect(objects.has(`appeals/${id}.png`)).toBe(true);
  } finally {
    globalThis.fetch = originalFetch;
    await clock.restore();
  }
});
