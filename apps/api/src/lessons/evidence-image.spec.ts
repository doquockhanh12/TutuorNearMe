import { describe, it, expect } from 'vitest';
import { deflateSync } from 'node:zlib';
import { evidenceImage } from './evidence-image.js';

function crc32(bytes: Buffer) {
  let c = 0xffffffff;
  for (const b of bytes) {
    c ^= b;
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ ((c & 1) ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const size = Buffer.alloc(4);
  const crc = Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([size, body, crc]);
}

const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export function testPng(ancillary: Buffer[] = []) {
  const h = Buffer.alloc(13);
  h.writeUInt32BE(1, 0);
  h.writeUInt32BE(1, 4);
  h[8] = 8;
  h[9] = 6;
  return Buffer.concat([
    signature,
    chunk('IHDR', h),
    ...ancillary,
    chunk('IDAT', deflateSync(Buffer.from([0, 20, 40, 60, 255]))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

describe('Evidence trust boundary', () => {
  it('validates pixel stream and hashes actual bytes', () => {
    const p = testPng();
    expect(evidenceImage(p).buffer).toEqual(p);
    expect(evidenceImage(p).sha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it('accepts supported PNG metadata and strips it from stored bytes', () => {
    const metadata = [
      ['sRGB', Buffer.from([0])],
      ['gAMA', Buffer.from([0, 1, 0, 0])],
      ['cHRM', Buffer.from([0, 0, 0x7a, 0x26, 0, 0, 0x80, 0x84, 0, 0, 0xfa, 0, 0, 0, 0x80, 0xe8, 0, 0, 0x75, 0x30, 0, 0, 0xea, 0x60, 0, 0, 0x3a, 0x98, 0, 0, 0x17, 0x70])],
      ['pHYs', Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 1])],
    ] as const;

    for (const [type, data] of metadata) {
      const input = testPng([chunk(type, data)]);
      const stored = evidenceImage(input).buffer;
      expect(stored).not.toEqual(input);
      expect(stored.includes(Buffer.from(type))).toBe(false);
      expect(stored).toEqual(testPng());
    }
  });

  it.each(['tEXt', 'iTXt', 'eXIf', 'acTL'])('rejects unsupported %s chunks', (type) => {
    expect(() => evidenceImage(testPng([chunk(type, Buffer.from('metadata'))]))).toThrow();
  });

  it('rejects malformed ancillary chunk lengths and CRCs', () => {
    const withMetadata = testPng([chunk('gAMA', Buffer.from([0, 1, 0, 0]))]);
    const metadataOffset = 8 + 25;
    const badCrc = Buffer.from(withMetadata);
    badCrc[metadataOffset + 12] ^= 1;

    const badLength = Buffer.from(withMetadata);
    badLength.writeUInt32BE(5, metadataOffset);

    expect(() => evidenceImage(badCrc)).toThrow();
    expect(() => evidenceImage(badLength)).toThrow();
  });

  it('rejects spoofed MIME/signature', () => {
    expect(() => evidenceImage(Buffer.from('<svg onload="alert(1)"/>'))).toThrow();
  });

  it('rejects CRC damage and appended payloads', () => {
    const p = testPng();
    p[45] ^= 1;
    expect(() => evidenceImage(p)).toThrow();
    expect(() => evidenceImage(Buffer.concat([testPng(), Buffer.from('payload')]))).toThrow();
  });

  it('bounds image upload size', () => {
    expect(() => evidenceImage(Buffer.alloc(5242881))).toThrow();
  });
});