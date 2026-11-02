import { BadRequestException, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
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

export async function videoContent(bytes: Buffer, declaredMime: string, declaredSize: number,
  options: { ffprobePath?: string; ffmpegPath?: string } = {}): Promise<VideoContent> {
  if (!bytes.length || bytes.length > videoMaximumBytes) throw new BadRequestException({ code: 'VIDEO_TOO_LARGE', message: 'Video exceeds the 50 MB upload limit' });
  if (bytes.length !== declaredSize) throw invalid();
  const mp4 = bytes.length > 12 && bytes.toString('ascii', 4, 8) === 'ftyp' && bytes.toString('ascii', 8, 12) !== 'qt  ';
  const webm = bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
    && bytes.subarray(0, 4096).includes(Buffer.from([0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d]));
  const mimeType = mp4 ? 'video/mp4' : webm ? 'video/webm' : '';
  if (!mimeType || mimeType !== declaredMime) throw invalid();
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (activeDecoders >= 2) throw new ServiceUnavailableException({ code: 'VIDEO_PROCESSOR_BUSY', message: 'Video validation is busy; retry shortly' });
  activeDecoders++;
  let directory: string | undefined;
  try {
    directory = await mkdtemp(join(tmpdir(), 'tnm-video-'));
    const path = join(directory, mimeType === 'video/mp4' ? 'input.mp4' : 'input.webm');
    await writeFile(path, bytes, { mode: 0o600, flag: 'wx' });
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
      // Decode the uploaded bytes: container duration alone can be forged.
      const output = await execute(options.ffmpegPath || 'ffmpeg', ['-nostdin', '-v', 'error', '-xerror',
        '-threads', '1', '-filter_threads', '1', '-filter_complex_threads', '1',
        '-protocol_whitelist', 'file,pipe', '-i', path, '-threads', '1', '-map', '0:v:0', '-map', '0:a?', '-t', '301',
        '-progress', 'pipe:1', '-nostats', '-f', 'null', '-'],
      { timeout: 120_000, maxBuffer: 262_144, windowsHide: true });
      decoded = output.stdout;
    } catch (error) {
      if (error && typeof error === 'object' && Reflect.get(error, 'code') === 'ENOENT') throw unavailable();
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
    return { mimeType, sizeBytes: bytes.length, sha256, durationSeconds: Math.max(measuredDuration, ...reportedDurations) };
  } finally {
    try { if (directory) await rm(directory, { recursive: true, force: true }); }
    finally { activeDecoders--; }
  }
}
