import { Injectable, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export type EkycDecision = 'AUTO_APPROVED' | 'MANUAL_REVIEW_REQUIRED' | 'RETRY_REQUIRED';
export interface EkycPolicy { autoApproveThreshold: number; manualReviewThreshold: number; version: number }
export interface TrustedEkycChecks {
  documentAuthenticity: boolean; nfc: boolean; documentDataConsistency: boolean;
  liveness: boolean; binding: boolean; ownership: boolean; noReplay: boolean;
}

@Injectable()
export class EkycDecisionService {
  constructor(private readonly config: ConfigService) {}
  decide(similarityPercent: number, checks: TrustedEkycChecks, policy: EkycPolicy): EkycDecision {
    const auto = Number(this.config.get('EKYC_AUTO_APPROVE_THRESHOLD') ?? 90);
    const review = Number(this.config.get('EKYC_MANUAL_REVIEW_THRESHOLD') ?? 75);
    if (!policy || !Number.isFinite(auto) || !Number.isFinite(review) || review < 0 || auto > 100 || review >= auto
      || policy.autoApproveThreshold !== auto || policy.manualReviewThreshold !== review || !Number.isSafeInteger(policy.version) || policy.version < 1) {
      throw new ServiceUnavailableException({ code: 'KYC_POLICY_UNAVAILABLE', message: 'Verification policy is unavailable' });
    }
    if (!checks || typeof checks.nfc !== 'boolean' || ['documentAuthenticity','documentDataConsistency','liveness','binding','ownership','noReplay'].some(key => Reflect.get(checks, key) !== true)) {
      throw new UnprocessableEntityException({ code: 'KYC_EVIDENCE_CHECKS_INCOMPLETE', message: 'Required verification evidence is not valid' });
    }
    if (!Number.isFinite(similarityPercent) || similarityPercent < 0 || similarityPercent > 100) {
      throw new UnprocessableEntityException({ code: 'KYC_FACE_SCORE_INVALID', message: 'Face comparison result is invalid' });
    }
    if (!checks.nfc) return 'RETRY_REQUIRED';
    return similarityPercent >= auto ? 'AUTO_APPROVED' : similarityPercent >= review ? 'MANUAL_REVIEW_REQUIRED' : 'RETRY_REQUIRED';
  }
}
