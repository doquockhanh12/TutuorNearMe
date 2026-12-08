import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const tutorId = 'f2100000-0000-4000-8000-000000000001';
const offeringId = 'f2100000-0000-4000-8000-000000000002';
const documentId = 'f2100000-0000-4000-8000-000000000005';
const videoId = 'f2100000-0000-4000-8000-000000000006';
const hiddenId = 'f2100000-0000-4000-8000-000000000007';
const path = `/api/tutors/${tutorId}`;
const offeringPath = `${path}/offerings/${offeringId}`;
const profileRoute = `/tutors/${tutorId}?offering=${offeringId}`;
const meta = { page: 1, limit: 20, hasMore: false };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aDYsAAAAASUVORK5CYII=', 'base64');
const tutor = { id: tutorId, displayName: 'Gia sư học liệu kiểm thử', rating: { average: null, count: 0 }, bio: 'Bài học <nhóm kỹ năng>' };

let browser;
before(async () => { browser = await browserFixture(); });
after(async () => { await browser?.close(); });

async function isolatedProfile(context, { status = 200 } = {}) {
  await context.route(`**${offeringPath}`, route => route.fulfill({ status, json: status === 200 ? {
    id: offeringId, title: 'Gói học đã công bố', description: 'Gói học tổng hợp', tutor,
    discipline: { id: videoId, name: 'Môn thử nghiệm' }, educationLevels: [], topics: [], skillLevels: [],
    formats: ['online'], sessionMinutes: 45, feePerSessionMinor: '180000', currency: 'VND', schedule: null,
  } : { code: 'IDENTITY_VERIFICATION_REQUIRED' } }));
}

test('FIND/MEDIA desktop opens approved credential and video using account-scoped same-origin reads', async () => {
  const { context, page, pageErrors } = await scenario(browser, { role: 'learner' });
  try {
    await isolatedProfile(context);
    const bytes = await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 32;
      canvas.height = 32;
      const drawing = canvas.getContext('2d');
      const stream = canvas.captureStream(20);
      const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
      const chunks = [];
      recorder.ondataavailable = event => chunks.push(event.data);
      const result = new Promise(resolve => { recorder.onstop = resolve; });
      recorder.start();
      for (const color of ['blue', 'green', 'white']) {
        drawing.fillStyle = color;
        drawing.fillRect(0, 0, 32, 32);
        await new Promise(resolve => setTimeout(resolve, 70));
      }
      recorder.stop();
      await result;
      stream.getTracks().forEach(track => track.stop());
      return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()));
    });
    const webm = Buffer.from(bytes);
    assert.ok(webm.length > 0);
    await context.route(`**${path}/documents?*`, route => route.fulfill({ json: { data: [
      { id: documentId, issuer: 'Đơn vị cấp kiểm thử', documentType: 'certificate', mimeType: 'image/png', sizeBytes: png.length, contentModerationStatus: 'approved', authenticityStatus: 'unverified' },
      { id: hiddenId, issuer: 'Chứng chỉ chưa duyệt', documentType: 'certificate', mimeType: 'image/png', contentModerationStatus: 'pending_review' },
    ], meta } }));
    await context.route(`**${path}/videos?*`, route => route.fulfill({ json: { data: [
      { id: videoId, title: 'Video kỹ năng đã công bố', status: 'approved', published: true, mimeType: 'video/webm', sizeBytes: webm.length },
      { id: hiddenId, title: 'Video đã ẩn', status: 'approved', published: false, mimeType: 'video/webm', sizeBytes: webm.length },
    ], meta } }));
    const mediaReads = [];
    const capture = (route, kind) => {
      const headers = route.request().headers();
      mediaReads.push({ kind, account: headers['x-account-id'], context: headers['x-account-context'], range: headers.range });
    };
    await context.route(`**${path}/documents/${documentId}/content`, route => {
      capture(route, 'document');
      return route.fulfill({ body: png, contentType: 'image/png' });
    });
    await context.route(`**${path}/videos/${videoId}/access`, route => {
      capture(route, 'video');
      return route.fulfill({ status: 206, body: webm, contentType: 'video/webm', headers: {
        'Content-Range': `bytes 0-${webm.length - 1}/${webm.length}`, 'Accept-Ranges': 'bytes',
      } });
    });
    await page.goto(profileRoute);
    await expect(page.getByText(tutor.bio, { exact: true })).toBeVisible();
    await expect(page.locator('nhóm')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Chứng chỉ đã công bố' })).toBeVisible();
    await expect(page.getByText('Đơn vị cấp kiểm thử')).toBeVisible();
    await expect(page.getByText('Nội dung đã duyệt', { exact: true })).toBeVisible();
    await expect(page.getByText('Chưa xác minh tính xác thực', { exact: true })).toBeVisible();
    await expect(page.getByText('Chứng chỉ chưa duyệt')).toHaveCount(0);
    await expect(page.getByText('Video đã ẩn')).toHaveCount(0);
    assert.deepEqual(mediaReads, []);
    await page.getByRole('button', { name: 'Xem chứng chỉ' }).click();
    const preview = page.getByRole('dialog', { name: /Xem chứng chỉ/i });
    await expect(preview.getByRole('img')).toBeVisible();
    await preview.getByRole('button', { name: 'Đóng' }).click();
    await expect(preview).toHaveCount(0);
    await page.getByRole('button', { name: 'Xem video', exact: true }).click();
    const player = page.locator('video[controls]');
    await expect(player).toBeVisible();
    await expect.poll(() => player.evaluate(video => video.readyState)).toBeGreaterThan(0);
    assert.deepEqual(mediaReads.map(row => row.kind), ['document', 'video']);
    assert.ok(mediaReads.every(row => row.account && row.context));
    assert.equal(mediaReads[1].range, 'bytes=0-');
    assert.deepEqual(pageErrors, []);
  } finally { await context.close(); }
});

test('FIND/MEDIA desktop distinguishes media-source errors and does not fetch media before profile authorization', async () => {
  const { context, page } = await scenario(browser, { role: 'learner' });
  try {
    await isolatedProfile(context, { status: 403 });
    const requests = [];
    page.on('request', request => requests.push(new URL(request.url()).pathname));
    await page.goto(profileRoute);
    await expect(page.getByRole('heading', { name: 'Chưa thể xem hồ sơ' })).toBeVisible();
    assert.equal(requests.some(route => route === `${path}/documents` || route === `${path}/videos`), false);

    await isolatedProfile(context);
    await context.route(`**${path}/videos?*`, route => route.fulfill({ status: 503, json: { requestId: 's2-video-source' } }));
    await context.route(`**${path}/documents?*`, route => route.fulfill({ json: { data: [], meta } }));
    await page.reload();
    await expect(page.getByRole('status').filter({ hasText: 'Không tải được video giới thiệu' })).toContainText('s2-video-source');
    await expect(page.getByText('Chưa có video giới thiệu', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: 'Chưa có chứng chỉ đã công bố' })).toBeVisible();
  } finally { await context.close(); }
});
