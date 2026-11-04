import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { PDFDocument, PDFName } from 'pdf-lib';
import sharp from 'sharp';
import { credentialContent, credentialMaximumBytes } from './credential-content.js';

async function pdfBytes(mutate?: (doc: PDFDocument) => Promise<void> | void) {
  const pdf = await PDFDocument.create(); pdf.addPage(); await mutate?.(pdf);
  return Buffer.from(await pdf.save());
}

describe('credential content trust boundary', { timeout: 15000 }, () => {
  it.each(['png', 'jpeg'] as const)('fully decodes %s and computes actual SHA256', async format => {
    const bytes = await sharp({ create: { width: 2, height: 3, channels: 3, background: '#fff' } }).toFormat(format).toBuffer();
    expect(await credentialContent(bytes, `image/${format}`, bytes.length)).toEqual({
      mimeType: `image/${format}`, sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'),
    });
  });
  it('parses an object-stream PDF with real pages', async () => {
    const bytes = await pdfBytes();
    expect(await credentialContent(bytes, 'application/pdf', bytes.length)).toMatchObject({ mimeType: 'application/pdf', sizeBytes: bytes.length });
  });
  it.each(['image/png', 'image/jpeg', 'application/pdf'])('rejects MIME spoofing and magic-only %s', async mime => {
    const bytes = Buffer.from(mime === 'application/pdf' ? '%PDF-1.7\ninvalid\n%%EOF' : mime === 'image/png' ? '\x89PNG\r\n\x1a\n' : '\xff\xd8\xff\xd9', 'binary');
    await expect(credentialContent(bytes, mime, bytes.length)).rejects.toMatchObject({ status: 422 });
  });
  it('rejects claimed size mismatch and technical byte cap', async () => {
    const bytes = await pdfBytes();
    await expect(credentialContent(bytes, 'application/pdf', bytes.length + 1)).rejects.toMatchObject({ status: 422 });
    await expect(credentialContent(Buffer.alloc(credentialMaximumBytes + 1), 'image/png', credentialMaximumBytes + 1)).rejects.toMatchObject({ status: 422 });
  });
  it('rejects images exceeding decoded pixel limit', async () => {
    const bytes = await sharp({ create: { width: 4100, height: 4100, channels: 3, background: '#fff' } }).png().toBuffer();
    await expect(credentialContent(bytes, 'image/png', bytes.length)).rejects.toMatchObject({ status: 422 });
  });
  it('rejects JavaScript in parsed PDF dictionaries', async () => {
    const bytes = await pdfBytes(pdf => pdf.addJavaScript('x', 'app.alert(1)'));
    await expect(credentialContent(bytes, 'application/pdf', bytes.length)).rejects.toMatchObject({ status: 422 });
  });
  it('rejects attachments in parsed PDF name trees', async () => {
    const bytes = await pdfBytes(pdf => pdf.attach(new Uint8Array([1, 2, 3]), 'secret.bin'));
    await expect(credentialContent(bytes, 'application/pdf', bytes.length)).rejects.toMatchObject({ status: 422 });
  });
  it('rejects indirect external-action names rather than scanning raw bytes', async () => {
    const bytes = await pdfBytes(pdf => {
      const action = pdf.context.obj({ Type: 'Action', S: pdf.context.register(PDFName.of('URI')), URI: 'https://example.com' });
      pdf.catalog.set(PDFName.of('A'), pdf.context.register(action));
    });
    await expect(credentialContent(bytes, 'application/pdf', bytes.length)).rejects.toMatchObject({ status: 422 });
  });
  it('rejects PDFs over bounded page count', async () => {
    const bytes = await pdfBytes(pdf => { for (let i = 0; i < 200; i++) pdf.addPage(); });
    await expect(credentialContent(bytes, 'application/pdf', bytes.length)).rejects.toMatchObject({ status: 422 });
  });
  it('accepts the exact 200-page PDF limit', async () => {
    const bytes = await pdfBytes(pdf => { for (let i = 1; i < 200; i++) pdf.addPage(); });
    expect(await credentialContent(bytes, 'application/pdf', bytes.length)).toMatchObject({ mimeType: 'application/pdf', sizeBytes: bytes.length });
  });
  it('rejects truncated image payloads even when their header is valid', async () => {
    const bytes = await sharp({ create: { width: 100, height: 100, channels: 3, background: '#fff' } }).png().toBuffer();
    const truncated = bytes.subarray(0, bytes.length - 40);
    await expect(credentialContent(truncated, 'image/png', truncated.length)).rejects.toMatchObject({ status: 422 });
  });
  it('bounds simultaneous parser processes and recovers slots after they finish', async () => {
    const bytes = await pdfBytes();
    const first = credentialContent(bytes, 'application/pdf', bytes.length);
    const second = credentialContent(bytes, 'application/pdf', bytes.length);
    await expect(credentialContent(bytes, 'application/pdf', bytes.length)).rejects.toMatchObject({ status: 503 });
    await Promise.all([first, second]);
    expect(await credentialContent(bytes, 'application/pdf', bytes.length)).toMatchObject({ mimeType: 'application/pdf' });
  });
});
