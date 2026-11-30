import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { build, preview } from 'vite';

const staging = process.env.TNM_HW_WEB_STAGING === '1';
const learnerId = '19bbbebe-c532-4096-b9d0-221dd9ec17ee';
const tutorId = 'ac46e1f1-d562-49f8-b5fa-8b31fe77a4fd';
const sessionId = '1ee73c92-78b3-4bfa-b749-76dc764bcc4f';
const local = { lesson: randomUUID(), secondLesson: randomUUID(), classPost: randomUUID(), relationship: randomUUID() };

async function stagingFixture() {
  const { launch, loadFixtures, readStaging } = await import('../../api/test/class-lifecycle-journey-staging.mjs');
  const { tutor, learner } = loadFixtures();
  const fixture = await readStaging(`SELECT l.id AS lesson, r.id AS relationship, r.class_post_id AS "classPost"
    FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
    JOIN public.tutoring_requests r ON r.id=l.request_id JOIN public.class_posts p ON p.id=r.class_post_id
    WHERE t.user_id=$1 AND l.learner_id=$2 AND r.status='accepted' AND l.status IN ('scheduled','completed') AND p.status='matched'
    ORDER BY l.starts_at,l.id LIMIT 1`, tutor.userId, learner.userId);
  assert.ok(fixture, 'No matched Class Post with an eligible lesson for the isolated Staging QA pair');
  const apiPort = 39249;
  const { app } = await launch('status', apiPort, 'dist/');
  return { ...fixture, tutor, learner, apiPort, app };
}

