import { createHash } from 'node:crypto';
import { ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { createRequire } from 'node:module';
import { runIsolatedFileProcess } from './isolated-file-parser.js';

export const credentialMaximumBytes = 10 * 1024 * 1024;
const maximumPixels = 16_000_000;
let parsing = 0;
const require = createRequire(import.meta.url);
const pdfLibrary = require.resolve('pdf-lib');
const imageLibrary = require.resolve('sharp');

// Untrusted decompression runs outside NestJS with process-wide memory, CPU and wall limits.
const parser = `
const { readFileSync } = require('node:fs');
const bytes = readFileSync(0);
const mime = process.argv[1];
(async () => {
  if (mime === 'application/pdf') {
    const { PDFDocument, PDFDict, PDFName } = require(process.argv[2]);
    const pdf = await PDFDocument.load(bytes, { ignoreEncryption: false, throwOnInvalidObject: true, updateMetadata: false });
    if (pdf.isEncrypted || pdf.getPageCount() < 1 || pdf.getPageCount() > 200) throw Error();
    const objects = pdf.context.enumerateIndirectObjects();
    if (objects.length > 10000) throw Error();
    const keys = new Set(['JS','JavaScript','AA','OpenAction','EmbeddedFiles','EF','XFA','RichMedia','Launch','SubmitForm','ImportData']);
    const actions = new Set(['JavaScript','Launch','SubmitForm','ImportData','GoToR','GoToE','Rendition','RichMediaExecute','URI']);
    const media = new Set(['FileAttachment','RichMedia','Movie','Sound','EmbeddedFile']);
    const seen = new Set();
    function inspect(value, depth) {
      if (!value || typeof value !== 'object' || seen.has(value)) return;
      if (depth > 100 || seen.size > 50000) throw Error();
      seen.add(value);
      if (value instanceof PDFDict) {
        for (const [key, child] of value.entries()) {
          const name = key.decodeText();
          const resolved = pdf.context.lookup(child);
          if (keys.has(name) || (name === 'S' && resolved instanceof PDFName && actions.has(resolved.decodeText()))
            || (['Type','Subtype'].includes(name) && resolved instanceof PDFName && media.has(resolved.decodeText()))) throw Error();
          inspect(resolved, depth + 1);
        }
      } else if ('dict' in value) inspect(value.dict, depth + 1);
      else if (typeof value.asArray === 'function') for (const child of value.asArray()) inspect(pdf.context.lookup(child), depth + 1);
    }
    for (const [, object] of objects) inspect(object, 0);
    for (const page of pdf.getPages()) {
      const { width, height } = page.getSize();
      if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 || width > 20000 || height > 20000) throw Error();
    }
  } else {
    const sharp = require(process.argv[3]);
    sharp.cache(false); sharp.concurrency(1);
    const image = sharp(bytes, { limitInputPixels: ${maximumPixels}, failOn: 'warning', sequentialRead: true });
    const metadata = await image.metadata();
    if (metadata.format !== (mime === 'image/png' ? 'png' : 'jpeg') || !metadata.width || !metadata.height
      || metadata.width * metadata.height > ${maximumPixels} || (metadata.pages ?? 1) !== 1) throw Error();
    await image.timeout({ seconds: 4 }).raw().toBuffer();
  }
  process.stdout.write('VALID');
})().catch(() => { process.exitCode = 1; });`;

// Metadata is only a hint. Every accepted image is decoded and every PDF object is parsed.
export async function credentialContent(bytes: Buffer, claimedMime: string, claimedSize: number) {
  const invalid = () => new UnprocessableEntityException({ code: 'DOCUMENT_INVALID_CONTENT', message: 'Use a valid PDF, PNG or JPEG document' });
  if (!bytes.length || bytes.length > credentialMaximumBytes || bytes.length !== claimedSize) throw invalid();
  if (!['application/pdf', 'image/png', 'image/jpeg'].includes(claimedMime)) throw invalid();
  if (claimedMime === 'application/pdf'
    && (!/^%PDF-1\.[0-7]/.test(bytes.toString('ascii', 0, 8)) || !/%%EOF\s*$/.test(bytes.subarray(-1024).toString('ascii')))) throw invalid();
  if (parsing >= 2) throw new ServiceUnavailableException({ code: 'DOCUMENT_VALIDATION_BUSY', message: 'Document validation is busy; retry shortly' });
  parsing++;
  try {
    const result = await runIsolatedFileProcess(process.execPath,
      ['--max-old-space-size=128', '--max-semi-space-size=16', '--stack-size=4096', '-e', parser, claimedMime, pdfLibrary, imageLibrary],
      { timeoutMs: 5000, maxRssBytes: 384 * 1024 * 1024, cpuSeconds: 4, maxOutputBytes: 4096 }, bytes);
    if (result.stdout !== 'VALID') throw invalid();
  } catch { throw invalid(); } finally { parsing--; }
  return { mimeType: claimedMime, sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
}
