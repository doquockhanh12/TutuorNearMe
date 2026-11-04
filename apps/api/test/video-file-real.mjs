// Local synthetic-media benchmark. No database, credentials, network or provider calls.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
const execute = promisify(execFile);
const root = path.resolve('../..');
const output = path.join(root, 'artifacts/staging-test/video-file-benchmark');
await fs.mkdir(output, { recursive: true });
const options = { ffmpegPath: path.join(root, 'artifacts/staging-test/tools/ffmpeg/bin/ffmpeg.exe'),
  ffprobePath: path.join(root, 'artifacts/staging-test/tools/ffmpeg/bin/ffprobe.exe') };
if (process.argv[2] === 'child') {
  const mode = process.argv[3]; const file = process.argv[4];
  const validator = await import(pathToFileURL(path.join(output, `${mode}.mjs`)));
  global.gc?.(); const before = process.memoryUsage(); let peakRss = before.rss;
  const timer = setInterval(() => { peakRss = Math.max(peakRss, process.memoryUsage().rss); }, 5);
  const started = performance.now(); const size = (await fs.stat(file)).size;
  const actual = mode === 'baseline'
    ? await validator.videoContent(await fs.readFile(file), 'video/mp4', size, options)
    : await validator.videoContentFile(file, 'video/mp4', size, options);
  clearInterval(timer); peakRss = Math.max(peakRss, process.memoryUsage().rss);
  console.log(JSON.stringify({ mode, wallMs: Math.round(performance.now() - started), peakRss, rssGrowth: peakRss - before.rss, actual }));
} else {
  const baseline = (await execute('git', ['show', 'HEAD:apps/api/src/tutors/video-content.ts'], { cwd: root, windowsHide: true })).stdout;
  const current = await fs.readFile(path.join(root, 'apps/api/src/tutors/video-content.ts'), 'utf8');
  const isolated = await fs.readFile(path.join(root, 'apps/api/src/tutors/isolated-file-parser.ts'), 'utf8');
  await fs.writeFile(path.join(output, 'isolated-file-parser.mjs'), ts.transpileModule(isolated,
    { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } }).outputText);
  for (const [mode, source] of [['baseline', baseline], ['file', current]]) {
    const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } }).outputText
      .replace(/(['"])@nestjs\/common\1/g, JSON.stringify(import.meta.resolve('@nestjs/common')))
      .replace('./isolated-file-parser.js', './isolated-file-parser.mjs');
    await fs.writeFile(path.join(output, `${mode}.mjs`), compiled);
  }
  const file = path.join(output, 'synthetic-49mb.mp4');
  await execute(options.ffmpegPath, ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=teal:s=128x72:r=1',
    '-t', '2', '-an', '-c:v', 'libx264', '-threads', '1', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', file], { windowsHide: true });
  const target = 49_000_000; const original = (await fs.stat(file)).size;
  const handle = await fs.open(file, 'a');
  try {
    const atom = Buffer.alloc(8); atom.writeUInt32BE(target - original); atom.write('free', 4); await handle.write(atom);
    let remaining = target - original - 8; const chunk = Buffer.alloc(65_536);
    while (remaining) { const count = Math.min(remaining, chunk.length); await handle.write(chunk, 0, count); remaining -= count; }
  } finally { await handle.close(); }
  const runs = [];
  for (const mode of ['baseline', 'file']) {
    const result = await execute(process.execPath, ['--expose-gc', path.resolve('test/video-file-real.mjs'), 'child', mode, file],
      { cwd: path.resolve('.'), windowsHide: true, timeout: 180_000 });
    runs.push(JSON.parse(result.stdout.trim()));
  }
  assert.deepEqual(runs[0].actual, runs[1].actual);
  assert.equal(runs[1].actual.sizeBytes, target);
  const report = { synthetic: true, sizeBytes: target, runs, sameValidatedContent: true,
    note: 'Single local host comparison; decoder child RSS excluded; this does not measure live Storage or production HTTP throughput.' };
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
}
