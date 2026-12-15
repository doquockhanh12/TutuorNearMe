import { scheduleBackgroundWorker } from '../prisma/background-worker.js';
import { Injectable, Logger, NotFoundException, ServiceUnavailableException, UnprocessableEntityException, type OnModuleInit, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { EkycDbService } from './ekyc-db.service.js';

export type EkycEvidenceKind = 'document_front' | 'document_back' | 'nfc_portrait' | 'liveness_selfie';
export interface StoredEkycEvidence {
  kind: EkycEvidenceKind; storageKey: string; sha256: string; mimeType: 'image/png' | 'image/jpeg';
  sizeBytes: number; keyVersion: number; retentionUntil: string;
}
type AssignedEvidence = StoredEkycEvidence & { ownerId: string; verificationId: string };
type PurgeEvidence = Pick<StoredEkycEvidence, 'kind' | 'storageKey' | 'sha256' | 'retentionUntil'> & { verificationId: string; orphan?: boolean };
const bucket = 'identity-evidence-private';
const maximumBytes = 8 * 1024 * 1024;
const kinds = ['document_front', 'document_back', 'nfc_portrait', 'liveness_selfie'];

export function ekycImage(base64: string, claimedMime?: string): { buffer: Buffer; mimeType: 'image/png' | 'image/jpeg'; sha256: string } {
  if (typeof base64 !== 'string' || base64.length > Math.ceil(maximumBytes / 3) * 4
    || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64)) {
    throw new UnprocessableEntityException({ code: 'KYC_IMAGE_INVALID', message: 'Verification image is invalid' });
  }
  const buffer = Buffer.from(base64, 'base64');
  const png = buffer.length >= 33 && buffer.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) && buffer.toString('ascii', 12, 16) === 'IHDR';
  const jpeg = buffer.length >= 20 && buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255 && buffer.subarray(-2).equals(Buffer.from([255,217]));
  const mimeType = png ? 'image/png' : jpeg ? 'image/jpeg' : null;
  if (!mimeType || buffer.length > maximumBytes || (claimedMime && claimedMime !== mimeType)) {
    throw new UnprocessableEntityException({ code: 'KYC_IMAGE_INVALID', message: 'Verification image is invalid' });
  }
  return { buffer, mimeType, sha256: createHash('sha256').update(buffer).digest('hex') };
}

