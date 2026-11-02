import { createHash } from 'node:crypto';
import { ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { createRequire } from 'node:module';
import { Worker } from 'node:worker_threads';
import sharp from 'sharp';

export const credentialMaximumBytes = 10 * 1024 * 1024;
const maximumPixels = 16_000_000;
let parsing = 0;
const pdfLibrary = createRequire(import.meta.url).resolve('pdf-lib');
// Keep untrusted PDF object-stream decompression off the API event loop and bound its heap/time.
const pdfWorker = `
const { parentPort, workerData } = require('node:worker_threads');
const { PDFDocument, PDFDict, PDFName } = require(workerData.library);
(async () => {
  const pdf = await PDFDocument.load(workerData.bytes, { ignoreEncryption: false, throwOnInvalidObject: true, updateMetadata: false });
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
    const {width,height} = page.getSize();
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 || width > 20000 || height > 20000) throw Error();
  }
  parentPort.postMessage(true);
})().catch(() => parentPort.postMessage(false));`;

async function inspectPdf(bytes: Buffer) {
  return new Promise<void>((resolve, reject) => {
    // This worker runs plain JS; inheriting API/test TypeScript loaders delays its bounded startup.
    const worker = new Worker(pdfWorker, { eval: true, execArgv: [], workerData: { library: pdfLibrary, bytes: new Uint8Array(bytes) },
      stdout: true, stderr: true, resourceLimits: { maxOldGenerationSizeMb: 128, maxYoungGenerationSizeMb: 16, stackSizeMb: 4 } });
    worker.stdout.resume(); worker.stderr.resume();
    let settled = false;
    const finish = (valid: boolean) => {
      if (settled) return; settled = true;
      clearTimeout(timer); void worker.terminate(); if (valid) resolve(); else reject(new Error('Invalid PDF'));
    };
    const timer = setTimeout(() => finish(false), 5000);
    worker.once('message', result => finish(result === true));
    worker.once('error', () => finish(false));
    worker.once('exit', code => { if (code !== 0) finish(false); });
  });
}

// Metadata is only a hint: every accepted image is decoded and every PDF object is parsed.
export async function credentialContent(bytes: Buffer, claimedMime: string, claimedSize: number) {
  const invalid = () => new UnprocessableEntityException({ code: 'DOCUMENT_INVALID_CONTENT', message: 'Use a valid PDF, PNG or JPEG document' });
  if (!bytes.length || bytes.length > credentialMaximumBytes || bytes.length !== claimedSize) throw invalid();
  if (parsing >= 2) throw new ServiceUnavailableException({ code: 'DOCUMENT_VALIDATION_BUSY', message: 'Document validation is busy; retry shortly' });
  parsing++;
  try {
    if (claimedMime === 'application/pdf') {
      if (!/^%PDF-1\.[0-7]/.test(bytes.toString('ascii', 0, 8)) || !/%%EOF\s*$/.test(bytes.subarray(-1024).toString('ascii'))) throw invalid();
      await inspectPdf(bytes);
    } else if (claimedMime === 'image/png' || claimedMime === 'image/jpeg') {
      const image = sharp(bytes, { limitInputPixels: maximumPixels, failOn: 'warning', sequentialRead: true });
      const metadata = await image.metadata();
      if (metadata.format !== (claimedMime === 'image/png' ? 'png' : 'jpeg') || !metadata.width || !metadata.height
        || metadata.width * metadata.height > maximumPixels || (metadata.pages ?? 1) !== 1) throw invalid();
      await image.timeout({ seconds: 5 }).raw().toBuffer();
    } else throw invalid();
  } catch { throw invalid(); } finally { parsing--; }
  return { mimeType: claimedMime, sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
}
