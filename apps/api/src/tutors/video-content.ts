import { BadRequestException, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execute = promisify(execFile);
let activeDecoders = 0;
export const videoMaximumBytes = 50_000_000;
export interface VideoContent {
  mimeType: string; sizeBytes: number; sha256: string; durationSeconds: number;
}

const invalid = () => new UnprocessableEntityException({ code: 'VIDEO_CONTENT_INVALID', message: 'Upload must contain a valid MP4 or WebM video, at most five minutes long' });
const unavailable = () => new ServiceUnavailableException({ code: 'VIDEO_PROCESSOR_UNAVAILABLE', message: 'Video validation is temporarily unavailable' });

// The worker supplies a private, immutable local file; only a 64 KB chunk is retained.
export async function videoContentFile(path: string, declaredMime: string, declaredSize: number,
  options: { ffprobePath?: string; ffmpegPath?: string } = {}): Promise<VideoContent> {
  const hash = createHash('sha256'); let size = 0; let header = Buffer.alloc(0);
  for await (const part of createReadStream(path, { highWaterMark: 65_536 })) {
    const chunk = part as Buffer; size += chunk.length;
    if (size > videoMaximumBytes) throw new BadRequestException({ code: 'VIDEO_TOO_LARGE', message: 'Video exceeds the 50 MB upload limit' });
    hash.update(chunk);
    if (header.length < 4096) header = Buffer.concat([header, chunk.subarray(0, 4096 - header.length)]);
  }
  if (!size || size !== declaredSize) throw invalid();
  const mimeType = contentMime(header);
  if (!mimeType || mimeType !== declaredMime) throw invalid();
  return decode(path, { mimeType, sizeBytes: size, sha256: hash.digest('hex') }, options);
}

function contentMime(bytes: Buffer) {
  const mp4 = bytes.length > 12 && bytes.toString('ascii', 4, 8) === 'ftyp' && bytes.toString('ascii', 8, 12) !== 'qt  ';
  const webm = bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
    && bytes.subarray(0, 4096).includes(Buffer.from([0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d]));
  return mp4 ? 'video/mp4' : webm ? 'video/webm' : '';
}

export async function videoContent(bytes: Buffer, declaredMime: string, declaredSize: number,
  options: { ffprobePath?: string; ffmpegPath?: string } = {}): Promise<VideoContent> {
  if (!bytes.length || bytes.length > videoMaximumBytes) throw new BadRequestException({ code: 'VIDEO_TOO_LARGE', message: 'Video exceeds the 50 MB upload limit' });
  if (bytes.length !== declaredSize) throw invalid();
  const mimeType = contentMime(bytes);
  if (!mimeType || mimeType !== declaredMime) throw invalid();
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  reserveDecoder();
  let directory: string | undefined;
  try {
    directory = await mkdtemp(join(tmpdir(), 'tnm-video-'));
    const path = join(directory, mimeType === 'video/mp4' ? 'input.mp4' : 'input.webm');
    await writeFile(path, bytes, { mode: 0o600, flag: 'wx' });
    return await decode(path, { mimeType, sizeBytes: bytes.length, sha256 }, options, true);
  } finally {
    try { if (directory) await rm(directory, { recursive: true, force: true }); }
    finally { activeDecoders--; }
  }
}

function reserveDecoder() {
  if (activeDecoders >= 2) throw new ServiceUnavailableException({ code: 'VIDEO_PROCESSOR_BUSY', message: 'Video validation is busy; retry shortly' });
  activeDecoders++;
}

async function decode(path: string, content: Omit<VideoContent, 'durationSeconds'>,
  options: { ffprobePath?: string; ffmpegPath?: string }, reserved = false): Promise<VideoContent> {
  if (!reserved) reserveDecoder();
  const { mimeType } = content;
  try {
    let probe: unknown; let decoded: string;
    try {
      const result = await execute(options.ffprobePath || 'ffprobe', ['-v', 'error', '-protocol_whitelist', 'file,pipe',
        '-show_entries', 'format=format_name,duration:stream=codec_type,codec_name,duration,width,height', '-of', 'json', path],
      { timeout: 30_000, maxBuffer: 65_536, windowsHide: true });
      probe = JSON.parse(result.stdout);
      if (!probe || typeof probe !== 'object') throw invalid();
      const sourceStreams: unknown = Reflect.get(probe, 'streams');
      if (!Array.isArray(sourceStreams) || sourceStreams.length > 16 || !sourceStreams.some(stream => stream?.codec_type === 'video')
        || sourceStreams.some(stream => stream?.codec_type === 'video' && (!Number.isSafeInteger(stream.width)
          || !Number.isSafeInteger(stream.height) || stream.width <= 0 || stream.height <= 0
          || stream.width > 8192 || stream.height > 8192 || stream.width * stream.height > 16_000_000))) throw invalid();
      const sourceFormat: unknown = Reflect.get(probe, 'format');
      const durations: unknown[] = [sourceFormat && typeof sourceFormat === 'object' ? Reflect.get(sourceFormat, 'duration') : undefined,
        ...sourceStreams.map(stream => Reflect.get(stream, 'duration'))];
      // Reject a declared over-limit duration early; shorter declarations still require full decoding below.
      if (durations.filter(value => value !== undefined && value !== 'N/A').some(value => !Number.isFinite(Number(value)) || Number(value) > 300)) throw invalid();
      // Decode the uploaded bytes: container duration alone can be forged.
      const output = await execute(options.ffmpegPath || 'ffmpeg', ['-nostdin', '-v', 'error', '-xerror',
        '-threads', '1', '-filter_threads', '1', '-filter_complex_threads', '1',
        '-protocol_whitelist', 'file,pipe', '-i', path, '-threads', '1', '-map', '0:v:0', '-map', '0:a?', '-t', '301',
        '-progress', 'pipe:1', '-nostats', '-f', 'null', '-'],
      { timeout: 120_000, maxBuffer: 262_144, windowsHide: true });
      decoded = output.stdout;
    } catch (error) {
      if (error && typeof error === 'object' && (Reflect.get(error, 'code') === 'ENOENT' || Reflect.get(error, 'killed') === true)) throw unavailable();
      throw invalid();
    }
    if (!probe || typeof probe !== 'object') throw invalid();
    const streams = Reflect.get(probe, 'streams') as Array<{ codec_type?: string; codec_name?: string; duration?: string; width?: number; height?: number }>;
    const format = Reflect.get(probe, 'format') as { format_name?: string; duration?: string } | undefined;
    if (!Array.isArray(streams) || !streams.some(stream => stream.codec_type === 'video' && stream.codec_name && stream.width && stream.height)
      || !format?.format_name?.split(',').includes(mimeType === 'video/mp4' ? 'mp4' : 'webm')) throw invalid();
    const times = [...decoded.matchAll(/^out_time_us=(\d+)$/gm)].map(match => Number(match[1]) / 1_000_000);
    if (!decoded.includes('progress=end') || !times.length) throw invalid();
    const measuredDuration = Math.max(...times);
    const reportedDurations = [format.duration, ...streams.map(stream => stream.duration)]
      .filter(value => value !== undefined && value !== 'N/A').map(Number);
    if (measuredDuration <= 0 || measuredDuration > 300 || reportedDurations.some(value => !Number.isFinite(value) || value > 300)) throw invalid();
    return { ...content, durationSeconds: Math.max(measuredDuration, ...reportedDurations) };
  } finally {
    if (!reserved) activeDecoders--;
  }
}
