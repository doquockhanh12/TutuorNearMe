import { describe, expect, it } from 'vitest';
import { readSignedIdentity } from './nfc-identity.js';

// Fictitious identifiers and names only; no real chip data is stored in these fixtures.
const personal = '000000000001', serial = '000000001';
const check = (s: string) => String(s.split('').reduce((sum, c, i) => sum
  + (c === '<' ? 0 : /\d/.test(c) ? Number(c) : c.charCodeAt(0) - 55) * [7, 3, 1][i % 3]!, 0) % 10);
const encode = (mrz: string) => Buffer.concat([Buffer.from([0x61, 93, 0x5f, 0x1f, 90]), Buffer.from(mrz, 'ascii')]);
function fixture({ extended = false, optional = personal + '<<' + check(personal), issuer = 'VNM', nationality = 'VNM' } = {}) {
  const a = 'I<' + issuer + (extended
    ? personal.slice(0, 9) + '<' + (personal.slice(9) + check(personal)).padEnd(15, '<')
    : serial + check(serial) + optional);
  let b = '000101' + check('000101') + '<400101' + check('400101') + nationality + '<'.repeat(11);
  b += check(a.slice(5) + b.slice(0, 7) + b.slice(8, 15) + b.slice(18));
  return a + b + 'SYNTHETIC<<HOLDER'.padEnd(30, '<');
}
function alterCheck(mrz: string, index: number) {
  const chars = mrz.split(''); chars[index] = String((Number(chars[index]) + 1) % 10);
  if (index !== 59) chars[59] = check(chars.slice(5, 30).join('') + chars.slice(30, 37).join('')
    + chars.slice(38, 45).join('') + chars.slice(48, 59).join(''));
  return chars.join('');
}

describe('VNM signed TD1 identity profiles', () => {
  it('reads the separate 12-digit personal number instead of the nine-digit serial', () => {
    expect(readSignedIdentity(encode(fixture()))).toEqual({ documentNumber: personal,
      birthDateYYMMDD: '000101', name: 'SYNTHETIC HOLDER' });
  });
  it('preserves the legacy extended document-number profile', () => {
    expect(readSignedIdentity(encode(fixture({ extended: true }))).documentNumber).toBe(personal);
  });
  it.each([14, 29, 36, 44, 59])('rejects a wrong check digit at position %s, even with a recomputed composite', index => {
    expect(() => readSignedIdentity(encode(alterCheck(fixture(), index)))).toThrowError(
      expect.objectContaining({ status: 422, response: expect.objectContaining({ code: 'KYC_NFC_DATA_INVALID' }) }));
  });
  it.each([personal + '<<<', personal + 'A<1', '<'.repeat(15)])('does not guess an identity from an unsupported optional-field shape', optional => {
    expect(() => readSignedIdentity(encode(fixture({ optional })))).toThrowError(
      expect.objectContaining({ response: expect.objectContaining({ code: 'KYC_NFC_DOCUMENT_PROFILE_UNSUPPORTED' }) }));
  });
  it.each([{ issuer: 'UTO' }, { nationality: 'UTO' }])('rejects non-VNM issuer/nationality', fields => {
    expect(() => readSignedIdentity(encode(fixture(fields)))).toThrowError(
      expect.objectContaining({ response: expect.objectContaining({ code: 'KYC_NFC_DOCUMENT_PROFILE_UNSUPPORTED' }) }));
  });
  it('rejects non-ASCII bytes instead of accepting an ASCII-decoding alias', () => {
    const input = encode(fixture()); input[5] = input[5]! | 0x80;
    expect(() => readSignedIdentity(input)).toThrowError(
      expect.objectContaining({ response: expect.objectContaining({ code: 'KYC_NFC_DOCUMENT_PROFILE_UNSUPPORTED' }) }));
  });
  it('rejects multiple MRZ fields rather than picking one', () => {
    const field = encode(fixture()).subarray(2);
    const input = Buffer.concat([Buffer.from([0x61, 0x81, field.length * 2]), field, field]);
    expect(() => readSignedIdentity(input)).toThrowError(
      expect.objectContaining({ response: expect.objectContaining({ code: 'KYC_NFC_DOCUMENT_PROFILE_UNSUPPORTED' }) }));
  });
});
