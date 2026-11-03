import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const { execute } = vi.hoisted(() => ({ execute: vi.fn() }));
vi.mock('node:child_process', () => ({ execFile: Object.assign(() => undefined,
  { [Symbol.for('nodejs.util.promisify.custom')]: execute }) }));
import { videoContent, videoMaximumBytes } from './video-content.js';
import { videoContentFile } from './video-content.js';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 20]), Buffer.from('ftypisom'), Buffer.alloc(20)]);
const probe = (duration = '30') => ({ stdout: JSON.stringify({ format: { format_name: 'mov,mp4,m4a,3gp,3g2,mj2', duration },
  streams: [{ codec_type: 'video', codec_name: 'h264', width: 1920, height: 1080, duration }] }), stderr: '' });
beforeEach(() => execute.mockReset());
afterEach(() => vi.clearAllMocks());

describe('Server video byte validation', () => {
  it('validates an immutable file with the same digest and decoder checks', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'tnm-file-validation-test-'));
    try {
      const path = join(directory, 'input'); await writeFile(path, mp4);
      execute.mockResolvedValueOnce(probe()).mockResolvedValueOnce({ stdout: 'out_time_us=30000000\nprogress=end\n' });
      const result = await videoContentFile(path, 'video/mp4', mp4.length);
      execute.mockResolvedValueOnce(probe()).mockResolvedValueOnce({ stdout: 'out_time_us=30000000\nprogress=end\n' });
      expect(result).toEqual(await videoContent(mp4, 'video/mp4', mp4.length));
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
  it('rejects falsified MIME and mismatched size before invoking processors', async () => {
    await expect(videoContent(Buffer.from('not video'), 'video/mp4', 9)).rejects.toMatchObject({ status: 422 });
    await expect(videoContent(mp4, 'video/webm', mp4.length)).rejects.toMatchObject({ status: 422 });
    await expect(videoContent(mp4, 'video/mp4', 1)).rejects.toMatchObject({ status: 422 });
    expect(execute).not.toHaveBeenCalled();
  });
  it('enforces the operational upload bound', async () => {
    await expect(videoContent(Buffer.alloc(videoMaximumBytes + 1), 'video/mp4', videoMaximumBytes + 1)).rejects.toMatchObject({ status: 400, response: { code: 'VIDEO_TOO_LARGE' } });
  });
  it('measures decoded content and hashes actual bytes', async () => {
    execute.mockResolvedValueOnce(probe()).mockResolvedValueOnce({ stdout: 'out_time_us=30000000\nprogress=end\n', stderr: '' });
    expect(await videoContent(mp4, 'video/mp4', mp4.length)).toMatchObject({ mimeType: 'video/mp4', sizeBytes: mp4.length,
      durationSeconds: 30, sha256: expect.stringMatching(/^[a-f0-9]{64}$/) });
    expect(execute.mock.calls[1][1]).toEqual(expect.arrayContaining(['-xerror', '-t', '301']));
    expect(execute.mock.calls.every(call => call[2].windowsHide)).toBe(true);
  });
  it('rejects decoded duration over five minutes even when container metadata lies', async () => {
    execute.mockResolvedValueOnce(probe('1')).mockResolvedValueOnce({ stdout: 'out_time_us=301000000\nprogress=end\n' });
    await expect(videoContent(mp4, 'video/mp4', mp4.length)).rejects.toMatchObject({ status: 422 });
  });
  it('rejects malformed stream or metadata beyond five minutes', async () => {
    execute.mockResolvedValueOnce(probe('301')).mockResolvedValueOnce({ stdout: 'out_time_us=30000000\nprogress=end\n' });
    await expect(videoContent(mp4, 'video/mp4', mp4.length)).rejects.toMatchObject({ status: 422 });
    expect(execute).toHaveBeenCalledTimes(1);
  });
  it('rejects corrupted bytes even with a plausible container header', async () => {
    execute.mockRejectedValueOnce({ code: 1, stderr: 'corrupt' });
    await expect(videoContent(mp4, 'video/mp4', mp4.length)).rejects.toMatchObject({ status: 422 });
  });
  it('fails closed when the actual server decoder is unavailable', async () => {
    execute.mockRejectedValueOnce({ code: 'ENOENT' });
    await expect(videoContent(mp4, 'video/mp4', mp4.length)).rejects.toMatchObject({ status: 503, response: { code: 'VIDEO_PROCESSOR_UNAVAILABLE' } });
  });
  it('requires complete decoding and a real video stream', async () => {
    execute.mockResolvedValueOnce(probe()).mockResolvedValueOnce({ stdout: 'out_time_us=30000000\n' });
    await expect(videoContent(mp4, 'video/mp4', mp4.length)).rejects.toMatchObject({ status: 422 });
  });
  it('rejects oversized frame allocations before spawning a decoder', async () => {
    execute.mockResolvedValueOnce({ stdout: JSON.stringify({ streams: [{ codec_type: 'video', width: 100000, height: 100000 }] }) });
    await expect(videoContent(mp4, 'video/mp4', mp4.length)).rejects.toMatchObject({ status: 422 });
    expect(execute).toHaveBeenCalledTimes(1);
  });
  it('limits decoder concurrency and releases slots after failed processors', async () => {
    let release!: () => void;
    const block = new Promise<void>(resolve => { release = resolve; });
    execute.mockImplementation(async () => { await block; return { stdout: '{}' }; });
    const first = videoContent(mp4, 'video/mp4', mp4.length).catch(error => error);
    const second = videoContent(mp4, 'video/mp4', mp4.length).catch(error => error);
    await expect(videoContent(mp4, 'video/mp4', mp4.length)).rejects.toMatchObject({ status: 503, response: { code: 'VIDEO_PROCESSOR_BUSY' } });
    release(); await Promise.all([first, second]);
    execute.mockResolvedValueOnce(probe()).mockResolvedValueOnce({ stdout: 'out_time_us=30000000\nprogress=end\n' });
    await expect(videoContent(mp4, 'video/mp4', mp4.length)).resolves.toMatchObject({ durationSeconds: 30 });
  });
});
