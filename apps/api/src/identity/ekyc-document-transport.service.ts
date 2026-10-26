import { Injectable } from '@nestjs/common';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { RegulaVerificationService } from './regula-verification.service.js';
import { EkycUploadGrantService } from './ekyc-upload-grant.service.js';

@Injectable()
export class EkycDocumentTransportService {
  constructor(private readonly verification: RegulaVerificationService,
    private readonly grant: EkycUploadGrantService) {}

  async start(principal: AuthPrincipal, verificationId: string) {
    // Idempotently records document capture intent; does not create a new eKYC case.
    const capture = await this.verification.captureIntent(principal.userId, verificationId.toLowerCase(), 'document');
    return { ...capture, ...await this.grant.issue(principal, verificationId, capture.challengeNonce, capture.expiresAt) };
  }

  async renew(principal: AuthPrincipal, verificationId: string) {
    return this.start(principal, verificationId);
  }
}
