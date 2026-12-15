import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { deflateSync } from 'node:zlib';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './v4/s0-browser-fixture.js';

const reviewBase = '/api/admin/tutor-credentials/reviews';
const taskId = 'f2500000-0000-4000-8000-000000000001';
const documentId = 'f2500000-0000-4000-8000-000000000002';
const leaseToken = 'f2500000-0000-4000-8000-000000000003';
const leaseStartMs = Date.parse('2026-12-15T10:00:00.000Z');
const leaseDurationMs = 15 * 60 * 1000;
const leaseExpiresAtMs = leaseStartMs + leaseDurationMs;
const leaseExpiresAt = new Date(leaseExpiresAtMs).toISOString();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBytes = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
  return Buffer.concat([length, typeBytes, data, crc]);
}

function makePng(width, height) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const stride = 1 + width * 3;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * stride;
    raw[row] = 0;
    for (let x = 0; x < width; x += 1) {
      const px = row + 1 + x * 3;
      raw[px] = 0x32;
      raw[px + 1] = 0x57;
      raw[px + 2] = 0x83;
    }
  }
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const pngBytes = makePng(4, 4);
let browser;

before(async () => { browser = await browserFixture(); });
after(async () => { await browser?.close(); });

test('Admin blind credential PNG preview disappears and decisions become unavailable at server lease expiry', async () => {
  const { context, page, pageErrors, consoleErrors } = await scenario(browser, { role: 'admin' });
  try {
    const reviewRequests = [];
    let claimCount = 0;

    await page.route(url => (
      url.pathname.startsWith(reviewBase) || url.pathname.startsWith('/api/admin/tutor-videos/reviews')
    ), route => {
      const request = route.request();
      const url = new URL(request.url());
      reviewRequests.push(`${request.method()} ${url.pathname}`);

      if (request.method() === 'GET' && url.pathname === `${reviewBase}/current`) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: 'null' });
      }
      if (request.method() === 'POST' && url.pathname === `${reviewBase}/claim-next`) {
        claimCount += 1;
        if (claimCount > 1) return route.fulfill({ status: 409, json: { code: 'BLIND_EXTRA_CLAIM_UNEXPECTED' } });
        const body = request.postDataJSON();
        assert.equal(typeof body?.operationId, 'string');
        assert.ok(body.operationId.length > 0);
        return route.fulfill({
          json: {
            taskId,
            leaseToken,
            expiresAt: leaseExpiresAt,
            contentModerationStatus: 'pending_review',
            evidenceViewed: false,
            checks: { mimeAllowed: true, sizeWithinLimit: true },
            document: {
              id: documentId,
              documentType: 'certificate',
              mimeType: 'image/png',
              sizeBytes: pngBytes.length,
            },
          },
        });
      }
      if (request.method() === 'GET' && url.pathname === `${reviewBase}/${taskId}/evidence`) {
        assert.equal(url.searchParams.get('leaseToken'), leaseToken);
        return route.fulfill({
          status: 200,
          headers: {
            'Content-Type': 'image/png',
            'Content-Length': String(pngBytes.length),
            'Cache-Control': 'private, no-store',
          },
          body: pngBytes,
        });
      }
      return route.fulfill({ status: 500, json: { code: 'UNEXPECTED_REVIEW_REQUEST' } });
    });

    await page.clock.install({ time: leaseStartMs });
    await page.goto('/admin/tutors');

    const queue = page.getByRole('region', { name: 'Hàng chờ duyệt chứng chỉ ẩn danh' });
    const claimButton = queue.getByRole('button', { name: 'Nhận hồ sơ tiếp theo' });
    await expect(claimButton).toBeVisible();

    const claimResponse = page.waitForResponse(response => (
      new URL(response.url()).pathname === `${reviewBase}/claim-next` && response.request().method() === 'POST'
    ));
    const evidenceResponse = page.waitForResponse(response => (
      new URL(response.url()).pathname === `${reviewBase}/${taskId}/evidence` && response.request().method() === 'GET'
    ));
    await claimButton.click();
    assert.equal((await claimResponse).status(), 200);
    assert.equal((await evidenceResponse).status(), 200);

    const previewImage = queue.getByRole('img', { name: 'Tài liệu chứng chỉ ẩn danh' });
    await expect(previewImage).toBeVisible();
    await expect.poll(() => previewImage.evaluate(img => img.naturalWidth).catch(() => 0)).toBe(4);

    const approvedRadio = queue.getByRole('radio', { name: /Chấp nhận nội dung/ });
    const rejectedRadio = queue.getByRole('radio', { name: /Từ chối nội dung/ });
    const reasonInput = queue.getByRole('textbox', { name: /Lý do quyết định/ });
    const confirmCheckbox = queue.getByRole('checkbox', { name: /Tôi xác nhận đã xem toàn bộ/ });
    const submitButton = queue.getByRole('button', { name: 'Xác nhận chấp nhận nội dung' });
    const reloadEvidenceButton = queue.getByRole('button', { name: 'Tải lại bằng chứng' });

    await reasonInput.fill('Chứng chỉ ảnh PNG rõ nét và đủ thông tin hiển thị.');
    await confirmCheckbox.check();
    await expect(approvedRadio).toBeEnabled();
    await expect(rejectedRadio).toBeEnabled();
    await expect(submitButton).toBeEnabled();
    await expect(reloadEvidenceButton).toBeEnabled();

    const beforeExpiryNow = await page.evaluate(() => Date.now());
    await page.clock.fastForward(Math.max(0, leaseExpiresAtMs - 30_000 - beforeExpiryNow));
    await expect(previewImage).toBeVisible();
    await expect(submitButton).toBeEnabled();

    const nearExpiryNow = await page.evaluate(() => Date.now());
    await page.clock.fastForward(Math.max(0, leaseExpiresAtMs + 50 - nearExpiryNow));

    await expect(queue.getByRole('img')).toHaveCount(0);
    await expect(approvedRadio).toBeDisabled();
    await expect(rejectedRadio).toBeDisabled();
    await expect(reasonInput).toBeDisabled();
    await expect(confirmCheckbox).toBeDisabled();
    await expect(confirmCheckbox).not.toBeChecked();
    await expect(submitButton).toBeDisabled();
    await expect(reloadEvidenceButton).toBeDisabled();

    assert.deepEqual(reviewRequests, [
      `GET ${reviewBase}/current`,
      `POST ${reviewBase}/claim-next`,
      `GET ${reviewBase}/${taskId}/evidence`,
    ]);
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(consoleErrors, []);
  } finally {
    await context.close();
  }
});
