import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { NfcCryptoService } from './nfc-crypto.service.js';
import type { CompleteNfcDto } from './nfc-evidence.dto.js';

// Opt-in real CMS/CSCA tests, no server, device, Docker, Cloud or real personal data.
const openssl = process.env.EKYC_TEST_OPENSSL_PATH;
const tlv = (tag: number, data: Buffer) => {
  const hex = tag.toString(16).padStart(tag > 255 ? 4 : 2, '0');
  const size = data.length < 128 ? Buffer.from([data.length])
    : data.length < 256 ? Buffer.from([0x81, data.length]) : Buffer.from([0x82, data.length >> 8, data.length & 255]);
  return Buffer.concat([Buffer.from(hex, 'hex'), size, data]);
};
const seq = (...parts: Buffer[]) => tlv(0x30, Buffer.concat(parts));
const integer = (n: number) => tlv(2, Buffer.from([n]));
const oid = (hex: string) => tlv(6, Buffer.from(hex, 'hex'));
const checkDigit = (value: string) => String([...value].reduce((sum, c, i) => sum
  + (c === '<' ? 0 : /\d/.test(c) ? Number(c) : c.charCodeAt(0) - 55) * [7, 3, 1][i % 3]!, 0) % 10);

describe.skipIf(!openssl)('Independent NFC CMS, signed DGs and fresh AA proof', () => {
  let folder: string, input: CompleteNfcDto, service: NfcCryptoService;
  const challenge = '1122334455667788';
  const run = (...args: string[]) => {
    if (!openssl) throw new Error('Set EKYC_TEST_OPENSSL_PATH to an operator-approved OpenSSL 3 binary');
    execFileSync(openssl, args, { timeout: 15000, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  };
  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'tnm-nfc-proof-'));
    const file = (name: string) => join(folder, name);
    run('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/C=VN/CN=Synthetic Test CSCA',
      '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign', '-keyout', file('ca.key'), '-out', file('ca.pem'));
    run('req', '-new', '-newkey', 'rsa:2048', '-nodes', '-subj', '/C=VN/CN=Synthetic Document Signer', '-keyout', file('ds.key'), '-out', file('ds.csr'));
    await writeFile(file('ds.ext'), 'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\n', { mode: 0o600 });
    run('x509', '-req', '-in', file('ds.csr'), '-CA', file('ca.pem'), '-CAkey', file('ca.key'), '-CAcreateserial', '-days', '1', '-extfile', file('ds.ext'), '-out', file('ds.pem'));
    run('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/C=VN/CN=Different Synthetic CSCA',
      '-addext', 'basicConstraints=critical,CA:TRUE', '-keyout', file('other-ca.key'), '-out', file('other-ca.pem'));
    const number = '000000000001';
    const serial = '000000001';
    const a = 'I<VNM' + serial + checkDigit(serial) + number + '<<' + checkDigit(number);
    let b = '000101' + checkDigit('000101') + '<400101' + checkDigit('400101') + 'VNM' + '<'.repeat(11);
    b += checkDigit(a.slice(5) + b.slice(0, 7) + b.slice(8, 15) + b.slice(18));
    const dg1 = tlv(0x61, tlv(0x5f1f, Buffer.from(a + b + 'SYNTHETIC<<HOLDER'.padEnd(30, '<'))));
    const jpeg = Buffer.from('ffd8ff' + '00'.repeat(20) + 'ffd9', 'hex');
    const fac = Buffer.alloc(46 + jpeg.length); fac.write('FAC\0' + '010\0', 'ascii');
    fac.writeUInt32BE(fac.length, 8); fac.writeUInt16BE(1, 12); fac.writeUInt32BE(fac.length - 14, 14);
    fac.writeUInt16BE(1, 36); fac.writeUInt16BE(1, 38); jpeg.copy(fac, 46);
    const dg2 = tlv(0x75, tlv(0x7f61, tlv(0x7f60, tlv(0x5f2e, fac))));
    const key = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const dg14 = tlv(0x6e, tlv(0x31, seq(oid('678108010105'), integer(1), oid('2a8648ce3d040302'))));
    const dg15 = tlv(0x6f, key.publicKey.export({ format: 'der', type: 'spki' }));
    const groups = [[1, dg1], [2, dg2], [14, dg14], [15, dg15]] as const;
    const entries = groups.map(([n, data]) => seq(integer(n), tlv(4, createHash('sha256').update(data).digest())));
    const lds = seq(integer(0), seq(oid('608648016503040201')), seq(...entries));
    await writeFile(file('lds.der'), lds, { mode: 0o600 });
    run('cms', '-sign', '-binary', '-nodetach', '-md', 'sha256', '-econtent_type', '2.23.136.1.1.1',
      '-signer', file('ds.pem'), '-inkey', file('ds.key'), '-in', file('lds.der'), '-outform', 'DER', '-out', file('sod.der'));
    input = { verificationId: '11111111-1111-4111-8111-111111111111', operationId: '22222222-2222-4222-8222-222222222222',
      challenge, sod: (await readFile(file('sod.der'))).toString('base64'),
      dataGroups: groups.map(([number, data]) => ({ number, data: data.toString('base64') })),
      activeAuthentication: { signature: sign('sha256', Buffer.from(challenge, 'hex'), key.privateKey).toString('base64') } };
    service = new NfcCryptoService(new ConfigService({ EKYC_OPENSSL_PATH: openssl, EKYC_NFC_CSCA_FILE: file('ca.pem') }));
  }, 60000);
  afterAll(async () => {
    if (folder && dirname(resolve(folder)) === resolve(tmpdir()) && basename(folder).startsWith('tnm-nfc-proof-')) await rm(folder, { recursive: true });
  });
  it('validates PA and a fresh ECDSA AA signature without requiring CA as well', async () => {
    const result = await service.verify(input, challenge);
    expect(result.checks).toEqual({ pa: 'passed', aa: 'passed', ca: 'unverified' });
    expect(result.authenticated).toBe(true);
    expect(result.identity.documentNumber).toBe('000000000001');
  });
  it('PA alone never establishes anti-cloning or final verification', async () => {
    const result = await service.verify({ ...input, activeAuthentication: undefined }, challenge);
    expect(result.checks.pa).toBe('passed'); expect(result.checks.aa).toBe('unverified'); expect(result.authenticated).toBe(false);
  });
  it('rejects a changed DG even if the phone reports success', async () => {
    const groups = input.dataGroups.map(group => ({ ...group })); groups[1]!.data = Buffer.from('tampered').toString('base64');
    await expect(service.verify({ ...input, dataGroups: groups }, challenge)).rejects.toMatchObject({ response: { code: 'KYC_NFC_DG_HASH_MISMATCH' } });
  });
  it('rejects replay of an old AA signature against a new challenge', async () => {
    const next = '8877665544332211';
    await expect(service.verify({ ...input, challenge: next }, next)).rejects.toMatchObject({ response: { code: 'KYC_NFC_AA_FAILED' } });
  });
  it('rejects a substituted challenge before processing certificates', async () => {
    await expect(service.verify(input, '8877665544332211')).rejects.toMatchObject({ response: { code: 'KYC_NFC_CHALLENGE_INVALID' } });
  });
  it('does not trust a valid document signature chained to a different CSCA', async () => {
    const other = new NfcCryptoService(new ConfigService({ EKYC_OPENSSL_PATH: openssl, EKYC_NFC_CSCA_FILE: join(folder, 'other-ca.pem') }));
    await expect(other.verify(input, challenge)).rejects.toMatchObject({ response: { code: 'KYC_NFC_PA_FAILED' } });
  });
  it('rejects a forged SOD signature and missing signed portrait data', async () => {
    const sod = Buffer.from(input.sod, 'base64'); sod[sod.length - 1]! ^= 1;
    await expect(service.verify({ ...input, sod: sod.toString('base64') }, challenge)).rejects.toMatchObject({ response: { code: 'KYC_NFC_PA_FAILED' } });
    await expect(service.verify({ ...input, dataGroups: input.dataGroups.filter(group => group.number !== 2) }, challenge))
      .rejects.toMatchObject({ response: { code: 'KYC_NFC_SIGNED_IDENTITY_REQUIRED' } });
  });
});
