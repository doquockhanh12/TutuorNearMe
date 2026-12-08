import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const learner = '10000000-0000-4000-8000-000000000001';
const tutor = 'f2400000-0000-4000-8000-000000000001';
const classId = 'f2400000-0000-4000-8000-000000000002';
const relationship = 'f2400000-0000-4000-8000-000000000003';
const lesson = 'f2400000-0000-4000-8000-000000000004';
const assignment = 'f2400000-0000-4000-8000-000000000005';
const submission = 'f2400000-0000-4000-8000-000000000006';
const appeal = 'f2400000-0000-4000-8000-000000000007';
const timestamp = '2026-11-23T10:00:00Z';
const meta = { page: 1, limit: 20, hasMore: false };
const classPath = '/learner/classes/' + classId;
const classAPI = '/api/classes/' + classId;
const marker = 'tnm-output-probe';
const fixtureText = label => `${label} <${marker}>Nhóm A & "nhóm B"</${marker}>`;
let browser;

before(async () => { browser = await browserFixture(); });
after(async () => { await browser?.close(); });

async function servedJson(page, responses) {
  const reads = new Map();
  await page.route(url => Object.hasOwn(responses, url.pathname), async route => {
    const path = new URL(route.request().url()).pathname;
    assert.equal(route.request().method(), 'GET');
    reads.set(path, (reads.get(path) || 0) + 1);
    await route.fulfill({ json: responses[path] });
  });
  return reads;
}

async function assertPlainText(page, locator, expected) {
  await expect(locator).toBeVisible();
  assert.equal(await locator.textContent(), expected);
  await expect(page.locator(marker)).toHaveCount(0);
}

test('CC-SEC-01 tutor biography survives a reread as plain text', async () => {
  const bio = fixtureText('Tiểu sử gia sư');
  const endpoint = '/api/tutors/' + tutor;
  const { context, page, pageErrors } = await scenario(browser, { role: 'learner' });
  try {
    const reads = await servedJson(page, { [endpoint]: { id: tutor, name: 'Gia sư tổng hợp', bio } });
    await page.goto('/tutors/' + tutor);
    const text = page.locator('#profile-introduction').getByText(bio, { exact: true });
    await assertPlainText(page, text, bio);
    await page.reload();
    await assertPlainText(page, text, bio);
    assert.equal(reads.get(endpoint), 2);
    assert.deepEqual(pageErrors, []);
  } finally { await context.close(); }
});

test('CC-SEC-01 class title is plain text on the owner list and class detail', async () => {
  const title = fixtureText('Tiêu đề tin lớp');
  const row = { id: classId, status: 'open', title, format: 'online', feePerSessionMinor: '180000', currency: 'VND',
    disciplines: { name: 'Toán' }, created_at: timestamp, moderation_status: 'approved' };
  const { context, page, pageErrors } = await scenario(browser, { role: 'learner' });
  try {
    const reads = await servedJson(page, { '/api/classes': { data: [row], meta }, [classAPI]: row });
    await page.goto('/learner/my-classes');
    const card = page.locator('.learner-owned-card').filter({ hasText: title });
    await assertPlainText(page, card.getByRole('heading', { name: title, exact: true }), title);
    await card.getByRole('link', { name: 'Xem chi tiết lớp' }).click();
    await assertPlainText(page, page.getByRole('heading', { name: title, level: 1, exact: true }), title);
    await page.reload();
    await assertPlainText(page, page.getByRole('heading', { name: title, level: 1, exact: true }), title);
    assert.equal(reads.get('/api/classes'), 1);
    assert.equal(reads.get(classAPI), 2);
    assert.deepEqual(pageErrors, []);
  } finally { await context.close(); }
});

