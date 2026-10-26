import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, createPublicKey, timingSafeEqual, verify, X509Certificate } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { spawn } from 'node:child_process';
import type { CompleteNfcDto } from './nfc-evidence.dto.js';
import { derChildren, derInteger, derOnly, invalidNfc, oidIs, type Der } from './nfc-der.js';
import { readSignedIdentity, readSignedPortrait } from './nfc-identity.js';

export type ChipCheck = 'passed' | 'failed' | 'not_supported' | 'unverified';
export interface ChipChecks { pa: ChipCheck; aa: ChipCheck; ca: ChipCheck }
function unavailable(code: string): never {
  throw new ServiceUnavailableException({ code, message: 'Independent chip verification is unavailable' });
}
const hashes: Record<string, string> = { '2b0e03021a': 'sha1', '608648016503040201': 'sha256',
  '608648016503040202': 'sha384', '608648016503040203': 'sha512' };
const ecHashes: Record<string, string> = { '2a8648ce3d0401': 'sha1', '2a8648ce3d040301': 'sha224',
  '2a8648ce3d040302': 'sha256', '2a8648ce3d040303': 'sha384', '2a8648ce3d040304': 'sha512' };

function bytes(value: string, max: number): Buffer {
  if (typeof value !== 'string' || !value.length || value.length > Math.ceil(max / 3) * 4
    || value.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) invalidNfc();
  const decoded = Buffer.from(value, 'base64');
  if (decoded.length > max || decoded.toString('base64') !== value) invalidNfc();
  return decoded;
}
function sequence(node: Der | undefined, tag = 0x30): Der[] {
  if (!node || node.tag !== tag) invalidNfc();
  return derChildren(node);
}

function assertDocumentSigner(signed: Der[]) {
  const signer = sequence(sequence(signed.at(-1), 0x31)[0]);
  const sid = signer[1];
  if (!sid) invalidNfc('KYC_NFC_PA_FAILED');
  const certificates = sequence(signed.find(node => node.tag === 0xa0), 0xa0);
  const matching = certificates.filter(node => {
    const tbs = sequence(sequence(node)[0]);
    const first = tbs[0]?.tag === 0xa0 ? 1 : 0;
    if (tbs.length < first + 7) invalidNfc('KYC_NFC_PA_FAILED');
    if (sid.tag === 0x30) {
      const fields = sequence(sid);
      return fields.length === 2 && fields[0]!.encoded.equals(tbs[first + 2]!.encoded)
        && fields[1]!.encoded.equals(tbs[first]!.encoded);
    }
    if (sid.tag !== 0x80) invalidNfc('KYC_NFC_PA_FAILED');
    const ext = tbs.find(item => item.tag === 0xa3);
    if (!ext) return false;
    return sequence(sequence(ext, 0xa3)[0]).some(item => {
      const field = sequence(item), value = field.at(-1);
      return oidIs(field[0], '551d0e') && value?.tag === 4 && derOnly(value.value, 4).value.equals(sid.value);
    });
  });
  if (matching.length !== 1) invalidNfc('KYC_NFC_PA_FAILED');
  const certificate = matching[0]!;
  try {
    if (new X509Certificate(certificate.encoded).ca) invalidNfc('KYC_NFC_PA_FAILED');
    const extensions = sequence(sequence(sequence(certificate)[0]).find(node => node.tag === 0xa3), 0xa3);
    const keyUsage = sequence(extensions[0]).map(node => sequence(node)).find(fields => oidIs(fields[0], '551d0f'))?.at(-1);
    if (!keyUsage || keyUsage.tag !== 4) invalidNfc('KYC_NFC_PA_FAILED');
    const bits = derOnly(keyUsage.value, 3).value;
    if (bits.length < 2 || !(bits[1]! & 0x80)) invalidNfc('KYC_NFC_PA_FAILED');
  } catch { invalidNfc('KYC_NFC_PA_FAILED'); }
}

@Injectable()
export class NfcCryptoService {
  private inFlight = 0;
  constructor(private readonly config: ConfigService) {}

