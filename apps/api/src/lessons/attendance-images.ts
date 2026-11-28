import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import {
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ResourceBulkhead } from '../common/resource-bulkhead.js';
import { runIsolatedFileProcess } from '../tutors/isolated-file-parser.js';

export const attendanceImageMaximumBytes = 5 * 1024 * 1024;
export const attendanceWatermarkVersion = 1;
const slots = new ResourceBulkhead(2, 8, 3000);
const sharpPath = createRequire(import.meta.url).resolve('sharp');
export interface AttendanceStamp {
  lessonId: string;
  eventType: 'check_in' | 'check_out';
  recordedAt: string;
  gpsRequired?: boolean;
  latitude: number | null;
  longitude: number | null;
  accuracyM: number | null;
  distanceM: number | null;
}
const invalid = () =>
  new UnprocessableEntityException({
    code: 'INVALID_EVIDENCE_IMAGE',
    message:
      'Use a valid RGB PNG camera image, at most 5 MiB and 4 million pixels',
  });
const unavailable = () =>
  new ServiceUnavailableException({
    code: 'ATTENDANCE_IMAGE_PROCESSING_UNAVAILABLE',
    message:
      'Attendance image processing is temporarily unavailable; retry the same capture',
  });

export function attendanceWatermarkLines(stamp: AttendanceStamp) {
  if (
    !/^[a-f0-9-]{36}$/.test(stamp.lessonId) ||
    !['check_in', 'check_out'].includes(stamp.eventType)
  )
    throw unavailable();
  const time = new Date(stamp.recordedAt);
  if (!Number.isFinite(time.getTime())) throw unavailable();
  const parts = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hourCycle: 'h23',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(time);
  const part = (type: string) =>
    parts.find((value) => value.type === type)?.value;
  const numeric = (value: number | null, digits: number) =>
    value === null
      ? 'Không khả dụng'
      : Number.isFinite(value)
        ? value.toFixed(digits)
        : (() => {
            throw unavailable();
          })();
  return [
    `TUTORNEARME · ${stamp.eventType === 'check_in' ? 'CHECK-IN' : 'CHECK-OUT'}`,
    `${part('day')}/${part('month')}/${part('year')} · ${part('hour')}:${part('minute')}:${part('second')}`,
    ...(stamp.gpsRequired === false ? ['Buổi học trực tuyến'] : [
      `Khoảng cách: ${numeric(stamp.distanceM, 2)} m · Sai số GPS: ${numeric(stamp.accuracyM, 2)} m`,
      `GPS: ${numeric(stamp.latitude, 6)}, ${numeric(stamp.longitude, 6)}`,
    ]),
    `Lesson ID: ${stamp.lessonId.slice(0, 8)}`,
  ];
}

// Only trusted renderer code executes. The original file remains byte-for-byte unchanged.
const renderer = `
const fs = require('node:fs');
const sharp = require(process.argv[1]);
const { input, output, lines } = JSON.parse(fs.readFileSync(0,'utf8'));
(async () => {
 sharp.cache(false); sharp.concurrency(1);
 const image = sharp(input, { limitInputPixels: 4000000, failOn: 'warning', sequentialRead: true });
 const meta = await image.metadata();
 if(meta.format!=='png'||!meta.width||!meta.height||meta.width>4096||meta.height>4096||meta.width*meta.height>4000000
   ||(meta.pages||1)!==1||!['uchar'].includes(meta.depth)||![3,4].includes(meta.channels)) throw Error();
 const original = await image.timeout({seconds:5}).ensureAlpha().raw().toBuffer();
 const pixelSha256 = require('node:crypto').createHash('sha256').update(meta.width+':'+meta.height+':').update(original).digest('hex');
 if(!lines){process.stdout.write(JSON.stringify({pixelSha256}));return;}
 const width = Math.max(768,meta.width), height=meta.height+180;
 const escaped = value=>value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
 const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="180"><rect width="100%" height="100%" fill="#15261c"/>'
  + lines.map((line,index)=>'<text x="16" y="'+(29+index*30)+'" fill="white" font-family="sans-serif" font-size="20">'+escaped(line)+'</text>').join('')+'</svg>');
 const bytes = await sharp({create:{width,height,channels:4,background:'#ffffff'}})
  .composite([{input:original,raw:{width:meta.width,height:meta.height,channels:4},top:0,left:0},{input:svg,top:meta.height,left:0}])
  .png({compressionLevel:6}).timeout({seconds:5}).toBuffer();
 if(bytes.length>5242880) throw Error();
 fs.writeFileSync(output,bytes,{flag:'wx',mode:0o600});
 process.stdout.write(JSON.stringify({pixelSha256}));
})().catch(()=>{process.exitCode=1;});`;

async function processAttendancePhoto(
  original: Buffer,
  stamp?: AttendanceStamp,
) {
  if (
    !original.length ||
    original.length > attendanceImageMaximumBytes ||
    !original
      .subarray(0, 8)
      .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    throw invalid();
  const lines = stamp ? attendanceWatermarkLines(stamp) : null;
  let release: () => void;
  try {
    release = await slots.acquire();
  } catch {
    throw unavailable();
  }
  let directory: string | undefined;
  try {
    directory = await mkdtemp(join(tmpdir(), 'tnm-attendance-'));
    const input = join(directory, 'original.png'),
      output = join(directory, 'watermark.png');
    await writeFile(input, original, { flag: 'wx', mode: 0o600 });
    const result = await runIsolatedFileProcess(
      process.execPath,
      ['--max-old-space-size=128', '-e', renderer, sharpPath],
      {
        timeoutMs: 12000,
        maxRssBytes: 384 * 1024 * 1024,
        cpuSeconds: 8,
        maxOutputBytes: 4096,
      },
      Buffer.from(JSON.stringify({ input, output, lines })),
    );
    const parsed: unknown = JSON.parse(result.stdout);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof Reflect.get(parsed, 'pixelSha256') !== 'string' ||
      !/^[a-f0-9]{64}$/.test(Reflect.get(parsed, 'pixelSha256'))
    )
      throw invalid();
    const pixelSha256 = String(Reflect.get(parsed, 'pixelSha256'));
    const watermarked = stamp ? await readFile(output) : null;
    if (
      watermarked &&
      (!watermarked.length || watermarked.length > attendanceImageMaximumBytes)
    )
      throw invalid();
    const metadata = (buffer: Buffer) => ({
      buffer,
      sha256: createHash('sha256').update(buffer).digest('hex'),
      size: buffer.length,
    });
    return {
      original: { ...metadata(original), pixelSha256 },
      watermark: watermarked ? metadata(watermarked) : null,
      watermarkVersion: attendanceWatermarkVersion,
    };
  } catch (error) {
    if (error instanceof UnprocessableEntityException) throw error;
    if (
      error &&
      typeof error === 'object' &&
      Reflect.get(error, 'code') === 'FILE_PROCESS_EXIT'
    )
      throw invalid();
    throw unavailable();
  } finally {
    try {
      if (
        directory &&
        resolve(directory).startsWith(resolve(tmpdir()) + sep) &&
        directory.split(sep).at(-1)?.startsWith('tnm-attendance-')
      )
        await rm(directory, { recursive: true, force: true });
    } finally {
      release();
    }
  }
}

export async function attendancePhoto(original: Buffer) {
  return (await processAttendancePhoto(original)).original;
}
export async function attendanceImages(
  original: Buffer,
  stamp: AttendanceStamp,
) {
  const result = await processAttendancePhoto(original, stamp);
  if (!result.watermark) throw unavailable();
  return { ...result, watermark: result.watermark };
}
