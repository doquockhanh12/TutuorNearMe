import { BadRequestException, ConflictException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { EkycDbService } from './ekyc-db.service.js';

export interface IdentitySession {
  verificationId: string; provider: string; status: string; currentStep: string; expiresAt: string;
  resumed: boolean; documentCompleted: boolean; faceCompleted: boolean;
  nfcCompleted: boolean; chipChecks: { pa: string; aa: string; ca: string } | null;
  docTransactionId: string | null; faceTransactionId: string | null;
}
export interface IdentityStatus { status: string; verifiedAt: string | null; verificationStatus: string; session: IdentitySession | null }

@Injectable()
export class IdentityService {
  constructor(private readonly db: EkycDbService) {}
  async startVerification(userId: string, operationId: string, restart = false, requestId?: string) {
    if (!isUUID(operationId, '4')) throw new BadRequestException('operationId must be a UUID v4');
    return this.db.run(userId, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: IdentitySession }>>`SELECT tnm_private.ekyc_start(${userId}::uuid,${operationId}::uuid,${restart}::boolean,${requestId ?? null}::text) AS data`;
      if (!row?.data) throw new ServiceUnavailableException('Verification session is unavailable');
      return row.data;
    });
  }
  async getVerificationStatus(userId: string) {
    return this.db.run(userId, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: IdentityStatus }>>`SELECT tnm_private.ekyc_status(${userId}::uuid) AS data`;
      if (!row?.data) throw new ServiceUnavailableException('Verification status is unavailable');
      return row.data;
    });
  }
  async getVerificationChallenge(userId: string) {
    return this.db.run(userId, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: Record<string, unknown> }>>`SELECT tnm_private.ekyc_challenge(${userId}::uuid) AS data`;
      if (!row?.data) throw new ServiceUnavailableException('Verification challenge is unavailable');
      return row.data;
    });
  }
  async submitVerification(userId: string, verificationId: string) {
    const challenge = await this.getVerificationChallenge(userId);
    if (challenge.verificationId !== verificationId) throw new ConflictException({ code: 'KYC_STATE_CONFLICT', message: 'Verification session changed' });
    throw new ConflictException({ code: 'KYC_PROVIDER_EVIDENCE_REQUIRED', message: 'Server-verified provider evidence is required' });
  }
}
