import { describe, expect, it, vi } from 'vitest';
import { ResourceBulkhead } from '../common/resource-bulkhead.js';
import { privateVideoStream, videoByteRange } from './private-video-stream.js';
const input = () => ({ size: 5, mimeType: 'video/mp4', etag: '"sealed"', slots: new ResourceBulkhead(1, 2, 100),
  authorize: vi.fn().mockResolvedValue(undefined), open: vi.fn<(headers: Headers, signal: AbortSignal) => Promise<Response>>().mockResolvedValue(new Response('hello', {
    headers: { 'content-type': 'video/mp4', 'content-length': '5', etag: '"sealed"' },
  })) });
async function bytes(stream: AsyncIterable<Uint8Array>) { const parts: Uint8Array[] = []; for await (const chunk of stream) parts.push(chunk); return Buffer.concat(parts); }
describe('Private video streaming', () => {
  it('streams without hashing/buffering entire object and releases slot', async () => {
    const i = input(); const result = await privateVideoStream(i);
    expect(i.slots.counts.active).toBe(1); expect(result.contentLength).toBe(5);
    expect(await bytes(result.stream)).toEqual(Buffer.from('hello')); expect(i.slots.counts.active).toBe(0);
    expect(i.open.mock.calls[0][0].get('If-Match')).toBe('"sealed"');
  });
  it('requests only canonical requested byte range', async () => {
    const i = input(); i.open.mockResolvedValue(new Response('ell', { status: 206,
      headers: { 'content-type': 'video/mp4', 'content-length': '3', 'content-range': 'bytes 1-3/5', etag: '"sealed"' } }));
    const result = await privateVideoStream({ ...i, range: 'bytes=1-3' });
    expect(await bytes(result.stream)).toEqual(Buffer.from('ell')); expect(i.open.mock.calls[0][0].get('Range')).toBe('bytes=1-3');
  });
  it('refuses upstream ignoring Range before reading any body', async () => {
    const i = input(); await expect(privateVideoStream({ ...i, range: 'bytes=1-3' })).rejects.toMatchObject({ status: 503 });
    expect(i.slots.counts.active).toBe(0);
  });
  it('fails closed on object version mismatch and missing validator', async () => {
    const i = input(); i.open.mockResolvedValue(new Response('hello', { headers: { 'content-type': 'video/mp4', 'content-length': '5', etag: '"changed"' } }));
    await expect(privateVideoStream(i)).rejects.toMatchObject({ status: 503 });
    await expect(privateVideoStream({ ...input(), etag: null })).rejects.toMatchObject({ status: 503 });
  });
  it('rechecks publication after Storage headers and cancels if revoked', async () => {
    const i = input(); i.authorize.mockRejectedValue(new Error('Revoked'));
    await expect(privateVideoStream(i)).rejects.toThrow('Revoked'); expect(i.slots.counts.active).toBe(0);
  });
  it('aborts upstream and releases capacity on client disconnect', async () => {
    const i = input(); const cancel = new AbortController(); const r = await privateVideoStream({ ...i, signal: cancel.signal });
    cancel.abort(); await new Promise(resolve => setImmediate(resolve));
    expect(r.stream.destroyed).toBe(true); expect(i.open.mock.calls[0][1].aborted).toBe(true); expect(i.slots.counts.active).toBe(0);
  });
  it('rejects truncated bodies rather than reporting completed playback', async () => {
    const i = input(); i.open.mockResolvedValue(new Response('hi', { headers: { 'content-type': 'video/mp4', 'content-length': '5', etag: '"sealed"' } }));
    const r = await privateVideoStream(i); await expect(bytes(r.stream)).rejects.toThrow('truncated'); expect(i.slots.counts.active).toBe(0);
  });
  it('does not drain Storage into RAM while a slow client has not requested bytes', async () => {
    const i = input(); let produced = 0; let cancelled = false;
    i.open.mockResolvedValue(new Response(new ReadableStream<Uint8Array>({
      pull(controller) { produced++; controller.enqueue(new Uint8Array(64 * 1024)); },
      cancel() { cancelled = true; },
    }), { headers: { 'content-type': 'video/mp4', 'content-length': String(1024 * 1024), etag: '"sealed"' } }));
    const r = await privateVideoStream({ ...i, size: 1024 * 1024 });
    await new Promise(resolve => setImmediate(resolve));
    expect(produced).toBeLessThanOrEqual(2);
    r.stream.destroy(); await new Promise(resolve => setImmediate(resolve));
    expect(cancelled).toBe(true); expect(i.slots.counts.active).toBe(0);
  });
  it('times out a stalled upstream without holding playback capacity indefinitely', async () => {
    vi.useFakeTimers();
    try {
      const i = input(); i.open.mockResolvedValue(new Response(new ReadableStream({ pull() { return new Promise(() => undefined); } }), {
        headers: { 'content-type': 'video/mp4', 'content-length': '5', etag: '"sealed"' },
      }));
      const r = await privateVideoStream(i); const failure = bytes(r.stream).then(() => null, (error: Error) => error);
      await vi.advanceTimersByTimeAsync(15_001); expect((await failure)?.message).toContain('timed out'); expect(i.slots.counts.active).toBe(0);
    } finally { vi.useRealTimers(); }
  });
  it.each(['bytes=5-', 'bytes=2-1', 'bytes=-0', 'bytes=0-1,3-4', 'nonsense'])('rejects invalid Range without Storage I/O %s', async range => {
    const i = input(); await expect(privateVideoStream({ ...i, range })).rejects.toMatchObject({ status: 416 }); expect(i.open).not.toHaveBeenCalled();
  });
  it('normalizes suffix/open/clamped ranges', () => {
    expect(videoByteRange(5, 'bytes=-2')).toMatchObject({ start: 3, end: 4, length: 2 });
    expect(videoByteRange(5, 'bytes=1-')).toMatchObject({ start: 1, end: 4, length: 4 });
    expect(videoByteRange(5, 'bytes=1-100')).toMatchObject({ start: 1, end: 4, length: 4 });
  });
});
