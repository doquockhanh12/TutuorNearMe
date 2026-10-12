import { describe, expect, it } from 'vitest';
import type { AuthenticatedProviderEvidence, ProviderEvidenceBinding } from './provider-evidence.contract.js';
import { validateAuthenticatedProviderEvidence } from './provider-evidence.policy.js';

const now = new Date('2030-01-01T12:00:00Z');
const expected: ProviderEvidenceBinding = {
  ownerId: '11111111-1111-4111-8111-111111111111',
  verificationId: '22222222-2222-4222-8222-222222222222',
  challengeNonce: '33333333-3333-4333-8333-333333333333',
  expiresAt: new Date('2030-01-02T00:00:00Z'),
};
// Synthetic internal evidence tests policy only; it does not simulate provider authentication.
const evidence: AuthenticatedProviderEvidence = {
  ...expected, provider: 'regula', providerEventId: 'test-event', evidenceSha256: 'a'.repeat(64),
  issuedAt: new Date(now.getTime() - 1000),
  checks: { vietnameseCccd: 'passed', documentAuthenticity: 'passed', nfcSignatureAndTrustChain: 'passed',
    faceMatch: 'passed', liveness: 'passed' },
};
const policy = { maxAgeMs: 60_000 };
const validate = (candidate = evidence, binding = expected, timestamp = now, rules = policy) =>
  validateAuthenticatedProviderEvidence(candidate, binding, timestamp, rules);

describe('Authenticated provider evidence policy (no provider or database)', () => {
  it('returns no identity data or verified decision when the explicit policy passes', () => {
    expect(validate()).toBeUndefined();
    expect(validate({ ...evidence, issuedAt: new Date(now.getTime() - policy.maxAgeMs) })).toBeUndefined();
  });
  it.each(['ownerId', 'verificationId', 'challengeNonce'] as const)('rejects a changed %s', field => {
    expect(() => validate({ ...evidence, [field]: 'different' })).toThrow('KYC_EVIDENCE_BINDING_INVALID');
    expect(() => validate(evidence, { ...expected, [field]: '' })).toThrow('KYC_EVIDENCE_BINDING_INVALID');
  });
  it('rejects a changed, invalid or elapsed deadline, including its exact boundary', () => {
    expect(() => validate({ ...evidence, expiresAt: new Date(expected.expiresAt.getTime() + 1) })).toThrow('KYC_EVIDENCE_BINDING_INVALID');
    expect(() => validate({ ...evidence, expiresAt: new Date(NaN) })).toThrow('KYC_EVIDENCE_BINDING_INVALID');
    expect(() => validate(evidence, { ...expected, expiresAt: new Date(NaN) })).toThrow('KYC_EVIDENCE_BINDING_INVALID');
    expect(() => validate(evidence, expected, expected.expiresAt)).toThrow('KYC_EVIDENCE_EXPIRED');
    expect(() => validate(evidence, expected, new Date(expected.expiresAt.getTime() + 1))).toThrow('KYC_EVIDENCE_EXPIRED');
  });
  it.each([new Date(NaN), new Date(now.getTime() + 1), new Date(now.getTime() - policy.maxAgeMs - 1)])(
    'rejects invalid, future or stale issuedAt %s', issuedAt => {
      expect(() => validate({ ...evidence, issuedAt })).toThrow('KYC_EVIDENCE_FRESHNESS_INVALID');
    },
  );
  it.each([0, -1, NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1])('rejects maxAgeMs %s', maxAgeMs => {
    expect(() => validate(evidence, expected, now, { maxAgeMs })).toThrow('KYC_EVIDENCE_POLICY_INVALID');
  });
  it('rejects an invalid trusted clock', () => {
    expect(() => validate(evidence, expected, new Date(NaN))).toThrow('KYC_EVIDENCE_POLICY_INVALID');
  });
  it.each(['', ' ', 'x'.repeat(201)])('rejects invalid provider event ID', providerEventId => {
    expect(() => validate({ ...evidence, providerEventId })).toThrow('KYC_EVIDENCE_INVALID');
  });
  it.each(['', 'a'.repeat(63), 'a'.repeat(65), 'G'.repeat(64), 'A'.repeat(64)])('rejects invalid digest', evidenceSha256 => {
    expect(() => validate({ ...evidence, evidenceSha256 })).toThrow('KYC_EVIDENCE_INVALID');
  });
  it('rejects a different provider', () => {
    expect(() => validate({ ...evidence, provider: 'other' } as unknown as AuthenticatedProviderEvidence)).toThrow('KYC_EVIDENCE_INVALID');
  });
  it.each(Object.keys(evidence.checks) as (keyof typeof evidence.checks)[])('requires passed %s evidence', check => {
    for (const result of ['failed', 'unverified', 'unknown', undefined]) {
      const candidate = { ...evidence, checks: { ...evidence.checks, [check]: result } } as unknown as AuthenticatedProviderEvidence;
      expect(() => validate(candidate)).toThrow('KYC_EVIDENCE_CHECKS_INCOMPLETE');
    }
  });
  it('rejects absent checks', () => {
    expect(() => validate({ ...evidence, checks: undefined } as unknown as AuthenticatedProviderEvidence)).toThrow('KYC_EVIDENCE_CHECKS_INCOMPLETE');
  });
});
