import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { approve, create, db, deposit, expectBound, launchedOfferings, learner, pathFor, post, total, tutor } from './s2-learner-direct-fixture.mjs';

test('native schedule homework mirrors learner and tutor lesson panels', { timeout: 150_000 }, async () => {
  const id = await create(launchedOfferings[0], 'Đối chiếu bài tập giữa lịch học và chi tiết lớp.');
  await approve(id); await deposit(total);
  await post(learner, pathFor(id, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(id);
  const lesson = lessons[0], base = `/api/lessons/${lesson.id}/materials`;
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
      objects.set(key, bytes); return new Response(null, { status: 200 });
    }
    if (!options.method || options.method === 'GET') return objects.has(key) ? new Response(objects.get(key)) : new Response(null, { status: 404 });
    throw new Error('Unexpected local storage operation');
  };
  const file = name => ({ name, mimeType: 'text/plain', buffer: Buffer.from(`Nội dung ${name}`) });
  const article = page => page.locator('article').filter({ has: page.getByRole('heading', { name: 'De-bai.txt', exact: true }) });
  async function action(page, method, path, click, status) {
    const pending = page.waitForResponse(r => r.request().method() === method && new URL(r.url()).pathname === path);
    await click(); const response = await pending; expect(response.status()).toBe(status); return response;
  }
  async function openSchedule() {
    const page = learner.page;
    await page.goto('/learner/schedule');
    const event = page.locator('.weekly-timeline').getByRole('button', { name: new RegExp(lesson.starts_at.toISOString().slice(0, 10)) });
    await expect(event).toHaveCount(1); await event.click();
    const dialog = page.getByRole('dialog');
    const link = dialog.getByRole('link', { name: 'Mở chi tiết lớp học' });
    await expect(link).toHaveAttribute('href', `/learner/classes/${id}?lesson=${lesson.id}&source=request`);
    return { dialog, link };
  }
  try {
    const lp = learner.page, tp = tutor.page;
    await tp.goto(`/tutor/classes/${lesson.id}`);
    await tp.getByRole('button', { name: 'Tạo bài tập mới' }).click();
    await tp.getByLabel('Chọn tệp đề bài').setInputFiles(file('De-bai.txt'));
    await tp.getByLabel('Hạn nộp lần đầu (giờ Việt Nam)').fill(new Date(Date.now() + 31 * 3600_000).toISOString().slice(0, 16));
    const assignment = await (await action(tp, 'POST', base, () => tp.getByRole('button', { name: 'Giao bài tập', exact: true }).click(), 201)).json();
    const subs = `${base}/${assignment.id}/submissions`;
    await expect(article(tp)).toContainText('Chưa có bài làm.');
    await lp.clock.setFixedTime(lesson.starts_at);
    let { dialog, link } = await openSchedule();
    const read = lp.waitForResponse(r => r.request().method() === 'GET' && new URL(r.url()).pathname === base && r.ok());
    await link.click();
    await expect(lp).toHaveURL(url => url.pathname === `/learner/classes/${id}` &&
      url.searchParams.get('lesson') === lesson.id && url.searchParams.get('source') === 'request');
    await read;
    await expect(article(lp)).toContainText('Chưa có bài làm.');
    ({ dialog } = await openSchedule());
    if (await dialog.getByText('Gia sư chưa đính kèm tài liệu cho buổi học này.').isVisible()) {
      console.log('SCHEDULE_BASELINE: false empty materials message despite native homework assignment');
    }
    await expect(dialog.getByRole('heading', { name: 'De-bai.txt', exact: true })).toBeVisible();
    await expect(dialog).toContainText('Chưa có bài làm.');
    await dialog.getByRole('button', { name: /Đóng/ }).click();
    await lp.goto(`/learner/classes/${id}?lesson=${lesson.id}&source=request`);
    await article(lp).getByLabel('Chọn tệp nộp lần đầu').setInputFiles(file('Bai-lam.txt'));
    const submission = await (await action(lp, 'POST', subs, () => article(lp).getByRole('button', { name: 'Nộp bài', exact: true }).click(), 201)).json();
    await expect(article(lp)).toContainText('Đang chờ chấm');
    await tp.reload(); await expect(article(tp)).toContainText('Đang chờ chấm');
    ({ dialog } = await openSchedule()); await expect(dialog).toContainText('Đang chờ chấm');
    await tp.bringToFront();
    await action(tp, 'GET', `${subs}/${submission.id}/download`, () => article(tp).getByRole('button', { name: 'Tải bài làm' }).click(), 200);
    await article(tp).getByLabel('Điểm / 10').fill('0');
    await article(tp).getByLabel('Nhận xét bài làm').fill('Cần trình bày các bước.');
    await action(tp, 'POST', `${subs}/${submission.id}/grade`, () => article(tp).getByRole('button', { name: 'Lưu điểm và nhận xét' }).click(), 200);
    await expect(article(tp)).toContainText('0/10');
    await lp.reload(); ({ dialog } = await openSchedule()); await expect(dialog).toContainText('0/10');
    await dialog.getByRole('link', { name: 'Mở chi tiết lớp học' }).click();
    await expect(article(lp)).toContainText('0/10');
  } finally { globalThis.fetch = originalFetch; }
});
