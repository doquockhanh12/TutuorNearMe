import { BadRequestException, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { runIsolatedFileProcess } from './isolated-file-parser.js';

let activeDecoders = 0;
export const videoMaximumBytes = 50_000_000;
export interface VideoContent {
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  durationSeconds: number;
}
export interface PreparedVideo extends VideoContent {
  path: string;
  sourceMimeType: string;
  sourceSizeBytes: number;
  sourceSha256: string;
  sourceDurationSeconds: number;
  transcoded: boolean;
}
interface ProcessorOptions { ffprobePath?: string; ffmpegPath?: string; deadline?: number }
interface VideoStream { codec_type?: string; codec_name?: string; duration?: string; width?: number; height?: number; pix_fmt?: string }
interface VideoProbe { streams: VideoStream[]; format: { format_name?: string; duration?: string } }

const invalid = () => new UnprocessableEntityException({ code: 'VIDEO_CONTENT_INVALID', message: 'Upload must contain a valid MP4, WebM or MOV video, at most five minutes long' });
const unavailable = () => new ServiceUnavailableException({ code: 'VIDEO_PROCESSOR_UNAVAILABLE', message: 'Video validation is temporarily unavailable' });

async function fileMetadata(path: string, declaredMime: string, declaredSize: number) {
  const hash = createHash('sha256');
  let size = 0;
  let header = Buffer.alloc(0);
  for await (const part of createReadStream(path, { highWaterMark: 65_536 })) {
    const chunk = part as Buffer;
    size += chunk.length;
    if (size > videoMaximumBytes) throw new BadRequestException({ code: 'VIDEO_TOO_LARGE', message: 'Video exceeds the 50 MB upload limit' });
    hash.update(chunk);
    if (header.length < 4096) header = Buffer.concat([header, chunk.subarray(0, 4096 - header.length)]);
  }
  const mimeType = contentMime(header);
  if (!size || size !== declaredSize || !mimeType || mimeType !== declaredMime) throw invalid();
  return { mimeType, sizeBytes: size, sha256: hash.digest('hex') };
}

function contentMime(bytes: Buffer) {
  if (bytes.length > 12 && bytes.toString('ascii', 4, 8) === 'ftyp') {
    return bytes.toString('ascii', 8, 12) === 'qt  ' ? 'video/quicktime' : 'video/mp4';
  }
  if (bytes.length > 8 && ['wide', 'moov', 'mdat'].includes(bytes.toString('ascii', 4, 8))) return 'video/quicktime';
  const webm = bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
    && bytes.subarray(0, 4096).includes(Buffer.from([0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d]));
  return webm ? 'video/webm' : '';
}

function reserveDecoder() {
  if (activeDecoders >= 2) throw new ServiceUnavailableException({ code: 'VIDEO_PROCESSOR_BUSY', message: 'Video validation is busy; retry shortly' });
  activeDecoders++;
}

// Every process is bounded independently of V8 heap limits. Clients cannot supply an executable or protocol.
async function processor(command: string, args: string[], probe = false, deadline = Date.now() + 120_000) {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw unavailable();
  try {
    return await runIsolatedFileProcess(command, args, {
      timeoutMs: Math.min(probe ? 30_000 : 120_000, remaining),
      maxRssBytes: (probe ? 256 : 512) * 1024 * 1024,
      cpuSeconds: probe ? 25 : 100,
      maxOutputBytes: probe ? 65_536 : 262_144,
    });
  } catch (error) {
    const code = error && typeof error === 'object' ? Reflect.get(error, 'code') : undefined;
    if (code === 'FILE_PROCESS_EXIT') throw invalid();
    throw unavailable();
  }
}

async function inspect(path: string, content: Omit<VideoContent, 'durationSeconds'>, options: ProcessorOptions) {
  let probe: VideoProbe;
  try {
    const result = await processor(options.ffprobePath || 'ffprobe', ['-v', 'error', '-max_alloc', '268435456',
      '-protocol_whitelist', 'file,pipe', '-show_entries',
      'format=format_name,duration:stream=codec_type,codec_name,duration,width,height,pix_fmt', '-of', 'json', path], true, options.deadline);
    probe = JSON.parse(result.stdout) as VideoProbe;
  } catch (error) {
    if (error instanceof ServiceUnavailableException) throw error;
    throw invalid();
  }
  if (!probe || !Array.isArray(probe.streams) || !probe.format || probe.streams.length > 16
    || probe.streams.filter(stream => stream.codec_type === 'video').length !== 1
    || probe.streams.filter(stream => stream.codec_type === 'audio').length > 1
    || probe.streams.some(stream => !['video', 'audio', 'data'].includes(stream.codec_type ?? ''))
    || probe.streams.some(stream => stream.codec_type === 'video' && (!stream.codec_name
      || !Number.isSafeInteger(stream.width) || !Number.isSafeInteger(stream.height)
      || stream.width! <= 0 || stream.height! <= 0 || stream.width! > 8192 || stream.height! > 8192
      || stream.width! * stream.height! > 16_000_000))) throw invalid();
  const container = content.mimeType === 'video/webm' ? 'webm' : content.mimeType === 'video/quicktime' ? 'mov' : 'mp4';
  if (!probe.format.format_name?.split(',').includes(container)) throw invalid();
  const reported = [probe.format.duration, ...probe.streams.map(stream => stream.duration)]
    .filter(value => value !== undefined && value !== 'N/A').map(Number);
  if (reported.some(value => !Number.isFinite(value) || value <= 0 || value > 300)) throw invalid();
  const result = await processor(options.ffmpegPath || 'ffmpeg', ['-nostdin', '-v', 'error', '-xerror',
    '-max_alloc', '268435456', '-timelimit', '100', '-threads', '1', '-filter_threads', '1', '-filter_complex_threads', '1',
    '-protocol_whitelist', 'file,pipe', '-i', path, '-threads', '1', '-map', '0:v:0', '-map', '0:a:0?', '-t', '301',
    '-progress', 'pipe:1', '-nostats', '-f', 'null', '-'], false, options.deadline);
  const times = [...result.stdout.matchAll(/^out_time_us=(\d+)$/gm)].map(match => Number(match[1]) / 1_000_000);
  if (!result.stdout.includes('progress=end') || !times.length) throw invalid();
  const measured = Math.max(...times);
  if (measured <= 0 || measured > 300) throw invalid();
  return { content: { ...content, durationSeconds: Math.max(measured, ...reported) }, probe };
}

function playbackCompatible(mimeType: string, streams: VideoStream[]) {
  if (mimeType === 'video/quicktime' || streams.some(stream => stream.codec_type === 'data')) return false;
  return streams.every(stream => {
    if (stream.codec_type === 'video') return stream.pix_fmt === 'yuv420p'
      && (mimeType === 'video/mp4' ? stream.codec_name === 'h264' : ['vp8', 'vp9'].includes(stream.codec_name ?? ''));
    return mimeType === 'video/mp4' ? stream.codec_name === 'aac' : ['opus', 'vorbis'].includes(stream.codec_name ?? '');
  });
}

export async function videoContentFile(path: string, declaredMime: string, declaredSize: number,
  options: ProcessorOptions = {}): Promise<VideoContent> {
  reserveDecoder();
  try { return (await inspect(path, await fileMetadata(path, declaredMime, declaredSize), options)).content; }
  finally { activeDecoders--; }
}

// The worker owns this private directory and removes original/canonical files together after commit or failure.
export async function prepareVideoFile(path: string, declaredMime: string, declaredSize: number,
  options: ProcessorOptions = {}): Promise<PreparedVideo> {
  reserveDecoder();
  try {
    options = { ...options, deadline: Math.min(options.deadline ?? Infinity, Date.now() + 240_000) };
    const source = await inspect(path, await fileMetadata(path, declaredMime, declaredSize), options);
    let canonical = source.content;
    let canonicalPath = path;
    const transcoded = !playbackCompatible(source.content.mimeType, source.probe.streams);
    if (transcoded) {
      canonicalPath = join(dirname(path), 'canonical.mp4');
      await processor(options.ffmpegPath || 'ffmpeg', ['-nostdin', '-n', '-v', 'error', '-xerror',
        '-max_alloc', '268435456', '-timelimit', '100', '-threads', '1', '-filter_threads', '1', '-filter_complex_threads', '1',
        '-protocol_whitelist', 'file,pipe', '-i', path, '-map', '0:v:0', '-map', '0:a:0?', '-map_metadata', '-1', '-map_chapters', '-1',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-crf', '23', '-threads', '1',
        '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-fs', String(videoMaximumBytes + 1), '-f', 'mp4', canonicalPath], false, options.deadline);
      // A size bound can stop FFmpeg early. Full revalidation plus duration comparison rejects any truncated output.
      const output = await fileMetadata(canonicalPath, 'video/mp4', (await stat(canonicalPath)).size);
      const decoded = await inspect(canonicalPath, output, options);
      if (!playbackCompatible('video/mp4', decoded.probe.streams)
        || Math.abs(decoded.content.durationSeconds - source.content.durationSeconds) > 0.1) throw invalid();
      canonical = decoded.content;
    }
    return { ...canonical, path: canonicalPath, sourceMimeType: source.content.mimeType,
      sourceSizeBytes: source.content.sizeBytes, sourceSha256: source.content.sha256,
      sourceDurationSeconds: source.content.durationSeconds, transcoded };
  } finally { activeDecoders--; }
}

export async function videoContent(bytes: Buffer, declaredMime: string, declaredSize: number,
  options: ProcessorOptions = {}): Promise<VideoContent> {
  if (!bytes.length || bytes.length > videoMaximumBytes) throw new BadRequestException({ code: 'VIDEO_TOO_LARGE', message: 'Video exceeds the 50 MB upload limit' });
  if (bytes.length !== declaredSize || contentMime(bytes) !== declaredMime) throw invalid();
  reserveDecoder();
  let directory: string | undefined;
  try {
    directory = await mkdtemp(join(tmpdir(), 'tnm-video-'));
    const path = join(directory, 'input');
    await writeFile(path, bytes, { mode: 0o600, flag: 'wx' });
    return (await inspect(path, { mimeType: declaredMime, sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }, options)).content;
  } finally {
    try { if (directory) await rm(directory, { recursive: true, force: true }); }
    finally { activeDecoders--; }
  }
}
