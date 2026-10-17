import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const directory = new URL('./references/', import.meta.url);
await mkdir(directory, { recursive: true });
const manifest = JSON.parse(await readFile(new URL('./discovery.json', import.meta.url), 'utf8'));
const results = await Promise.all(manifest.screens.map(async screen => {
  const id = screen.name.split('/').at(-1);
  if (!/^[a-z0-9]+$/i.test(id)) throw new Error('Unexpected screen ID');
  const files = [];
  for (const [kind, asset, extension] of [['html', screen.htmlCode, 'html'], ['screenshot', screen.screenshot, 'png']]) {
    if (!asset?.downloadUrl) { files.push({ kind, status: 'MISSING' }); continue; }
    try {
      const response = await fetch(asset.downloadUrl, { signal: AbortSignal.timeout(45000) });
      if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
      const bytes = Buffer.from(await response.arrayBuffer());
      if (!bytes.length) throw new Error('Empty response');
      const filename = `${id}.${extension}`;
      await writeFile(new URL(filename, directory), bytes);
      files.push({ kind, status: 'PASS', httpStatus: response.status, file: `references/${filename}`,
        bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
    } catch (error) { files.push({ kind, status: 'FAIL', error: error.message }); }
  }
  console.log(`${id}: ${files.map(file => `${file.kind} ${file.status}`).join(', ')}`);
  return { id, title: screen.title, files };
}));
await writeFile(new URL('./reference-access.json', import.meta.url), JSON.stringify(results, null, 2) + '\n');
if (results.some(screen => screen.files.some(file => file.status !== 'PASS'))) process.exitCode = 1;
