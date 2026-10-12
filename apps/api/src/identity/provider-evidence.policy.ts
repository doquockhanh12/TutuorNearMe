import type { AuthenticatedProviderEvidence, ProviderEvidenceBinding } from './provider-evidence.contract.js';

export interface ProviderEvidencePolicy {
  maxAgeMs: number;
}

const requiredChecks = ['vietnameseCccd', 'documentAuthenticity', 'nfcSignatureAndTrustChain', 'faceMatch', 'liveness'] as const;
const validDate = (value: unknown): value is Date => value instanceof Date && Number.isFinite(value.getTime());

/** Internal only: call after provider authentication. No verification decision or replay protection. */
export function validateAuthenticatedProviderEvidence(
  evidence: AuthenticatedProviderEvidence,
  expected: ProviderEvidenceBinding,
  now: Date,
  policy: ProviderEvidencePolicy,
): void {
  if (!policy || !Number.isSafeInteger(policy.maxAgeMs) || policy.maxAgeMs <= 0 || !validDate(now)) {
    throw new Error('KYC_EVIDENCE_POLICY_INVALID');
  }
  if (!expected || !evidence || !expected.ownerId || !expected.verificationId || !expected.challengeNonce
    || evidence.ownerId !== expected.ownerId || evidence.verificationId !== expected.verificationId
    || evidence.challengeNonce !== expected.challengeNonce || !validDate(expected.expiresAt)
    || !validDate(evidence.expiresAt) || evidence.expiresAt.getTime() !== expected.expiresAt.getTime()) {
    throw new Error('KYC_EVIDENCE_BINDING_INVALID');
  }
  if (expected.expiresAt.getTime() <= now.getTime()) throw new Error('KYC_EVIDENCE_EXPIRED');
  if (evidence.provider !== 'regula' || typeof evidence.providerEventId !== 'string'
    || !evidence.providerEventId.trim() || evidence.providerEventId.length > 200
    || typeof evidence.evidenceSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(evidence.evidenceSha256)) {
    throw new Error('KYC_EVIDENCE_INVALID');
  }
  if (!validDate(evidence.issuedAt) || evidence.issuedAt.getTime() > now.getTime()
    || now.getTime() - evidence.issuedAt.getTime() > policy.maxAgeMs) {
    throw new Error('KYC_EVIDENCE_FRESHNESS_INVALID');
  }
  if (!evidence.checks || requiredChecks.some(check => evidence.checks[check] !== 'passed')) {
    throw new Error('KYC_EVIDENCE_CHECKS_INCOMPLETE');
  }
}
