import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { approve, booking, create, db, deposit, expectBound, launchedOfferings, learner, pathFor, post, total, tutor } from './s2-learner-direct-fixture.mjs';

test('desktop homework writes use native APIs, retry safely, and refresh across roles', { timeout: 180_000 }, async () => {
  const id = await create(launchedOfferings[0], 'Kiểm tra giao và nộp bài tập trên desktop.');
  await approve(id); await deposit(total);
  await post(learner, pathFor(id, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(id);
  const lesson = lessons[0].id, base = `/api/lessons/${lesson}/materials`, held = await booking(id);
  const originalFetch = globalThis.fetch, bucket = 'lesson-materials-private', objects = new Map();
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
      objects.set(key, bytes);
      await new Promise(resolve => setTimeout(resolve, 75));
      return new Response(null, { status: 200 });
    }
    if (!options.method || options.method === 'GET') return objects.has(key) ? new Response(objects.get(key)) : new Response(null, { status: 404 });
    throw new Error('Unexpected local storage operation');
  };
  const file = name => ({ name, mimeType: 'text/plain', buffer: Buffer.from(`Nội dung ${name}`) });
  const article = page => page.locator('article').filter({ has: page.getByRole('heading', { name: 'De-bai.txt', exact: true }) });
  const panel = page => page.locator('.tutor-homework-panel, .session-block--homework');
  async function read(actor, path) {
    const response = await actor.page.request.get(path, { headers: actor.headers });
    expect(response.status()).toBe(200); return response.json();
  }
  async function action(page, method, path, click, status) {
    const response = page.waitForResponse(r => r.request().method() === method && new URL(r.url()).pathname === path);
    await click(); const result = await response;
    expect(result.status(), `${method} ${path}`).toBe(status); return result;
  }
  async function failure(page, method, path, click, snapshot) {
    const before = await snapshot(), size = objects.size, requestId = `HOME-RETRY-${randomUUID()}`;
    const match = url => url.pathname === path;
    const handler = route => route.request().method() === method
      ? route.fulfill({ status: 503, headers: { 'X-Request-Id': requestId }, json: { code: 'UNAVAILABLE', message: 'Thử lại bài tập', requestId } }) : route.fallback();
    await page.route(match, handler);
    try {
      await action(page, method, path, click, 503);
      await expect(panel(page).getByRole('alert')).toContainText('Thử lại bài tập');
      await expect(panel(page).getByRole('alert')).toContainText(requestId);
      expect(await snapshot()).toEqual(before); expect(objects.size).toBe(size);
    } finally { await page.unroute(match, handler); }
  }
  async function invalidOperation(page, method, path, click) {
    const match = url => url.pathname === path;
    const handler = route => {
      const request = route.request();
      if (request.method() !== method) return route.fallback();
      if (request.headers()['content-type'].startsWith('multipart/form-data')) {
        const data = request.postData();
        const field = /(name="operationId"\r\n\r\n)[a-f0-9-]{36}/u;
        expect(data).toMatch(field);
        return route.continue({ postData: data.replace(field, '$1invalid') });
      }
      return route.continue({ postData: { ...request.postDataJSON(), operationId: 'invalid' } });
    };
    await page.route(match, handler);
    try {
      const response = await action(page, method, path, click, 400);
      const body = await response.json();
      expect(body).toMatchObject({ statusCode: 400, code: 'INVALID_INPUT', requestId: expect.any(String) });
      const messages = Array.isArray(body.message) ? body.message : [body.message];
      expect(messages.join(' ')).toContain('operationId');
      const alert = panel(page).getByRole('alert');
      await expect(alert).toContainText('Thông tin bài tập chưa hợp lệ.');
      await expect(alert).not.toContainText('operationId');
      await expect(alert).toContainText(body.requestId);
    } finally { await page.unroute(match, handler); }
  }
  try {
    const tp = tutor.page, lp = learner.page;
    await tp.goto(`/tutor/classes/${lesson}`);
    await expect(panel(tp)).toBeVisible(); await expect(panel(tp).getByRole('alert')).toHaveCount(0);
    await tp.getByRole('button', { name: 'Tạo bài tập mới' }).click();
    await tp.getByLabel('Chọn tệp đề bài').setInputFiles(file('De-bai.txt'));
    await tp.getByLabel('Hạn nộp lần đầu (giờ Việt Nam)').fill(new Date(Date.now() + 31 * 3600_000).toISOString().slice(0, 16));
    const createClick = () => tp.getByRole('button', { name: 'Giao bài tập', exact: true }).click();
    await invalidOperation(tp, 'POST', base, createClick);
    await failure(tp, 'POST', base, createClick, () => read(tutor, base));
    const assignment = await (await action(tp, 'POST', base, createClick, 201)).json();
    await expect(article(tp)).toBeVisible();
    const subs = `${base}/${assignment.id}/submissions`;
    await lp.goto(`/learner/classes/${id}?lesson=${lesson}`);
    await expect(article(lp)).toBeVisible(); await expect(panel(lp).getByRole('alert')).toHaveCount(0);
    await article(lp).getByLabel('Chọn tệp nộp lần đầu').setInputFiles(file('Lan-dau.txt'));
    const submitClick = () => article(lp).getByRole('button', { name: 'Nộp bài', exact: true }).click();
    await invalidOperation(lp, 'POST', subs, submitClick);
    await failure(lp, 'POST', subs, submitClick, () => read(learner, subs));
    const submission = await (await action(lp, 'POST', subs, submitClick, 201)).json();
    const { rows: [receipt] } = await db.query(`SELECT h.submitted_at,h.ready_at,o.created_at AS stored_at
      FROM public.homework_submissions h JOIN storage.objects o ON o.bucket_id=$2 AND o.name=h.storage_key WHERE h.id=$1`, [submission.id, bucket]);
    expect(receipt).toBeTruthy();
    expect(Date.parse(submission.submittedAt)).toBe(receipt.stored_at.getTime());
    expect(Date.parse(submission.submittedAt)).toBe(receipt.submitted_at.getTime());
    expect(Date.parse(submission.readyAt)).toBe(receipt.ready_at.getTime());
    expect(receipt.ready_at.getTime()).toBeGreaterThan(receipt.submitted_at.getTime());
    expect(Date.parse(submission.submittedAt)).toBeLessThan(Date.parse(assignment.submissionDeadlineAt));
    const work = `${subs}/${submission.id}`;
    await article(lp).getByLabel('Chọn tệp thay thế').setInputFiles(file('Thay-the.txt'));
    const replaceClick = () => article(lp).getByRole('button', { name: 'Lưu bài làm thay thế' }).click();
    await invalidOperation(lp, 'PATCH', work, replaceClick);
    await failure(lp, 'PATCH', work, replaceClick, () => read(learner, subs));
    const replacement = await (await action(lp, 'PATCH', work, replaceClick, 200)).json();
    expect(replacement).toMatchObject({ id: submission.id, contentRevision: 2 });
    await expect(article(lp)).toContainText('Thay-the.txt');
    await article(lp).getByRole('button', { name: 'Xóa bài làm', exact: true }).click();
    const deleteClick = () => article(lp).getByRole('button', { name: 'Xác nhận xóa' }).click();
    await invalidOperation(lp, 'DELETE', work, deleteClick);
    await failure(lp, 'DELETE', work, deleteClick, () => read(learner, subs));
    const deleted = await (await action(lp, 'DELETE', work, deleteClick, 200)).json();
    expect(deleted.id).toBe(submission.id);
    await expect(article(lp)).not.toContainText('Thay-the.txt');
    await article(lp).getByLabel('Chọn tệp nộp lần đầu').setInputFiles(file('Cham-diem.txt'));
    const second = await (await action(lp, 'POST', subs, submitClick, 201)).json();
    await tp.reload(); await expect(article(tp)).toContainText('Cham-diem.txt');
    const downloadPath = `${subs}/${second.id}/download`;
    await action(tp, 'GET', downloadPath, () => article(tp).getByRole('button', { name: 'Tải bài làm' }).click(), 200);
    await expect(article(tp).getByLabel('Điểm / 10')).toBeVisible();
    await lp.reload(); await expect(article(lp)).toContainText('Gia sư đã yêu cầu tải lúc');
    await expect(article(lp).getByRole('button', { name: 'Xóa bài làm' })).toHaveCount(0);
    await article(tp).getByLabel('Điểm / 10').fill('0');
    await article(tp).getByLabel('Nhận xét bài làm').fill('Cần trình bày các bước giải.');
    const gradePath = `${subs}/${second.id}/grade`;
    const gradeClick = () => article(tp).getByRole('button', { name: 'Lưu điểm và nhận xét' }).click();
    await invalidOperation(tp, 'POST', gradePath, gradeClick);
    await failure(tp, 'POST', gradePath, gradeClick, () => read(tutor, subs));
    const graded = await (await action(tp, 'POST', gradePath, gradeClick, 200)).json();
    expect(graded).toMatchObject({ score: 0, feedback: 'Cần trình bày các bước giải.' });
    await lp.reload(); await expect(article(lp)).toContainText('0/10');
    await expect(article(lp)).toContainText('Cần trình bày các bước giải.');
    await tp.reload(); await expect(article(tp)).toContainText('0/10');
    await article(tp).getByRole('button', { name: 'Sửa điểm và nhận xét' }).click();
    await article(tp).getByLabel('Nhận xét bài làm').fill('Đã sửa nhận xét, vẫn giữ điểm không.');
    const edited = await (await action(tp, 'POST', gradePath, gradeClick, 200)).json();
    expect(edited).toMatchObject({ score: 0, feedback: 'Đã sửa nhận xét, vẫn giữ điểm không.', revision: 2 });
    // Change only the disposable fixture's cutoff, after the accepted initial receipt.
    await db.query('BEGIN');
    try {
      await db.query('SET LOCAL session_replication_role = replica');
      await db.query('UPDATE tnm_private.lesson_material_uploads SET submission_deadline_at=$2 WHERE id=$1', [assignment.id, new Date(Date.now() - 1000)]);
      await db.query('COMMIT');
    } catch (error) { await db.query('ROLLBACK'); throw error; }
    await lp.reload();
    await expect(article(lp)).toContainText('Đã sửa nhận xét, vẫn giữ điểm không.');
    await article(lp).getByLabel('Chọn tệp nộp lại').setInputFiles(file('Nop-lai.txt'));
    const next = await (await action(lp, 'POST', subs, () => article(lp).getByRole('button', { name: 'Nộp lại', exact: true }).click(), 201)).json();
    expect(next).toMatchObject({ attemptKind: 'resubmission', attemptNumber: second.attemptNumber + 1, grade: null });
    expect(next.id).not.toBe(second.id);
    const { rows: [cutoff] } = await db.query('SELECT submission_deadline_at FROM tnm_private.lesson_material_uploads WHERE id=$1', [assignment.id]);
    expect(Date.parse(next.submittedAt)).toBeGreaterThanOrEqual(cutoff.submission_deadline_at.getTime());
    await tp.reload(); await expect(article(tp)).toContainText('Nop-lai.txt');
    const newRow = article(tp).locator('.tutor-homework-card').filter({ hasText: 'Nop-lai.txt' });
    await action(tp, 'GET', `${subs}/${next.id}/download`, () => newRow.getByRole('button', { name: 'Tải bài làm' }).click(), 200);
    await newRow.getByLabel('Điểm / 10').fill('8');
    await newRow.getByLabel('Nhận xét bài làm').fill('Đã tiến bộ.');
    const newGrade = await (await action(tp, 'POST', `${subs}/${next.id}/grade`, () => newRow.getByRole('button', { name: 'Lưu điểm và nhận xét' }).click(), 200)).json();
    expect(newGrade).toMatchObject({ score: 8, feedback: 'Đã tiến bộ.', revision: 1 });
    const history = await read(learner, subs);
    expect(history.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: second.id, attemptKind: 'initial', grade: expect.objectContaining({ score: 0, revision: 2 }) }),
      expect.objectContaining({ id: next.id, attemptKind: 'resubmission', attemptNumber: next.attemptNumber, grade: expect.objectContaining({ score: 8, revision: 1 }) }),
    ]));
    const firstPage = await read(learner, `${subs}?page=1&limit=1`);
    const secondPage = await read(learner, `${subs}?page=2&limit=1`);
    expect(firstPage).toMatchObject({ page: 1, limit: 1, hasMore: true });
    expect(secondPage).toMatchObject({ page: 2, limit: 1, hasMore: false });
    expect([...firstPage.items, ...secondPage.items].map(item => item.id).sort()).toEqual([second.id, next.id].sort());
    await lp.reload(); await expect(article(lp)).toContainText('0/10'); await expect(article(lp)).toContainText('8/10');
    expect(await booking(id)).toEqual(held);
  } finally { globalThis.fetch = originalFetch; }
});
