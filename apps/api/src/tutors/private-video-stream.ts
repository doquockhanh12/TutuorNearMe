import { HttpException, ServiceUnavailableException } from '@nestjs/common';
import { Readable } from 'node:stream';
import { ResourceBulkhead } from '../common/resource-bulkhead.js';

export interface PrivateVideoStream { stream: Readable; mimeType: string; status: number; contentLength: number; contentRange?: string; etag?: string }
interface Input {
  size: number; mimeType: string; etag: string | null | undefined; range?: string; signal?: AbortSignal;
  slots: ResourceBulkhead;
  open: (headers: Headers, signal: AbortSignal) => Promise<Response>;
  authorize: () => Promise<unknown>;
}
const unavailable = () => new ServiceUnavailableException({ code: 'VIDEO_STORAGE_UNAVAILABLE', message: 'Private video storage is temporarily unavailable' });

export function videoByteRange(size: number, requested?: string) {
  const invalid = () => new HttpException({ code: 'VIDEO_RANGE_INVALID', message: 'Invalid byte range', sizeBytes: size }, 416);
  if (!Number.isSafeInteger(size) || size < 1 || size > 50_000_000) throw unavailable();
  if (requested === undefined) return { start: 0, end: size - 1, length: size, status: 200 };
  const match = /^bytes=(\d*)-(\d*)$/.exec(requested);
  if (!match || (!match[1] && !match[2])) throw invalid();
  const suffix = match[1] === '';
  const start = suffix ? Math.max(0, size - Number(match[2])) : Number(match[1]);
  const end = suffix || match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || start > end
    || (suffix && (!Number.isSafeInteger(Number(match[2])) || Number(match[2]) <= 0))) throw invalid();
  return { start, end, length: end - start + 1, status: 206, contentRange: `bytes ${start}-${end}/${size}` };
}

/** Only worker-sealed objects with a pinned ETag may skip per-read full-file hashing. */
export async function privateVideoStream(input: Input): Promise<PrivateVideoStream> {
  const range = videoByteRange(input.size, input.range);
  if (!['video/mp4', 'video/webm'].includes(input.mimeType) || !input.etag
    || !/^(?:"[a-zA-Z0-9._:-]{1,180}"|[a-zA-Z0-9._:-]{1,180})$/.test(input.etag)) {
    throw new ServiceUnavailableException({ code: 'VIDEO_INTEGRITY_REVALIDATION_REQUIRED', message: 'Video integrity validation is required before playback' });
  }
  const cancel = new AbortController();
  const signal = input.signal ? AbortSignal.any([input.signal, cancel.signal]) : cancel.signal;
  let release: () => void;
  try { release = await input.slots.acquire(signal); }
  catch { throw new ServiceUnavailableException({ code: 'VIDEO_PLAYBACK_CAPACITY', message: 'Video playback is temporarily at capacity; retry shortly' }); }
  let response: Response | undefined;
  try {
    const headers = new Headers({ 'If-Match': input.etag, 'Accept-Encoding': 'identity' });
    if (input.range !== undefined) headers.set('Range', `bytes=${range.start}-${range.end}`);
    const headerDeadline = setTimeout(() => cancel.abort(), 20_000); headerDeadline.unref();
    try { response = await input.open(headers, signal); } finally { clearTimeout(headerDeadline); }
    if (response.status !== range.status || response.headers.get('etag') !== input.etag
      || response.headers.get('content-type')?.split(';')[0].trim() !== input.mimeType
      || response.headers.get('content-length') !== String(range.length)
      || (range.status === 206 && response.headers.get('content-range') !== range.contentRange)
      || !response.body) throw unavailable();
    // Fail before returning the first byte if deletion/publication/assignment changed during headers I/O.
    await input.authorize();
    if (signal.aborted) throw unavailable();
    const reader = response.body.getReader();
    let lastAuthorization = Date.now(); let consumed = 0; let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true; signal.removeEventListener('abort', aborted); cancel.abort();
      void reader.cancel().catch(() => undefined); release();
    };
    const stream = Readable.from((async function* () {
      try {
        for (;;) {
          // Idle timeout bounds stuck Storage reads; Node stream backpressure controls when we pull.
          let timer: ReturnType<typeof setTimeout> | undefined;
          const next = await Promise.race([reader.read(), new Promise<never>((_resolve, reject) => {
            timer = setTimeout(() => { const error = new Error('Private media upstream timed out'); cancel.abort(error); reject(error); }, 15_000);
            timer.unref();
          })]).finally(() => clearTimeout(timer));
          if (next.done) break;
          consumed += next.value.length;
          if (consumed > range.length || next.value.length > 1024 * 1024) throw new Error('Private media length mismatch');
          if (Date.now() - lastAuthorization >= 5000) { await input.authorize(); lastAuthorization = Date.now(); }
          yield next.value;
        }
        if (consumed !== range.length) throw new Error('Private media was truncated');
      } finally { finish(); }
    })(), { highWaterMark: 64 * 1024, objectMode: false });
    const aborted = () => stream.destroy(cancel.signal.aborted && cancel.signal.reason instanceof Error
      ? cancel.signal.reason : new Error('Private media stream interrupted'));
    signal.addEventListener('abort', aborted, { once: true });
    stream.once('close', finish);
    // The HTTP adapter attaches its handler after this method returns; an early disconnect must not crash Node.
    stream.on('error', () => undefined);
    return { stream, mimeType: input.mimeType, status: range.status, contentLength: range.length, etag: input.etag,
      ...(range.status === 206 ? { contentRange: range.contentRange } : {}) };
  } catch (error) {
    cancel.abort(); await response?.body?.cancel().catch(() => undefined); release(); throw error;
  }
}
