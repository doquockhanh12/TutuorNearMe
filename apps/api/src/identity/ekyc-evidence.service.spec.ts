import { ConfigService } from '@nestjs/config';
import { createDecipheriv, createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { EkycEvidenceService, ekycImage } from './ekyc-evidence.service.js';
import { EkycDbService } from './ekyc-db.service.js';

const owner = '11111111-1111-4111-8111-111111111111';
const session = '22222222-2222-4222-8222-222222222222';
const assignment = '33333333-3333-4333-8333-333333333333';
const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aGmgAAAAASUVORK5CYII=', 'base64');
const key = Buffer.alloc(32, 17);
const doc = { documentNumber: '000000000001', legalName: 'Synthetic Test', dateOfBirth: '1990-01-01',
  frontBase64: image.toString('base64'), frontMimeType: 'image/png', backBase64: image.toString('base64'), backMimeType: 'image/png', portraitBase64: image.toString('base64') };
const face = { selfieBase64: image.toString('base64'), selfieMimeType: 'image/png' };
async function harness(extra = {}) {
  const objects = new Map<string, Buffer>();
  const query = vi.fn().mockResolvedValue([]);
  const db = { run: vi.fn(async (_actor, work) => work({ $queryRaw: query })) };
  const fetch = vi.fn(async (url, options = {}) => {
    const path = new URL(url).pathname;
    if (path.includes('/bucket/')) return Response.json({ id: 'identity-evidence-private', public: false });
    if (options.method === 'POST') {
      if (objects.has(path)) return new Response('', { status: 409 });
      objects.set(path, Buffer.from(options.body)); return new Response('', { status: 200 });
    }
    if (options.method === 'DELETE') return Response.json([]);
    const bytes = objects.get(path); return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
  });
  vi.stubGlobal('fetch', fetch);
  const module = await Test.createTestingModule({ providers: [EkycEvidenceService,
    { provide: EkycDbService, useValue: db }, { provide: ConfigService, useValue: new ConfigService({
      SUPABASE_URL: 'https://storage.example.test', SUPABASE_SERVICE_ROLE_KEY: 'synthetic-server-key',
      EKYC_EVIDENCE_KEY_V1: key.toString('base64'), EKYC_DOCUMENT_HMAC_KEY: Buffer.alloc(32, 18).toString('base64'), ...extra,
    }) }] }).compile();
  return { service: module.get(EkycEvidenceService), objects, query, db, fetch };
}
afterEach(() => vi.unstubAllGlobals());
describe('Private encrypted eKYC evidence (offline Storage double, real AES-GCM)', () => {
  it('rejects non-image bytes and mismatched content type', () => {
    expect(() => ekycImage(Buffer.from('not an image').toString('base64'))).toThrow();
    expect(() => ekycImage(image.toString('base64'), 'image/jpeg')).toThrow();
  });
  it('requires independent strong keys and a private bucket', async () => {
    const h = await harness({ EKYC_DOCUMENT_HMAC_KEY: key.toString('base64') });
    await expect(h.service.assertReady()).rejects.toMatchObject({ response: { code: 'KYC_ENCRYPTION_UNAVAILABLE' } });
    expect(h.fetch).not.toHaveBeenCalled();
    const valid = await harness(); valid.fetch.mockResolvedValueOnce(Response.json({ id: 'identity-evidence-private', public: true }));
    await expect(valid.service.assertReady()).rejects.toThrow();
  });
  it('encrypts all images and document number, binds AAD, fingerprints and recovers immutable upload retries', async () => {
    const h = await harness(); const result = await h.service.prepare(owner, session, doc, face);
    expect(result.evidence).toHaveLength(4); expect(h.objects.size).toBe(4);
    expect(result.document.numberHashHex).not.toBe(createHash('sha256').update(doc.documentNumber).digest('hex'));
    for (const evidence of result.evidence) {
      const bytes = h.objects.get('/storage/v1/object/identity-evidence-private/' + evidence.storageKey)!;
      expect(bytes.includes(image)).toBe(false);
      const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
      decipher.setAAD(Buffer.from(JSON.stringify([owner, session, evidence.kind, evidence.sha256])));
      decipher.setAuthTag(bytes.subarray(12, 28));
      expect(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()])).toEqual(image);
      expect(Date.parse(evidence.retentionUntil)).toBeLessThan(Date.now() + 30 * 86400000);
    }
    await h.service.prepare(owner, session, doc, face); expect(h.objects.size).toBe(4);
    await expect(h.service.prepare(assignment, session, doc, face)).rejects.toThrow();
  });
  it('checks assignment before Storage and revalidates lease before returning decrypted bytes', async () => {
    const h = await harness(); const { evidence } = await h.service.prepare(owner, session, doc, face);
    h.fetch.mockClear(); h.query.mockRejectedValueOnce(new Error('assignment denied'));
    await expect(h.service.readAssigned(owner, 'document_front', assignment)).rejects.toThrow('assignment denied');
    expect(h.fetch).not.toHaveBeenCalled();
    h.query.mockResolvedValueOnce([{ data: { ...evidence[0], ownerId: owner, verificationId: session } }])
      .mockRejectedValueOnce(new Error('lease expired'));
    await expect(h.service.readAssigned(owner, 'document_front', assignment)).rejects.toThrow('lease expired');
  });
  it('does not return corrupted ciphertext', async () => {
    const h = await harness(); const { evidence } = await h.service.prepare(owner, session, doc, face);
    const bytes = h.objects.get('/storage/v1/object/identity-evidence-private/' + evidence[0].storageKey)!; bytes[bytes.length - 1] ^= 1;
    h.query.mockResolvedValueOnce([{ data: { ...evidence[0], ownerId: owner, verificationId: session } }]);
    await expect(h.service.readAssigned(owner, 'document_front', assignment)).rejects.toThrow();
    expect(h.query).toHaveBeenCalledTimes(1);
  });
  it('purges only database-selected expired objects and writes receipt only after successful deletion', async () => {
    const disabled = await harness(); await disabled.service.purgeExpired(); expect(disabled.db.run).not.toHaveBeenCalled();
    const h = await harness({ EKYC_EVIDENCE_PURGE_ENABLED: 'true' });
    const hash = createHash('sha256').update(image).digest('hex');
    const record = { verificationId: session, kind: 'document_front', sha256: hash,
      storageKey: `${session}/document_front-${hash}.bin`, retentionUntil: new Date(Date.now() - 1000).toISOString() };
    h.query.mockResolvedValueOnce([]).mockResolvedValueOnce([{ data: [record] }]).mockResolvedValueOnce([{ data: [] }]); h.fetch.mockResolvedValueOnce(new Response('', { status: 503 }));
    await expect(h.service.purgeExpired()).rejects.toThrow(); expect(h.query).toHaveBeenCalledTimes(3);
    h.query.mockResolvedValueOnce([]).mockResolvedValueOnce([{ data: [record] }]).mockResolvedValueOnce([{ data: [] }]); await h.service.purgeExpired();
    expect(h.fetch.mock.calls[1][1]).toMatchObject({ method: 'DELETE', body: JSON.stringify({ prefixes: [record.storageKey] }) });
    expect(h.query.mock.calls.at(-1)![0].join('')).toContain('ekyc_retention_purged');
  });
  it('reconciles aged unreferenced uploads selected by SQL without deleting arbitrary prefixes', async () => {
    const h = await harness({ EKYC_EVIDENCE_PURGE_ENABLED: 'true' });
    const hash = 'a'.repeat(64); const record = { verificationId: session, kind: 'nfc_portrait', sha256: hash,
      storageKey: `${session}/nfc_portrait-${hash}.bin`, retentionUntil: new Date(Date.now() - 1000).toISOString() };
    h.query.mockResolvedValueOnce([]).mockResolvedValueOnce([{ data: [] }]).mockResolvedValueOnce([{ data: [record] }]);
    await h.service.purgeExpired();
    expect(h.fetch.mock.calls[0][1]).toMatchObject({ method: 'DELETE', body: JSON.stringify({ prefixes: [record.storageKey] }) });
    expect(h.query.mock.calls.at(-1)![0].join('')).toContain('ekyc_orphan_evidence_purged');
    h.fetch.mockClear(); h.query.mockResolvedValueOnce([]).mockResolvedValueOnce([{ data: [] }])
      .mockResolvedValueOnce([{ data: [{ ...record, storageKey: '../anything' }] }]);
    await expect(h.service.purgeExpired()).rejects.toThrow(); expect(h.fetch).not.toHaveBeenCalled();
  });
  it('seals NFC data with owner/session AAD and rejects ciphertext reuse by another account', async () => {
    const h = await harness(), payload = { sod: 'synthetic-not-real-evidence', challenge: '1122334455667788' };
    const sealed = h.service.sealNfc(owner, session, payload);
    expect(sealed.sealed).not.toContain(payload.sod);
    expect(h.service.openNfc(owner, session, sealed)).toEqual(payload);
    expect(() => h.service.openNfc(assignment, session, sealed)).toThrow();
    expect(() => h.service.openNfc(owner, assignment, sealed)).toThrow();
  });
});