@Injectable()
export class EkycEvidenceService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('EkycEvidence');
  private timer?: () => void;
  private purging = false;
  constructor(private readonly config: ConfigService, private readonly db: EkycDbService) {}

  onModuleInit() {
    if (this.config.get('EKYC_EVIDENCE_PURGE_ENABLED') !== 'true') return;
    this.timer = scheduleBackgroundWorker(() => { void this.purgeExpired().catch(() => {
      this.logger.error(JSON.stringify({ code: 'KYC_RETENTION_RETRY_REQUIRED' }));
    }); }, 60_000, 24_000);
  }
  onModuleDestroy() { this.timer?.(); }

  async purgeExpired() {
    if (this.config.get('EKYC_EVIDENCE_PURGE_ENABLED') !== 'true' || this.purging) return;
    this.purging = true;
    try {
      await this.db.run('', tx => tx.$queryRaw`SELECT tnm_private.ekyc_nfc_purge_expired()`);
      const records = await this.db.run('', async tx => {
        const [row] = await tx.$queryRaw<Array<{ data: PurgeEvidence[] }>>`SELECT tnm_private.ekyc_retention_due(20) AS data`;
        const committed = row?.data ?? [];
        if (!Array.isArray(committed) || committed.length > 20) throw new Error('Invalid retention batch');
        if (committed.length === 20) return committed;
        const [orphans] = await tx.$queryRaw<Array<{ data: PurgeEvidence[] }>>`SELECT tnm_private.ekyc_orphan_evidence_due(${20 - committed.length}::integer) AS data`;
        if (!Array.isArray(orphans?.data ?? [])) throw new Error('Invalid retention batch');
        return [...committed, ...(orphans?.data ?? []).map(record => ({ ...record, orphan: true }))];
      });
      if (!Array.isArray(records) || records.length > 20) throw new Error('Invalid retention batch');
      for (const record of records) {
        if (!kinds.includes(record.kind) || !/^[a-f0-9-]{36}$/.test(record.verificationId)
          || record.storageKey !== `${record.verificationId}/${record.kind}-${record.sha256}.bin`
          || !/^[a-f0-9]{64}$/.test(record.sha256) || !Number.isFinite(Date.parse(record.retentionUntil))
          || Date.parse(record.retentionUntil) > Date.now()) throw new Error('Invalid retention reference');
        const removed = await this.request(`/storage/v1/object/${bucket}`, { method: 'DELETE',
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: [record.storageKey] }) });
        await removed.body?.cancel();
        if (!removed.ok) throw new ServiceUnavailableException('Verification retention deletion is unconfirmed');
        // A successful delete is idempotent even if a prior worker removed the object.
        if (record.orphan) await this.db.run('', tx => tx.$queryRaw`SELECT tnm_private.ekyc_orphan_evidence_purged(${record.verificationId}::uuid,${record.kind}::text,${record.storageKey}::text)`);
        else await this.db.run('', tx => tx.$queryRaw`SELECT tnm_private.ekyc_retention_purged(${record.verificationId}::uuid,${record.kind}::text,${record.storageKey}::text,${null}::text)`);
      }
    } finally { this.purging = false; }
  }

  private key(version: number) {
    const raw = this.config.get<string>(`EKYC_EVIDENCE_KEY_V${version}`);
    const key = typeof raw === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(raw) ? Buffer.from(raw, 'base64') : null;
    if (!key || key.length !== 32) throw new ServiceUnavailableException({ code: 'KYC_ENCRYPTION_UNAVAILABLE', message: 'Secure verification storage is unavailable' });
    return key;
  }
  private version() {
    const version = Number(this.config.get('EKYC_EVIDENCE_KEY_VERSION') ?? 1);
    if (!Number.isSafeInteger(version) || version < 1 || version > 1000) throw new ServiceUnavailableException('Invalid verification key configuration');
    return version;
  }
  private aad(owner: string, verification: string, kind: string, hash: string) {
    return Buffer.from(JSON.stringify([owner, verification, kind, hash]));
  }
  private encrypt(clear: Buffer, aad: Buffer, version: number) {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', this.key(version), iv);
    cipher.setAAD(aad);
    const encrypted = Buffer.concat([cipher.update(clear), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
  }
  private decrypt(encrypted: Buffer, aad: Buffer, version: number) {
    if (encrypted.length < 29) throw new Error('Invalid sealed evidence');
    const decipher = createDecipheriv('aes-256-gcm', this.key(version), encrypted.subarray(0, 12));
    decipher.setAAD(aad); decipher.setAuthTag(encrypted.subarray(12, 28));
    return Buffer.concat([decipher.update(encrypted.subarray(28)), decipher.final()]);
  }

  sealNfc(owner: string, session: string, payload: unknown) {
    const clear = Buffer.from(JSON.stringify(payload));
    if (clear.length > 10 * 1024 * 1024) throw new UnprocessableEntityException({ code: 'KYC_NFC_EVIDENCE_TOO_LARGE', message: 'Chip evidence is too large' });
    const sha256 = createHash('sha256').update(clear).digest('hex'), keyVersion = this.version();
    return { sealed: this.encrypt(clear, this.aad(owner, session, 'nfc_bundle', sha256), keyVersion).toString('base64'), sha256, keyVersion };
  }

  openNfc(owner: string, session: string, record: { sealed: string; sha256: string; keyVersion: number }): unknown {
    try {
      if (!/^[a-f0-9]{64}$/.test(record.sha256) || record.sealed.length > 14 * 1024 * 1024) throw new Error('Invalid sealed bundle');
      const clear = this.decrypt(Buffer.from(record.sealed, 'base64'), this.aad(owner, session, 'nfc_bundle', record.sha256), record.keyVersion);
      if (createHash('sha256').update(clear).digest('hex') !== record.sha256) throw new Error('Invalid sealed bundle');
      return JSON.parse(clear.toString('utf8')) as unknown;
    } catch { throw new ServiceUnavailableException({ code: 'KYC_NFC_STORAGE_INTEGRITY', message: 'Chip evidence integrity could not be verified' }); }
  }
  private storage() {
    const raw = this.config.get<string>('SUPABASE_URL'), secret = this.config.get<string>('SUPABASE_SERVICE_ROLE_KEY');
    let url: URL;
    try { url = new URL(raw ?? ''); } catch { throw new ServiceUnavailableException('Secure verification storage is unavailable'); }
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash || !secret) {
      throw new ServiceUnavailableException({ code: 'KYC_STORAGE_UNAVAILABLE', message: 'Secure verification storage is unavailable' });
    }
    return { url, headers: { apikey: secret, Authorization: `Bearer ${secret}` } };
  }
  private async request(path: string, init: RequestInit = {}) {
    const storage = this.storage();
    const headers = new Headers(storage.headers);
    new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    try {
      return await fetch(new URL(path, storage.url), { ...init, headers, redirect: 'error', signal: AbortSignal.timeout(20000), cache: 'no-store' });
    } catch {
      throw new ServiceUnavailableException({ code: 'KYC_STORAGE_UNAVAILABLE', message: 'Secure verification storage is unavailable' });
    }
  }
  async assertReady() {
    const version = this.version(); const encryption = this.key(version);
    const hmac = this.config.get<string>('EKYC_DOCUMENT_HMAC_KEY');
    const hmacKey = typeof hmac === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(hmac) ? Buffer.from(hmac, 'base64') : null;
    if (!hmacKey || hmacKey.length !== 32 || timingSafeEqual(encryption, hmacKey)) throw new ServiceUnavailableException({ code: 'KYC_ENCRYPTION_UNAVAILABLE', message: 'Independent verification encryption and fingerprint keys are required' });
    const response = await this.request(`/storage/v1/bucket/${bucket}`);
    if (!response.ok) throw new ServiceUnavailableException({ code: 'KYC_STORAGE_UNAVAILABLE', message: 'Private verification storage is unavailable' });
    const info: unknown = await response.json();
    if (!info || typeof info !== 'object' || Reflect.get(info, 'public') !== false || Reflect.get(info, 'id') !== bucket) throw new ServiceUnavailableException('Verification evidence bucket must be private');
  }
  async prepare(ownerId: string, verificationId: string, document: {
    documentNumber: string; legalName: string; dateOfBirth: string; frontBase64: string; frontMimeType: string; backBase64: string; backMimeType: string; portraitBase64: string;
  }, face: { selfieBase64: string; selfieMimeType: string }) {
    await this.assertReady();
    if (!/^\d{12}$/.test(document.documentNumber) || !document.legalName.trim() || document.legalName.length > 180
      || !/^\d{4}-\d{2}-\d{2}$/.test(document.dateOfBirth)) throw new UnprocessableEntityException('Authenticated identity claims are incomplete');
    const version = this.version();
    const hash = createHmac('sha256', Buffer.from(this.config.getOrThrow<string>('EKYC_DOCUMENT_HMAC_KEY'), 'base64')).update(document.documentNumber).digest('hex');
    const number = this.encrypt(Buffer.from(document.documentNumber), this.aad(ownerId, verificationId, 'document_number', hash), version);
    const evidence: StoredEkycEvidence[] = [];
    const days = Number(this.config.get('EKYC_EVIDENCE_RETENTION_DAYS') ?? 30);
    if (!Number.isSafeInteger(days) || days < 1 || days > 365) throw new ServiceUnavailableException('Verification retention policy is invalid');
    for (const input of [
      { kind: 'document_front' as const, base64: document.frontBase64, mime: document.frontMimeType },
      { kind: 'document_back' as const, base64: document.backBase64, mime: document.backMimeType },
      { kind: 'nfc_portrait' as const, base64: document.portraitBase64 },
      { kind: 'liveness_selfie' as const, base64: face.selfieBase64, mime: face.selfieMimeType },
    ]) {
      const image = ekycImage(input.base64, input.mime);
      const storageKey = `${verificationId}/${input.kind}-${image.sha256}.bin`;
      const aad = this.aad(ownerId, verificationId, input.kind, image.sha256);
      const sealed = this.encrypt(image.buffer, aad, version);
      const path = `/storage/v1/object/${bucket}/${storageKey}`;
      const response = await this.request(path, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'x-upsert': 'false' }, body: new Uint8Array(sealed) });
      await response.body?.cancel();
      if (response.status === 409 || response.status === 400) {
        const existing = await this.request(path);
        if (!existing.ok) throw new ServiceUnavailableException('Verification evidence upload is not confirmed');
        const bytes = await this.bounded(existing);
        let clear: Buffer;
        try { clear = this.decrypt(bytes, aad, version); } catch { throw new ServiceUnavailableException('Verification evidence integrity could not be confirmed'); }
        if (!clear.equals(image.buffer)) throw new ServiceUnavailableException('Verification evidence upload conflict');
      } else if (!response.ok) throw new ServiceUnavailableException({ code: 'KYC_STORAGE_UNAVAILABLE', message: 'Verification evidence upload is not confirmed' });
      // Leave clock/network tolerance below the database's authoritative retention ceiling.
      evidence.push({ kind: input.kind, storageKey, sha256: image.sha256, mimeType: image.mimeType, sizeBytes: image.buffer.length, keyVersion: version, retentionUntil: new Date(Date.now() + days * 86400000 - 60000).toISOString() });
    }
    const front = evidence[0]!;
    return { document: { numberCiphertextHex: number.toString('hex'), numberHashHex: hash, numberLast4: document.documentNumber.slice(-4), keyVersion: version,
      legalName: document.legalName.trim(), dateOfBirth: document.dateOfBirth, storageKey: front.storageKey, mimeType: front.mimeType, sizeBytes: front.sizeBytes, sha256: front.sha256 }, evidence };
  }
  private async bounded(response: Response) {
    if (!response.body || Number(response.headers.get('content-length') ?? 0) > maximumBytes + 28) throw new ServiceUnavailableException('Verification image size is invalid');
    const reader = response.body.getReader(), chunks: Uint8Array[] = []; let size = 0;
    try {
      while (true) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > maximumBytes + 28) { await reader.cancel(); throw new Error('Too large'); } chunks.push(value); }
    } catch { throw new ServiceUnavailableException('Verification image could not be read'); }
    return Buffer.concat(chunks);
  }
  async readAssigned(actorId: string, kind: string, expectedAssignmentId: string) {
    if (!kinds.includes(kind)) throw new NotFoundException('Verification evidence not found');
    const record = await this.db.run(actorId, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: AssignedEvidence }>>`SELECT tnm_private.ekyc_review_evidence(${actorId}::uuid,${kind}::text,${expectedAssignmentId}::uuid) AS data`;
      if (!row?.data) throw new NotFoundException('Verification evidence not found');
      return row.data;
    });
    if (!new RegExp(`^${record.verificationId}/${kind}-[a-f0-9]{64}\\.bin$`).test(record.storageKey)) throw new ServiceUnavailableException('Verification evidence reference is invalid');
    const response = await this.request(`/storage/v1/object/${bucket}/${record.storageKey}`);
    if (!response.ok) throw new ServiceUnavailableException('Verification evidence is unavailable');
    let clear: Buffer;
    try { clear = this.decrypt(await this.bounded(response), this.aad(record.ownerId, record.verificationId, kind, record.sha256), record.keyVersion); }
    catch { throw new ServiceUnavailableException('Verification evidence integrity could not be confirmed'); }
    const image = ekycImage(clear.toString('base64'), record.mimeType);
    if (image.sha256 !== record.sha256 || image.buffer.length !== record.sizeBytes) throw new ServiceUnavailableException('Verification evidence integrity could not be confirmed');
    await this.db.run(actorId, tx => tx.$queryRaw`SELECT tnm_private.ekyc_review_seen(${actorId}::uuid,${kind}::text,${expectedAssignmentId}::uuid)`);
    return { buffer: clear, mimeType: image.mimeType };
  }
}