test('CC-SEC-01 homework feedback remains plain text beside the actual score', async () => {
  const feedback = fixtureText('Nhận xét bài tập');
  const materials = '/api/lessons/' + lesson + '/materials';
  const submissions = materials + '/' + assignment + '/submissions';
  const { context, page, pageErrors } = await scenario(browser, { role: 'learner' });
  try {
    const reads = await servedJson(page, {
      [classAPI]: { id: classId, request_id: relationship, title: 'Lớp có bài tập', status: 'matched' },
      ['/api/requests/' + relationship]: { id: relationship, status: 'accepted', learner_id: learner, tutor_id: tutor },
      '/api/lessons': { meta, data: [{ id: lesson, request_id: relationship, status: 'completed', learner_id: learner, tutor_id: tutor,
        starts_at: timestamp, ends_at: '2026-11-23T10:45:00Z', learning_title_snapshot: 'Buổi chữa bài tập', format: 'online' }] },
      [materials]: { items: [{ id: assignment, kind: 'homework', originalName: 'de-bai.pdf', submissionDeadlineAt: timestamp }] },
      [submissions]: { ...meta, items: [{ id: submission, originalName: 'bai-lam.pdf', attemptKind: 'initial', attemptNumber: 1,
        submittedAt: timestamp, contentRevision: 1, grade: { score: 8, revision: 1, feedback } }] },
    });
    await page.goto(classPath);
    const work = page.locator('.session-homework-card').filter({ has: page.getByRole('heading', { name: 'Bài nộp lần đầu' }) });
    const text = work.getByText(feedback, { exact: true });
    await assertPlainText(page, text, feedback);
    await expect(work.getByText('8/10', { exact: true })).toBeVisible();
    await page.reload();
    await assertPlainText(page, text, feedback);
    assert.equal(reads.get(submissions), 2);
    assert.deepEqual(pageErrors, []);
  } finally { await context.close(); }
});

test('CC-SEC-01 appeal history and the reflected form value keep all characters literal', async () => {
  const submitted = fixtureText('Giải trình đã lưu');
  const fromLink = fixtureText('Giải trình điền sẵn');
  const { context, page, pageErrors } = await scenario(browser, { role: 'learner' });
  try {
    const reads = await servedJson(page, {
      '/api/appeals': { data: [{ id: appeal, issueId: classId, accountId: learner, reason: 'exceptional',
        content: submitted, status: 'pending', createdAt: timestamp, evidence: [], responses: [] }], meta },
      '/api/appeals/issues': { data: [], meta },
    });
    const params = new URLSearchParams({ reason: fromLink, targetId: classId, targetType: 'class_post', title: fixtureText('Tin lớp được dẫn') });
    await page.goto('/appeals?' + params);
    const text = page.locator('.appeal-record-body').getByText(submitted, { exact: true });
    await assertPlainText(page, text, submitted);
    await expect(page.getByRole('textbox', { name: 'Nội dung giải trình' })).toHaveValue(fromLink);
    await page.reload();
    await assertPlainText(page, text, submitted);
    await expect(page.getByRole('textbox', { name: 'Nội dung giải trình' })).toHaveValue(fromLink);
    assert.equal(reads.get('/api/appeals'), 2);
    assert.deepEqual(pageErrors, []);
  } finally { await context.close(); }
});

test('CC-SEC-01 Admin moderation views preserve the stored class title and appeal content', async () => {
  const title = fixtureText('Tiêu đề tin lớp');
  const content = fixtureText('Giải trình đã lưu');
  const classRow = { id: classId, title, status: 'open', moderation_status: 'pending', created_at: timestamp };
  const appealRow = { id: appeal, reason: 'exceptional', status: 'pending', created_at: timestamp };
  const { context, page, pageErrors } = await scenario(browser, { role: 'admin' });
  try {
    const reads = await servedJson(page, {
      '/api/admin/classes': { data: [classRow], meta },
      ['/api/admin/classes/' + classId + '/moderation']: classRow,
      '/api/admin/appeals': { data: [appealRow], meta },
      ['/api/admin/appeals/' + appeal]: { ...appealRow, content },
    });
    await page.goto('/admin/classes');
    await assertPlainText(page, page.getByRole('cell', { name: title, exact: true }), title);
    await page.getByRole('button', { name: 'Xem', exact: true }).click();
    await assertPlainText(page, page.locator('dd').getByText(title, { exact: true }), title);
    await page.goto('/admin/appeals');
    await page.getByRole('button', { name: 'Xem', exact: true }).click();
    await assertPlainText(page, page.locator('dd').getByText(content, { exact: true }), content);
    assert.equal(reads.get('/api/admin/classes/' + classId + '/moderation'), 1);
    assert.equal(reads.get('/api/admin/appeals/' + appeal), 1);
    assert.deepEqual(pageErrors, []);
  } finally { await context.close(); }
});
