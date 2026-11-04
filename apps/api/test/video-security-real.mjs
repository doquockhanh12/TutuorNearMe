// Synthetic local processor checks. No Auth, Storage, database or real-user data is accessed.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const execute = promisify(execFile);
const root = path.resolve('../..');
const directory = path.join(root, 'artifacts/staging-test/file-security-video');
await fs.mkdir(directory, { recursive: true });
const options = {
  ffprobePath: process.env.FFPROBE_PATH || path.join(root, 'artifacts/staging-test/tools/ffmpeg/bin/ffprobe.exe'),
  ffmpegPath: process.env.FFMPEG_PATH || path.join(root, 'artifacts/staging-test/tools/ffmpeg/bin/ffmpeg.exe'),
};
for (const name of ['isolated-file-parser', 'video-content']) {
  const source = await fs.readFile(path.join(root, `apps/api/src/tutors/${name}.ts`), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } }).outputText
    .replace(/(['"])@nestjs\/common\1/g, JSON.stringify(import.meta.resolve('@nestjs/common')))
    .replace('./isolated-file-parser.js', './isolated-file-parser.mjs');
  await fs.writeFile(path.join(directory, `${name}.mjs`), compiled);
}
const { prepareVideoFile, videoContentFile } = await import(pathToFileURL(path.join(directory, 'video-content.mjs')));
const results = [];
const check = async (id, work) => {
  const started = performance.now();
  try {
    await work();
    results.push({ id, result: 'PASS', milliseconds: Math.round(performance.now() - started) });
  } catch (error) {
    results.push({ id, result: 'FAIL', milliseconds: Math.round(performance.now() - started),
      status: error?.status, code: error?.response?.code });
    await fs.writeFile(path.join(directory, 'results.local.json'), JSON.stringify({ synthetic: true, cloud: false, results }, null, 2));
    throw error;
  }
};
const fixture = async (name, encoding, duration = '2') => {
  const folder = path.join(directory, name);
  await fs.mkdir(folder, { recursive: true });
  const file = path.join(folder, name);
  await execute(options.ffmpegPath, ['-nostdin', '-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=teal:s=128x72:r=5',
    '-t', duration, '-an', '-threads', '1', ...encoding, file], { windowsHide: true, timeout: 60_000, maxBuffer: 262_144 });
  return file;
};
const mp4 = await fixture('compatible.mp4', ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart']);
const webm = await fixture('compatible.webm', ['-c:v', 'libvpx-vp9', '-pix_fmt', 'yuv420p']);
const mov = await fixture('iphone-codec-synthetic.mov', ['-c:v', 'libx265', '-pix_fmt', 'yuv420p10le', '-x265-params', 'pools=none:frame-threads=1', '-tag:v', 'hvc1']);
const legacy = await fixture('incompatible.mp4', ['-c:v', 'mpeg4', '-pix_fmt', 'yuv420p']);
const long = await fixture('over-duration.mp4', ['-c:v', 'libx264', '-pix_fmt', 'yuv420p'], '301');
for (const [id, file, mime] of [['compatible-mp4-no-transcode', mp4, 'video/mp4'], ['compatible-webm-no-transcode', webm, 'video/webm']]) {
  await check(id, async () => {
    const result = await prepareVideoFile(file, mime, (await fs.stat(file)).size, options);
    assert.equal(result.path, file);
    assert.equal(result.mimeType, mime);
    assert.equal(result.transcoded, false);
    assert.equal(result.sha256, result.sourceSha256);
  });
}
for (const [id, file, mime] of [['synthetic-hevc-10bit-mov-to-mp4', mov, 'video/quicktime'], ['mpeg4-codec-to-h264-mp4', legacy, 'video/mp4']]) {
  await check(id, async () => {
    await fs.rm(path.join(path.dirname(file), 'canonical.mp4'), { force: true });
    const result = await prepareVideoFile(file, mime, (await fs.stat(file)).size, options);
    assert.equal(result.transcoded, true);
    assert.equal(result.mimeType, 'video/mp4');
    assert.equal(result.sourceMimeType, mime);
    assert.notEqual(result.path, file);
    assert.notEqual(result.sha256, result.sourceSha256);
    assert.ok(Math.abs(result.durationSeconds - result.sourceDurationSeconds) <= 0.1);
    const repeated = await videoContentFile(result.path, 'video/mp4', result.sizeBytes, options);
    assert.equal(repeated.sha256, result.sha256);
  });
}
await check('forged-mime-rejected', async () => {
  await assert.rejects(videoContentFile(mov, 'video/mp4', (await fs.stat(mov)).size, options), error => error.status === 422);
});
await check('over-duration-rejected', async () => {
  await assert.rejects(videoContentFile(long, 'video/mp4', (await fs.stat(long)).size, options), error => error.status === 422);
});
await check('corrupt-container-rejected', async () => {
  const file = path.join(directory, 'corrupt.mp4');
  const bytes = Buffer.concat([Buffer.from([0, 0, 0, 20]), Buffer.from('ftypisom'), Buffer.alloc(20)]);
  await fs.writeFile(file, bytes);
  await assert.rejects(videoContentFile(file, 'video/mp4', bytes.length, options), error => error.status === 422);
});
await check('missing-decoder-fails-closed', async () => {
  await assert.rejects(videoContentFile(mp4, 'video/mp4', (await fs.stat(mp4)).size,
    { ...options, ffmpegPath: path.join(directory, 'missing-decoder.exe') }), error => error.status === 503);
});
const report = { synthetic: true, platform: process.platform, realDecoder: true, cloud: false, actualIphoneDevice: false, results };
await fs.writeFile(path.join(directory, 'results.local.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));
