import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { vi } from 'vitest';
import { EkycDbService } from '../src/identity/ekyc-db.service.js';
import { EkycDecisionService } from '../src/identity/ekyc-decision.service.js';
import { EkycEvidenceService } from '../src/identity/ekyc-evidence.service.js';
import { RegulaVerificationService } from '../src/identity/regula-verification.service.js';
import { RegulaDocumentService } from '../src/identity/regula-document.service.js';
import { RegulaFaceService } from '../src/identity/regula-face.service.js';
import { NfcVerificationService } from '../src/identity/nfc-verification.service.js';
export const owner = '11111111-1111-4111-8111-111111111111', verification = '22222222-2222-4222-8222-222222222222';
export const docId = '33333333-3333-4333-8333-333333333333', faceId = '44444444-4444-4444-8444-444444444444', nonce = '55555555-5555-4555-8555-555555555555';
export async function ekycFixture(enabled = true) {
  const state = { missing: false, failFinalize: false, failRelease: false, replay: false };
  const query = vi.fn(async (parts: TemplateStringsArray, ...values: unknown[]) => {
    const sql = parts.join('?');
    if (sql.includes('ekyc_submission_release')) { if (state.failRelease) throw new Error('release unavailable'); return []; }
    if (sql.includes('ekyc_finalize')) {
      if (state.failFinalize) throw new Error('database outcome unknown');
      const payload = JSON.parse(String(values[3]));
      return [{ data: { success: true, status: payload.decision === 'AUTO_APPROVED' ? 'verified' : payload.decision === 'MANUAL_REVIEW_REQUIRED' ? 'pending_review' : 'retry_required', decision: payload.decision } }];
    }
    if (state.missing) return [];
    return [{ data: state.replay ? { result: { status: 'verified', decision: 'AUTO_APPROVED' } } : { verificationId: verification, challengeNonce: nonce, docTransactionId: docId, leaseToken: verification,
      policy: { autoApproveThreshold: 90, manualReviewThreshold: 75, version: 1 } } }];
  });
  const execute = vi.fn(async (parts: TemplateStringsArray, ...values: unknown[]) => { await query(parts, ...values); return 1; });
  const run = vi.fn(async (_owner: string, work: (tx: { $queryRaw: typeof query; $executeRaw: typeof execute }) => Promise<unknown>) => work({ $queryRaw: query, $executeRaw: execute }));
  const document = { verify: vi.fn().mockResolvedValue({ documentChecksPassed: true, evidenceSha256: 'a'.repeat(64) }) };
  const nfc = { authenticatedDocument: vi.fn(async (_user: string, _verification: string, doc?: string) => {
    const optical = await document.verify(doc ?? docId, nonce);
    return { ...optical, portraitBase64: 'synthetic-fixture', nfcAuthenticated: true,
      documentDataConsistent: true, evidenceSha256: 'a'.repeat(64) };
  }) };
  const face = { verify: vi.fn().mockResolvedValue({ similarity: 94, livenessPassed: true, bindingPassed: true, chipPortraitBase64: 'synthetic-fixture', evidenceSha256: 'b'.repeat(64) }) };
  const evidence = { assertReady: vi.fn().mockResolvedValue(undefined), prepare: vi.fn().mockResolvedValue({ document: { numberHashHex: 'c'.repeat(64) }, evidence: [{ kind: 'document_front', sha256: 'd'.repeat(64) }] }) };
  const config = new ConfigService({ REGULA_EKYC_ENABLE_FINALIZATION: enabled ? 'true' : 'false', EKYC_PUBLIC_GATEWAY_URL: 'https://app.example.test' });
  const module = await Test.createTestingModule({ providers: [RegulaVerificationService, EkycDecisionService,
    { provide: EkycDbService, useValue: { run } }, { provide: ConfigService, useValue: config },
    { provide: RegulaDocumentService, useValue: document }, { provide: RegulaFaceService, useValue: face }, { provide: EkycEvidenceService, useValue: evidence },
    { provide: NfcVerificationService, useValue: nfc },
  ] }).compile();
  return { service: module.get(RegulaVerificationService), state, query, run, document, nfc, face, evidence };
}