function webFixture() {
  const files = new Map();
  const submissions = [];
  const reads = [];
  const originalName = body => body.match(/name="originalName"\r\n\r\n([^\r\n]+)/)[1];
  let assignment;
  let failedDownload = false;
  const timestamp = '2026-11-30T10:00:00Z';
  const date = { starts_at: timestamp, ends_at: '2026-11-30T11:00:00Z' };
  const row = { id: local.lesson, ...date, learner_id: learnerId, tutor_id: tutorId, request_id: local.relationship,
    status: 'completed', learning_title_snapshot: 'Kiểm thử bài tập', format: 'online', fee_per_session_minor: '10000000' };
  const attach = async (page, role) => {
    await page.route('**/api/**', route => {
      const request = route.request();
      const method = request.method();
      const { pathname, searchParams } = new URL(request.url());
      const send = (json, status = 200) => route.fulfill({ json, status });
      const user = { id: role === 'tutor' ? tutorId : learnerId, role, status: 'active', display_name: `Browser ${role}` };
      if (pathname === '/api/auth/me') return send({ user, context: { accountId: user.id, context: sessionId } });
      if (pathname === '/api/auth/csrf/session') return send({ csrfToken: 'homework-fixture-csrf' });
      if (pathname === '/api/users/me/profile') return send(user);
      if (pathname === '/api/tutors/me/profile') return send({ id: tutorId, moderation_status: 'approved' });
      if (pathname === `/api/classes/${local.classPost}`) return send({ id: local.classPost, request_id: local.relationship, status: 'matched', title: 'Kiểm thử bài tập' });
      if (pathname === `/api/requests/${local.relationship}`) return send({ id: local.relationship, tutor_id: tutorId, learner_id: learnerId, status: 'accepted', ...date });
      if (pathname === '/api/lessons') {
        const fullClass = searchParams.get('relationshipId') === local.relationship;
        const rows = fullClass ? [row, { ...row, id: local.secondLesson, starts_at: '2026-11-30T12:00:00Z', ends_at: '2026-11-30T13:00:00Z' }] : [row];
        return send({ data: rows, meta: { page: 1, limit: 20, hasMore: false } });
      }
      const materials = `/api/lessons/${local.lesson}/materials`;
      if (pathname === `/api/lessons/${local.secondLesson}/materials` && method === 'GET') return send({ items: [] });
      if (pathname === materials && method === 'GET') return send({ items: assignment ? [assignment] : [] });
      if (pathname === materials && method === 'POST') {
        assert.equal(role, 'tutor');
        assert.equal(request.headers()['x-csrf-token'], 'homework-fixture-csrf');
        assert.match(request.postData(), /name="submissionDeadlineAt"\r\n\r\n[^\r\n]+\+07:00/);
        assignment = { id: randomUUID(), kind: 'homework', originalName: originalName(request.postData()), submissionDeadlineAt: timestamp };
        return send(assignment, 201);
      }
      const base = assignment && `${materials}/${assignment.id}/submissions`;
      if (base && pathname === base && method === 'GET') {
        const active = submissions.at(-1);
        const canSubmit = role === 'learner' && (!active || active.grade !== null);
        return send({ items: submissions.map(item => ({ ...item, canEdit: role === 'learner' && !item.tutorDownloadRequestedAt,
          canDelete: role === 'learner' && !item.tutorDownloadRequestedAt, canGrade: role === 'tutor' && Boolean(item.tutorDownloadRequestedAt) })), page: 1, limit: 20, hasMore: false,
          submissionState: { canSubmit, kind: canSubmit ? active ? 'resubmission' : 'initial' : null, awaitingGrade: Boolean(active && active.grade === null) } });
      }
      if (base && pathname === base && method === 'POST') {
        assert.equal(role, 'learner');
        assert.doesNotMatch(request.postData(), /name="attemptKind"/);
        const name = originalName(request.postData());
        const submission = { id: randomUUID(), originalName: name, readyAt: timestamp, submittedAt: timestamp, attemptKind: submissions.length ? 'resubmission' : 'initial',
          attemptNumber: submissions.length + 1, contentRevision: 1, tutorDownloadRequestedAt: null, grade: null };
        files.set(submission.id, name);
        submissions.push(submission);
        return send(submission, 201);
      }
      if (base && pathname.startsWith(`${base}/`)) {
        const [id, suffix] = pathname.slice(base.length + 1).split('/');
        const submission = submissions.find(item => item.id === id);
        assert.ok(submission);
        if (suffix === 'download') {
          assert.equal(role, 'tutor');
          reads.push(method);
          submission.tutorDownloadRequestedAt = timestamp;
          if (!failedDownload) {
            failedDownload = true;
            return send({ code: 'UNAVAILABLE', message: 'Storage đang bận' }, 503);
          }
          return route.fulfill({ contentType: 'application/pdf',
            headers: { 'content-disposition': `attachment; filename="${files.get(id)}"` }, body: 'fixture' });
        }
        if (suffix === 'grade') {
          const { score, feedback, expectedRevision } = request.postDataJSON();
          assert.equal(role, 'tutor');
          assert.equal(expectedRevision, submission.grade?.revision ?? 0);
          submission.grade = { score, feedback, gradedAt: timestamp, revision: expectedRevision + 1 };
          return send(submission.grade);
        }
        if (method === 'PATCH') {
          assert.match(request.postData(), /name="expectedRevision"\r\n\r\n1/);
          submission.contentRevision++;
          submission.originalName = originalName(request.postData());
          files.set(id, submission.originalName);
          return send(submission);
        }
        if (method === 'DELETE') {
          assert.equal(request.postDataJSON().expectedRevision, submission.contentRevision);
          submissions.splice(submissions.indexOf(submission), 1);
          return route.fulfill({ status: 204 });
        }
      }
      return send({ data: [], meta: { page: 1, limit: 20, hasMore: false } });
    });
  };
  return { ...local, attach, reads };
}

function deadlineInput() {
  // datetime-local represents a Vietnam wall time, independent of browser TZ.
  return new Date(Date.now() + 11 * 60 * 60_000).toISOString().slice(0, 16);
}

async function pdf(label) {
  if (!staging) return Buffer.from('%PDF-1.4\nBrowser fixture');
  const { PDFDocument } = createRequire(new URL('../../api/package.json', import.meta.url))('pdf-lib');
  const document = await PDFDocument.create();
  document.addPage().drawText(`TutorNearMe Staging Web QA - ${label}`, { size: 15 });
  return Buffer.from(await document.save());
}

async function login(page, account, path) {
  await page.goto(`/login?redirect=${encodeURIComponent(path)}`);
  await page.getByPlaceholder('Email hoặc +84…').fill(account.email);
  await page.getByPlaceholder('Nhập mật khẩu', { exact: true }).fill(account.password);
  await page.getByLabel('Vai trò (bắt buộc khi khôi phục)').selectOption(account.role);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await page.waitForURL(url => !url.pathname.startsWith('/login'), { timeout: 25000 });
}

