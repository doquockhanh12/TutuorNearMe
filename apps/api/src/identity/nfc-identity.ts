import { derOnly, findBerTag, invalidNfc } from './nfc-der.js';
import { imageEvidence } from './regula-schema.js';

export function identityName(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').replace(/[Đđ]/g, 'D')
    .toUpperCase().replace(/[<\s]+/g, ' ').trim();
}
function digit(value: string, expected: string) {
  if (!/^\d$/.test(expected)) invalidNfc();
  const weights = [7, 3, 1]; let total = 0;
  for (let i = 0; i < value.length; i++) {
    const c = value[i]!, n = c === '<' ? 0 : /[0-9]/.test(c) ? Number(c) : c.charCodeAt(0) - 55;
    total += n * weights[i % 3]!;
  }
  if (total % 10 !== Number(expected)) invalidNfc();
}

/** ICAO TD1 only. National/private DG13 layouts are not guessed from byte offsets. */
export function readSignedIdentity(dg1: Buffer) {
  const fields = findBerTag(derOnly(dg1, 0x61), 0x5f1f);
  if (fields.length !== 1) invalidNfc('KYC_NFC_DOCUMENT_PROFILE_UNSUPPORTED');
  const mrz = fields[0]!.value.toString('ascii');
  if (!/^[A-Z0-9<]{90}$/.test(mrz) || !Buffer.from(mrz, 'ascii').equals(fields[0]!.value)) invalidNfc('KYC_NFC_DOCUMENT_PROFILE_UNSUPPORTED');
  const a = mrz.slice(0, 30), b = mrz.slice(30, 60), name = mrz.slice(60);
  if (!/^[ACI][A-Z<]VNM/.test(a) || b.slice(15, 18) !== 'VNM') invalidNfc('KYC_NFC_DOCUMENT_PROFILE_UNSUPPORTED');
  let number = a.slice(5, 14).replace(/<+$/, '');
  if (a[14] === '<') {
    const extension = a.slice(15).replace(/<+$/, '');
    if (extension.length < 2) invalidNfc();
    number += extension.slice(0, -1); digit(number, extension.at(-1)!);
  } else {
    digit(a.slice(5, 14), a[14]!);
    // VNM TD1 can store the national ID separately from the nine-character document serial.
    const personal = a.slice(15, 30);
    if (/^\d{12}<<\d$/.test(personal)) {
      number = personal.slice(0, 12);
      digit(number, personal[14]!);
    }
  }
  digit(b.slice(0, 6), b[6]!); digit(b.slice(8, 14), b[14]!);
  digit(a.slice(5, 30) + b.slice(0, 7) + b.slice(8, 15) + b.slice(18, 29), b[29]!);
  if (!/^\d{12}$/.test(number) || !/^\d{6}$/.test(b.slice(0, 6))) invalidNfc('KYC_NFC_DOCUMENT_PROFILE_UNSUPPORTED');
  return { documentNumber: number, birthDateYYMMDD: b.slice(0, 6), name: identityName(name) };
}

export function chipPortraitImage(value: string) {
  if (typeof value !== 'string' || value.length > 8000000 || value.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) invalidNfc('KYC_NFC_IMAGE_UNSUPPORTED');
  const data = Buffer.from(value, 'base64');
  if (data.toString('base64') !== value) invalidNfc('KYC_NFC_IMAGE_UNSUPPORTED');
  if (data.subarray(0, 12).equals(Buffer.from('0000000c6a5020200d0a870a', 'hex'))
    || data.subarray(0, 4).equals(Buffer.from('ff4fff51', 'hex'))) return { base64: value, mimeType: 'image/jp2' as const };
  return imageEvidence(value);
}

/** ISO/IEC 19794-5 FAC 010, one face. The signed original is retained, including JP2. */
export function readSignedPortrait(dg2: Buffer) {
  const root = derOnly(dg2, 0x75);
  const fields = [...findBerTag(root, 0x5f2e), ...findBerTag(root, 0x7f2e)];
  if (fields.length !== 1) invalidNfc('KYC_NFC_IMAGE_UNSUPPORTED');
  const data = fields[0]!.value;
  if (data.length < 46 || data.toString('ascii', 0, 8) !== 'FAC\0' + '010\0'
    || data.readUInt32BE(8) !== data.length || data.readUInt16BE(12) !== 1
    || data.readUInt32BE(14) + 14 !== data.length) invalidNfc('KYC_NFC_IMAGE_UNSUPPORTED');
  const imageInfo = 34 + data.readUInt16BE(18) * 8;
  if (imageInfo + 12 >= data.length || ![0, 1].includes(data[imageInfo + 1]!)) invalidNfc('KYC_NFC_IMAGE_UNSUPPORTED');
  const width = data.readUInt16BE(imageInfo + 2), height = data.readUInt16BE(imageInfo + 4);
  if (!width || !height || width > 4096 || height > 4096) invalidNfc('KYC_NFC_IMAGE_UNSUPPORTED');
  const image = chipPortraitImage(data.subarray(imageInfo + 12).toString('base64'));
  if ((data[imageInfo + 1] === 1) !== (image.mimeType === 'image/jp2')) invalidNfc('KYC_NFC_IMAGE_UNSUPPORTED');
  return image;
}
