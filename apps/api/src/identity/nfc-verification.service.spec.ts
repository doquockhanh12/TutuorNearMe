import { createHash } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { ForbiddenException, UnprocessableEntityException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { EkycDbService } from './ekyc-db.service.js';
import { EkycEvidenceService } from './ekyc-evidence.service.js';
import { NfcCryptoService } from './nfc-crypto.service.js';
import { NfcVerificationService } from './nfc-verification.service.js';
import { RegulaDocumentService } from './regula-document.service.js';
import { CompleteNfcDto } from './nfc-evidence.dto.js';

const owner = '11111111-1111-4111-8111-111111111111', verificationId = '22222222-2222-4222-8222-222222222222';
function input(): CompleteNfcDto {
  return { verificationId, operationId: '33333333-3333-4333-8333-333333333333', challenge: '1122334455667788',
    sod: 'b3BhcXVl', dataGroups: [{ number: 1, data: 'b3BhcXVl' }, { number: 2, data: 'b3BhcXVl' }] };
}
async function fixture() {
  const record: Record<string, unknown> = { challenge: input().challenge, challengeNonce: verificationId, docTransactionId: verificationId };
  const query = vi.fn(async (_parts: TemplateStringsArray, ..._values: unknown[]) => [{ data: record }]);
  const execute = vi.fn(async (_parts: TemplateStringsArray, ..._values: unknown[]) => 1);
  const run = vi.fn(async (_actor: string, work: (tx: { $queryRaw: typeof query; $executeRaw: typeof execute }) => Promise<unknown>) => work({ $queryRaw: query, $executeRaw: execute }));
  // Unit doubles represent a trusted verifier boundary, never live cryptographic evidence.
  const crypto = { verify: vi.fn().mockResolvedValue({ identity: { documentNumber: '000000000001', name: 'SYNTHETIC HOLDER', birthDateYYMMDD: '000101' },
    portraitBase64: 'synthetic', checks: { pa: 'passed', aa: 'unverified', ca: 'unverified' }, authenticated: false, evidenceSha256: 'a'.repeat(64) }) };
  const evidence = { sealNfc: vi.fn().mockReturnValue({ sealed: 'sealed-unit-bundle', sha256: 'b'.repeat(64), keyVersion: 1 }), openNfc: vi.fn().mockReturnValue(input()) };
  const document = { verify: vi.fn().mockResolvedValue({ documentNumber: '000000000001', legalName: 'SYNTHETIC HOLDER', dateOfBirth: '2000-01-01' }) };
  const module = await Test.createTestingModule({ providers: [NfcVerificationService,
    { provide: EkycDbService, useValue: { run } }, { provide: NfcCryptoService, useValue: crypto },
    { provide: EkycEvidenceService, useValue: evidence }, { provide: RegulaDocumentService, useValue: document },
  ] }).compile();
  return { service: module.get(NfcVerificationService), record, query, execute, run, crypto, evidence, document };
}
describe('NFC orchestration, offline unit doubles only', () => {
  it('persists only backend checks and never claims identity verification for a PA-only capture', async () => {
    const f = await fixture();
    expect(await f.service.complete(owner, input())).toMatchObject({ captured: true, verified: false, antiCloningVerified: false });
    expect(f.crypto.verify).toHaveBeenCalledWith(input(), input().challenge);
    const commit = f.execute.mock.calls.find(call => call[0].join('').includes('ekyc_nfc_complete'))!;
    expect(JSON.parse(String(commit.at(-1)))).toEqual({ pa: 'passed', aa: 'unverified', ca: 'unverified' });
  });
  it('replays the exact operation without reprocessing or saving a second bundle', async () => {
    const f = await fixture(); Object.assign(f.record, { operationId: input().operationId,
      inputDigest: createHash('sha256').update(JSON.stringify(input())).digest('hex'), checks: { pa: 'passed', aa: 'unverified', ca: 'unverified' } });
    await f.service.complete(owner, input());
    expect(f.crypto.verify).not.toHaveBeenCalled(); expect(f.evidence.sealNfc).not.toHaveBeenCalled();
    await expect(f.service.complete(owner, { ...input(), sod: 'ZGlmZmVyZW50' })).rejects.toMatchObject({ status: 409 });
  });
  it('preserves ownership rejection before reading biometric evidence', async () => {
    const f = await fixture(); f.run.mockRejectedValueOnce(new ForbiddenException());
    await expect(f.service.complete(owner, input())).rejects.toMatchObject({ status: 403 });
    expect(f.crypto.verify).not.toHaveBeenCalled(); expect(f.evidence.openNfc).not.toHaveBeenCalled();
  });
  it('rejects OCR/NFC disagreement before the immutable capture commit', async () => {
    const f = await fixture(); f.document.verify.mockResolvedValueOnce({ documentNumber: '000000000002', legalName: 'SYNTHETIC HOLDER', dateOfBirth: '2000-01-01' });
    await expect(f.service.complete(owner, input())).rejects.toMatchObject({ status: 422 });
    expect(f.evidence.sealNfc).not.toHaveBeenCalled();
    expect(f.execute.mock.calls.some(call => call[0].join('').includes('ekyc_nfc_rejected'))).toBe(true);
  });
  it('keeps the original proof failure when rejection auditing is unavailable', async () => {
    const f = await fixture(), original = new UnprocessableEntityException({ code: 'KYC_NFC_PA_FAILED' });
    f.crypto.verify.mockRejectedValueOnce(original);
    f.execute.mockRejectedValueOnce(new Error('audit unavailable'));
    await expect(f.service.complete(owner, input())).rejects.toBe(original);
  });
});
