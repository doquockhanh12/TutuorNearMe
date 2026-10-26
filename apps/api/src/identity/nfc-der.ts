import { UnprocessableEntityException } from '@nestjs/common';

export function invalidNfc(code = 'KYC_NFC_DATA_INVALID'): never {
  throw new UnprocessableEntityException({ code, message: 'Chip evidence could not be independently verified' });
}
export interface Der { tag: number; value: Buffer; encoded: Buffer }

// Definite lengths only; never recurse into image/opaque OCTET STRING payloads.
export function derAt(data: Buffer, offset = 0): Der {
  const start = offset;
  if (offset >= data.length) invalidNfc();
  let tag = data[offset++]!;
  if ((tag & 31) === 31) {
    let count = 0, byte: number;
    do {
      if (offset >= data.length || ++count > 3) invalidNfc();
      byte = data[offset++]!; tag = tag * 256 + byte;
    } while (byte & 128);
  }
  if (offset >= data.length) invalidNfc();
  let length = data[offset++]!;
  if (length & 128) {
    const count = length & 127;
    if (!count || count > 4 || offset + count > data.length || data[offset] === 0) invalidNfc();
    length = 0;
    for (let i = 0; i < count; i++) length = length * 256 + data[offset++]!;
    if (length < 128) invalidNfc();
  }
  if (length > data.length - offset) invalidNfc();
  return { tag, value: data.subarray(offset, offset + length), encoded: data.subarray(start, offset + length) };
}
export function derOnly(data: Buffer, tag?: number): Der {
  const result = derAt(data);
  if (result.encoded.length !== data.length || (tag !== undefined && result.tag !== tag)) invalidNfc();
  return result;
}
export function derChildren(parent: Der): Der[] {
  const result: Der[] = [];
  for (let offset = 0; offset < parent.value.length;) {
    if (result.length >= 128) invalidNfc();
    const child = derAt(parent.value, offset); result.push(child); offset += child.encoded.length;
  }
  return result;
}
export function derInteger(node: Der | undefined): number {
  if (!node || node.tag !== 2 || !node.value.length || node.value.length > 4 || node.value[0]! & 128) invalidNfc();
  let value = 0; for (const byte of node.value) value = value * 256 + byte;
  return value;
}
export function oidIs(node: Der | undefined, hex: string): boolean {
  return node?.tag === 6 && node.value.toString('hex') === hex;
}
export function findBerTag(node: Der, tag: number, depth = 0): Der[] {
  if (depth > 8) invalidNfc();
  if (node.tag === tag) return [node];
  if (node.tag === 0x7f2e || node.tag === 0x5f2e) return [];
  if (!(node.encoded[0]! & 32)) return [];
  return derChildren(node).flatMap(child => findBerTag(child, tag, depth + 1));
}