test(`HW Web ${staging ? 'local API + Supabase Staging' : 'Chromium contract fixture'} · both roles, refreshed tab and score zero`, { timeout: 180_000 }, async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'tnm-homework-ui-'));
  let server, browser, fixture;
  try {
    fixture = staging ? await stagingFixture() : webFixture();
    const config = { mode: 'production', define: { 'import.meta.env.VITE_DATA_MODE': '"API"' }, build: { outDir, reportCompressedSize: false }, logLevel: 'error' };
    await build(config);
    server = await preview({ ...config, preview: { host: '127.0.0.1', port: staging ? 5173 : 0, strictPort: true,
      ...(staging ? { proxy: { '/api': { target: `http://127.0.0.1:${fixture.apiPort}`, changeOrigin: false } } } : {}) } });
    const baseURL = `http://127.0.0.1:${server.httpServer.address().port}`;
    browser = await chromium.launch({ headless: true });
    const learnerContext = await browser.newContext({ baseURL, timezoneId: 'America/Los_Angeles' });
    const tutorContext = await browser.newContext({ baseURL, acceptDownloads: true });
    const learner = await learnerContext.newPage();
    const otherTab = await learnerContext.newPage();
    const tutor = await tutorContext.newPage();
    const learnerPath = `/learner/classes/${fixture.classPost}`;
    const tutorPath = `/tutor/classes/${fixture.lesson}`;
    if (staging) await Promise.all([login(learner, fixture.learner, learnerPath), login(tutor, fixture.tutor, tutorPath)]);
    else await Promise.all([fixture.attach(learner, 'learner'), fixture.attach(otherTab, 'learner'), fixture.attach(tutor, 'tutor')]);
    const errors = [];
    for (const page of [learner, otherTab, tutor]) page.on('pageerror', error => errors.push(error.name));
    const classLessons = tutor.waitForResponse(response => {
      const url = new URL(response.url());
      return url.pathname === '/api/lessons' && url.searchParams.get('relationshipId') === fixture.relationship && response.ok();
    }, { timeout: 25000 });
    await tutor.goto(tutorPath);
    assert.ok((await (await classLessons).json()).data.length > 1);
    if (!staging) {
      const secondMaterials = tutor.waitForResponse(response => new URL(response.url()).pathname === `/api/lessons/${local.secondLesson}/materials` && response.ok());
      await tutor.getByRole('tab', { name: 'Buổi 2', exact: true }).click();
      await secondMaterials;
      await tutor.getByRole('tab', { name: 'Buổi 1', exact: true }).click();
    }
    const assignmentName = `HW-Web-${randomUUID()}.pdf`;
    const file = async name => ({ name, mimeType: 'application/pdf', buffer: await pdf(name) });
    const created = tutor.waitForResponse(response => new URL(response.url()).pathname === `/api/lessons/${fixture.lesson}/materials`
      && response.request().method() === 'POST');
    await tutor.getByRole('button', { name: 'Tạo bài tập mới' }).click({ timeout: 25000 });
    await tutor.getByLabel('Chọn tệp đề bài').setInputFiles(await file(assignmentName));
    await tutor.getByLabel('Hạn nộp lần đầu (giờ Việt Nam)').fill(deadlineInput());
    await tutor.getByRole('button', { name: 'Giao bài tập', exact: true }).click();
    await expect(tutor.getByText('Đã giao bài tập.', { exact: true })).toBeVisible({ timeout: 25000 });
    const assignmentId = (await (await created).json()).id;
    const assignment = page => page.locator('article').filter({ has: page.getByRole('heading', { name: assignmentName, exact: true }) });
    const enterLesson = async page => {
      const listing = staging && page.waitForResponse(response => {
        const url = new URL(response.url());
        return url.pathname === '/api/lessons' && url.searchParams.get('requestId') === fixture.relationship && response.ok();
      }, { timeout: 25000 });
      await page.goto(learnerPath);
      if (listing) {
        const { data } = await (await listing).json();
        const lessonIndex = data.sort((left, right) => Date.parse(left.starts_at) - Date.parse(right.starts_at)).findIndex(item => item.id === fixture.lesson);
        assert.ok(lessonIndex >= 0, 'Learner list omits matched lesson');
        await page.getByRole('button', { name: `Buổi ${lessonIndex + 1}`, exact: true }).click();
      }
      await expect(assignment(page)).toBeVisible({ timeout: 25000 });
    };
    await enterLesson(learner);
    await enterLesson(otherTab);
    const first = assignment(learner);
    await first.getByLabel('Chọn tệp nộp lần đầu').setInputFiles(await file('Bai-ban-dau.pdf'));
    await first.getByRole('button', { name: 'Nộp bài', exact: true }).click();
    await expect(first.getByText('Đang chờ chấm')).toBeVisible({ timeout: 25000 });
    const replace = first.getByLabel('Chọn tệp thay thế');
    const replacement = await file('Bai-da-sua.pdf');
    await replace.setInputFiles(replacement);
    await first.getByRole('button', { name: 'Lưu bài làm thay thế' }).click();
    await expect(first.getByText(/Bai-da-sua.pdf · Đã nộp/)).toBeVisible({ timeout: 25000 });
    if (!staging) assert.deepEqual(fixture.reads, []);
    await tutor.reload();
    const assigned = assignment(tutor);
    const download = assigned.getByRole('button', { name: 'Tải bài làm' });
    await expect(download).toBeVisible({ timeout: 25000 });
    if (!staging) {
      assert.deepEqual(fixture.reads, []);
      await download.click();
      await expect(assigned.getByRole('alert')).toHaveText('Storage đang bận');
      await expect(assigned.getByText(/Gia sư đã yêu cầu tải lúc/)).toBeVisible();
    }
    const downloaded = tutor.waitForEvent('download');
    await download.click();
    const savedFile = await downloaded;
    assert.equal(savedFile.suggestedFilename(), 'Bai-da-sua.pdf');
    if (staging) assert.deepEqual(await readFile(await savedFile.path()), replacement.buffer);
    if (!staging) assert.deepEqual(fixture.reads, ['GET', 'GET']);
    await otherTab.bringToFront();
    await enterLesson(otherTab);
    const second = assignment(otherTab);
    await expect(second.getByText(/Gia sư đã yêu cầu tải lúc/)).toBeVisible({ timeout: 25000 });
    await expect(second.getByRole('button', { name: 'Xóa bài làm' })).toHaveCount(0);
    await expect(second.getByRole('button', { name: 'Nộp lại', exact: true })).toHaveCount(0);
    await assigned.getByLabel('Điểm / 10').fill('0');
    await assigned.getByLabel('Nhận xét bài làm').fill('Cần trình bày các bước giải.');
    await assigned.getByRole('button', { name: 'Lưu điểm và nhận xét' }).click();
    await expect(assigned.getByText('0/10')).toBeVisible({ timeout: 25000 });
    await assigned.getByRole('button', { name: 'Sửa điểm và nhận xét' }).click();
    await assigned.getByLabel('Nhận xét bài làm').fill('Cần bổ sung từng bước giải.');
    await assigned.getByRole('button', { name: 'Lưu điểm và nhận xét' }).click();
    await expect(assigned.getByText('Cần bổ sung từng bước giải.')).toBeVisible({ timeout: 25000 });
    await enterLesson(otherTab);
    await expect(second.getByText('0/10')).toBeVisible({ timeout: 25000 });
    await expect(second.getByText('Cần bổ sung từng bước giải.')).toBeVisible();
    await second.getByLabel('Chọn tệp nộp lại').setInputFiles(await file('Bai-nop-lai.pdf'));
    await second.getByRole('button', { name: 'Nộp lại', exact: true }).click();
    await expect(second.getByText(/Bai-nop-lai.pdf · Đã nộp/)).toBeVisible({ timeout: 25000 });
    await second.getByRole('button', { name: 'Xóa bài làm', exact: true }).click();
    await second.getByRole('button', { name: 'Xác nhận xóa' }).click();
    await expect(second.getByText('Đã xóa bài làm.')).toBeVisible({ timeout: 25000 });
    await expect(second.getByRole('button', { name: 'Nộp lại', exact: true })).toBeVisible();
    assert.deepEqual(errors, []);
    if (staging) console.info(`Staging HW browser fixture lesson=${fixture.lesson} assignment=${assignmentId} at=${new Date().toISOString()}`);
  } finally {
    await browser?.close();
    await server?.close();
    await fixture?.app?.close();
    await rm(outDir, { recursive: true, force: true });
  }
});
