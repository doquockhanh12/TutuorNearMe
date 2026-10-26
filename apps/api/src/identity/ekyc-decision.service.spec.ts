import { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import { EkycDecisionService, type TrustedEkycChecks } from './ekyc-decision.service.js';
const checks: TrustedEkycChecks = { documentAuthenticity: true, nfc: true, documentDataConsistency: true, liveness: true, binding: true, ownership: true, noReplay: true };
const policy = { autoApproveThreshold: 90, manualReviewThreshold: 75, version: 1 };
const service = new EkycDecisionService(new ConfigService());
describe('Server-only eKYC decision thresholds; not biometric calibration', () => {
  it.each([[74.99,'RETRY_REQUIRED'],[75,'MANUAL_REVIEW_REQUIRED'],[89.99,'MANUAL_REVIEW_REQUIRED'],[90,'AUTO_APPROVED']] as const)('classifies %s as %s', (score, decision) => {
    expect(service.decide(score, checks, policy)).toBe(decision);
  });
  for (const key of Object.keys(checks).filter(key => key !== 'nfc')) it('cannot override failed ' + key + ' with a high face score', () => {
    expect(() => service.decide(100, { ...checks, [key]: false }, policy)).toThrow();
  });
  it('keeps incomplete independent chip proof on retry even for a perfect face match', () => {
    expect(service.decide(100, { ...checks, nfc: false }, policy)).toBe('RETRY_REQUIRED');
  });
  it.each([NaN, Infinity, -1, 100.01])('rejects an invalid score %s without treating it as mismatch', score => {
    expect(() => service.decide(score, checks, policy)).toThrow();
  });
  it('fails closed when runtime configuration and database policy differ', () => {
    const configured = new EkycDecisionService(new ConfigService({ EKYC_AUTO_APPROVE_THRESHOLD: '95' }));
    expect(() => configured.decide(99, checks, policy)).toThrow();
  });
});