  private async verifySod(sod: Buffer): Promise<Buffer> {
    const root = derOnly(sod), cms = root.tag === 0x77 ? derOnly(root.value, 0x30) : root;
    const info = sequence(cms);
    if (info.length !== 2 || !oidIs(info[0], '2a864886f70d010702')) invalidNfc();
    const signed = sequence(sequence(info[1], 0xa0)[0]);
    const content = sequence(signed[2]);
    if (!oidIs(content[0], '678108010101') || signed.at(-1)?.tag !== 0x31
      || sequence(signed.at(-1), 0x31).length !== 1) invalidNfc();
    assertDocumentSigner(signed);
    const binary = this.config.get<string>('EKYC_OPENSSL_PATH');
    const anchors = this.config.get<string>('EKYC_NFC_CSCA_FILE');
    const noVerify = !anchors && ['development', 'staging'].includes(this.config.get<string>('NODE_ENV') ?? '')
      && this.config.get<string>('EKYC_STAGING_CMS_NO_VERIFY') === 'true';
    if (!binary || !isAbsolute(binary) || (!noVerify && (!anchors || !isAbsolute(anchors)))) unavailable('KYC_NFC_TRUST_NOT_CONFIGURED');
    // Only operator-provisioned Vietnamese CSCA anchors, never certificates supplied by the phone/system CA store.
    if (!noVerify) {
    let pem: string;
    try { pem = await readFile(anchors!, 'utf8'); } catch { return unavailable('KYC_NFC_TRUST_NOT_CONFIGURED'); }
    const roots = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) ?? [];
    if (!roots.length || pem.length > 2 * 1024 * 1024) unavailable('KYC_NFC_TRUST_NOT_CONFIGURED');
    try {
      for (const root of roots) {
        const cert = new X509Certificate(root);
        if (!cert.ca || !/(?:^|\n)C=VN(?:\n|$)/.test(cert.subject)) unavailable('KYC_NFC_TRUST_NOT_CONFIGURED');
      }
    } catch { return unavailable('KYC_NFC_TRUST_NOT_CONFIGURED'); }
    }
    if (this.inFlight >= 2) unavailable('KYC_NFC_VERIFIER_BUSY');
    this.inFlight++;
    try {
      return await new Promise<Buffer>((resolve, reject) => {
        const args = ['cms', '-verify', '-verify_retcode', '-binary', '-inform', 'DER',
          ...(noVerify ? ['-noverify'] : ['-purpose', 'any', '-CAfile', anchors!, '-no-CApath', '-no-CAstore'])];
        const child = spawn(binary, args,
        { windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'] });
        const chunks: Buffer[] = []; let size = 0, settled = false;
        const finish = (error?: Error, output?: Buffer) => {
          if (settled) return; settled = true; clearTimeout(timer);
          if (error) reject(error); else resolve(output!);
        };
        const timer = setTimeout(() => { child.kill(); finish(new ServiceUnavailableException({ code: 'KYC_NFC_VERIFIER_TIMEOUT', message: 'Chip verification timed out' })); }, 8000);
        child.stderr.resume(); // Never log OpenSSL stderr: it may include certificate/identity data.
        child.stdin.on('error', () => {});
        child.once('error', () => finish(new ServiceUnavailableException({ code: 'KYC_NFC_VERIFIER_UNAVAILABLE', message: 'Chip verifier is unavailable' })));
        child.stdout.on('data', (part: Buffer) => {
          size += part.length;
          if (size > 65536) { child.kill(); finish(new ServiceUnavailableException({ code: 'KYC_NFC_VERIFIER_INVALID_OUTPUT', message: 'Chip verifier output is invalid' })); }
          else chunks.push(part);
        });
        child.once('close', code => {
          if (code !== 0) {
            try { invalidNfc('KYC_NFC_PA_FAILED'); } catch (error) { finish(error instanceof Error ? error : new Error('Chip verification failed')); }
          } else finish(undefined, Buffer.concat(chunks));
        });
        child.stdin.end(cms.encoded);
      });
    } finally { this.inFlight--; }
  }

  async verify(input: CompleteNfcDto, expectedChallenge: string) {
    if (!/^[a-f0-9]{16}$/.test(expectedChallenge) || input.challenge !== expectedChallenge) invalidNfc('KYC_NFC_CHALLENGE_INVALID');
    const sod = bytes(input.sod, 512 * 1024);
    const lds = sequence(derOnly(await this.verifySod(sod), 0x30));
    if (![3, 4].includes(lds.length) || ![0, 1].includes(derInteger(lds[0]))) invalidNfc();
    const hashOid = sequence(lds[1])[0];
    const algorithm = hashOid?.tag === 6 ? hashes[hashOid.value.toString('hex')] : undefined;
    if (!algorithm) invalidNfc('KYC_NFC_HASH_UNSUPPORTED');
    const signedHashes = new Map<number, Buffer>();
    for (const pair of sequence(lds[2])) {
      const fields = sequence(pair), number = derInteger(fields[0]);
      if (fields.length !== 2 || number < 1 || number > 16 || fields[1]?.tag !== 4 || signedHashes.has(number)) invalidNfc();
      signedHashes.set(number, fields[1].value);
    }
    const groups = new Map<number, Buffer>(); let totalBytes = sod.length;
    if (!Array.isArray(input.dataGroups) || input.dataGroups.length < 2 || input.dataGroups.length > 4) invalidNfc();
    for (const group of input.dataGroups) {
      // No fingerprints/iris or unrelated restricted biometrics are accepted or retained.
      if (![1, 2, 14, 15].includes(group.number) || groups.has(group.number)) invalidNfc();
      const data = bytes(group.data, 4500000); totalBytes += data.length;
      if (totalBytes > 6500000) invalidNfc('KYC_NFC_EVIDENCE_TOO_LARGE');
      const actual = createHash(algorithm).update(data).digest(), expected = signedHashes.get(group.number);
      if (!expected || expected.length !== actual.length || !timingSafeEqual(actual, expected)) invalidNfc('KYC_NFC_DG_HASH_MISMATCH');
      groups.set(group.number, data);
    }
    const dg1 = groups.get(1), dg2 = groups.get(2);
    if (!dg1 || !dg2) invalidNfc('KYC_NFC_SIGNED_IDENTITY_REQUIRED');
    const identity = readSignedIdentity(dg1), portrait = readSignedPortrait(dg2);
    const checks: ChipChecks = { pa: 'passed', aa: signedHashes.has(15) ? 'unverified' : 'not_supported',
      ca: signedHashes.has(14) ? 'unverified' : 'not_supported' };
    if (input.activeAuthentication) {
      const dg14 = groups.get(14), dg15 = groups.get(15);
      if (!dg14 || !dg15) invalidNfc('KYC_NFC_AA_KEY_UNVERIFIED');
      const infos = sequence(derOnly(derOnly(dg14, 0x6e).value, 0x31), 0x31).map(node => sequence(node));
      const aa = infos.filter(fields => oidIs(fields[0], '678108010105'));
      if (aa.length !== 1 || derInteger(aa[0]![1]) !== 1 || aa[0]![2]?.tag !== 6) invalidNfc('KYC_NFC_AA_PROFILE_UNSUPPORTED');
      const hash = ecHashes[aa[0]![2]!.value.toString('hex')];
      if (!hash) invalidNfc('KYC_NFC_AA_PROFILE_UNSUPPORTED');
      try {
        const key = createPublicKey({ key: derOnly(dg15, 0x6f).value, format: 'der', type: 'spki' });
        if (key.asymmetricKeyType !== 'ec') invalidNfc('KYC_NFC_AA_PROFILE_UNSUPPORTED');
        if (!verify(hash, Buffer.from(expectedChallenge, 'hex'), key, bytes(input.activeAuthentication.signature, 2048))) invalidNfc('KYC_NFC_AA_FAILED');
        checks.aa = 'passed';
      } catch (error) {
        if (error instanceof Error && 'getStatus' in error) throw error;
        invalidNfc('KYC_NFC_AA_FAILED');
      }
    }
    // shortcut: the pinned RN binding cannot inject an AA challenge or prove a CA transcript; keep these unverified until a verified native capability exists.
    return { identity, portraitBase64: portrait.base64, checks,
      authenticated: checks.pa === 'passed' && (checks.aa === 'passed' || checks.ca === 'passed'),
      evidenceSha256: createHash('sha256').update(sod).update(Buffer.from(expectedChallenge, 'hex'))
        .update(Buffer.concat([...groups.values()])).update(input.activeAuthentication?.signature ?? '').digest('hex') };
  }
}
