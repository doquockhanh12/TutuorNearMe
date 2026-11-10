import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  attendanceImages,
  attendancePhoto,
  attendanceWatermarkLines,
  type AttendanceStamp,
} from './attendance-images.js';
const stamp: AttendanceStamp = {
  lessonId: '11111111-1111-4111-8111-111111111111',
  eventType: 'check_in',
  recordedAt: '2026-11-07T03:04:05.000Z',
  latitude: 10.8,
  longitude: 106.7,
  accuracyM: 10,
  distanceM: 12.3,
};
describe('Private attendance image derivatives', { timeout: 25000 }, () => {
  it('detects reused decoded pixels even when PNG compression changes the file hash', async () => {
    const image = sharp({
      create: { width: 64, height: 32, channels: 3, background: '#718c68' },
    });
    const a = await image.clone().png({ compressionLevel: 0 }).toBuffer(),
      b = await image.clone().png({ compressionLevel: 9 }).toBuffer();
    expect(a.equals(b)).toBe(false);
    const first = await attendancePhoto(a),
      second = await attendancePhoto(b);
    expect(first.sha256).not.toBe(second.sha256);
    expect(first.pixelSha256).toBe(second.pixelSha256);
  });
  it('formats the frozen server timestamp in Ho Chi Minh timezone', () => {
    expect(attendanceWatermarkLines(stamp)).toEqual([
      'TUTORNEARME · CHECK-IN',
      '07/11/2026 · 10:04:05',
      'Khoảng cách: 12.30 m · Sai số GPS: 10.00 m',
      'GPS: 10.800000, 106.700000',
      'Lesson ID: 11111111',
    ]);
  });
  it('keeps original bytes and burns a deterministic visible watermark into separate pixels', async () => {
    const input = await sharp({
      create: { width: 128, height: 64, channels: 3, background: '#718c68' },
    })
      .png()
      .toBuffer();
    const first = await attendanceImages(input, stamp),
      second = await attendanceImages(input, stamp);
    expect(first.original.buffer.equals(input)).toBe(true);
    expect(first.original.sha256).toBe(
      createHash('sha256').update(input).digest('hex'),
    );
    expect(first.watermark.sha256).not.toBe(first.original.sha256);
    expect(first.watermark.sha256).toBe(second.watermark.sha256);
    const meta = await sharp(first.watermark.buffer).metadata();
    expect(meta).toMatchObject({ format: 'png', width: 768, height: 244 });
    const top = await sharp(first.watermark.buffer)
      .extract({ left: 0, top: 0, width: 128, height: 64 })
      .ensureAlpha()
      .raw()
      .toBuffer();
    expect(top.equals(await sharp(input).ensureAlpha().raw().toBuffer())).toBe(
      true,
    );
    const footer = await sharp(first.watermark.buffer)
      .extract({ left: 0, top: 64, width: 768, height: 180 })
      .removeAlpha()
      .raw()
      .toBuffer();
    expect([...footer].filter((value) => value > 200).length).toBeGreaterThan(
      100,
    );
  });
  it('uses a different immutable derivative for check-out', async () => {
    const input = await sharp({
      create: { width: 64, height: 64, channels: 3, background: '#718c68' },
    })
      .png()
      .toBuffer();
    const a = await attendanceImages(input, stamp),
      b = await attendanceImages(input, { ...stamp, eventType: 'check_out' });
    expect(a.watermark.sha256).not.toBe(b.watermark.sha256);
  });
  it('rejects malformed PNG and oversized bytes', async () => {
    await expect(
      attendanceImages(Buffer.from('not png'), stamp),
    ).rejects.toMatchObject({ status: 422 });
    await expect(
      attendanceImages(Buffer.alloc(5242881), stamp),
    ).rejects.toMatchObject({ status: 422 });
    await expect(
      attendanceImages(
        Buffer.concat([
          Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
          Buffer.from('corrupt'),
        ]),
        stamp,
      ),
    ).rejects.toMatchObject({ status: 422 });
  });
});
