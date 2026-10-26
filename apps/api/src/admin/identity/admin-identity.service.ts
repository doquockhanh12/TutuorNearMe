import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AdminDataService } from '../admin-data.service.js';
import type { AuthPrincipal } from '../../auth/supabase-auth.guard.js';
import { databaseErrorCode } from '../../common/database-error.js';
import { EkycEvidenceService } from '../../identity/ekyc-evidence.service.js';
import type { IdentityReviewClaimDto, IdentityReviewDecisionDto, IdentityEvidenceKind } from './admin-identity.dto.js';

@Injectable()
export class AdminIdentityService {
  constructor(private readonly data: AdminDataService, private readonly evidence: EkycEvidenceService) {}

  claimNext(actor: AuthPrincipal, input: IdentityReviewClaimDto, requestId: string) {
    return this.reviewOperation(() => this.data.run(actor, async tx => {
      const rows = await tx.$queryRaw<Array<{ review: unknown }>>`
        SELECT tnm_private.ekyc_review_claim(${actor.userId}::uuid, ${input.operationId}::uuid, ${requestId}::text) AS review`;
      return rows[0]?.review ?? null;
    }));
  }

  current(actor: AuthPrincipal) {
    return this.reviewOperation(() => this.data.run(actor, async tx => {
      const rows = await tx.$queryRaw<Array<{ review: unknown }>>`
        SELECT tnm_private.ekyc_review_current(${actor.userId}::uuid) AS review`;
      return rows[0]?.review ?? null;
    }));
  }

  readEvidence(actor: AuthPrincipal, kind: IdentityEvidenceKind, expectedAssignmentId: string) {
    if (actor.role !== 'admin') throw new ForbiddenException('Admin authorization required');
    return this.reviewOperation(() => this.evidence.readAssigned(actor.userId, kind, expectedAssignmentId));
  }

  decide(actor: AuthPrincipal, decision: 'approve' | 'reject', input: IdentityReviewDecisionDto, requestId: string) {
    return this.reviewOperation(() => this.data.run(actor, async tx => {
      const rows = await tx.$queryRaw<Array<{ review: unknown }>>`
        SELECT tnm_private.ekyc_review_decide(${actor.userId}::uuid, ${input.operationId}::uuid,
          ${decision}::text, ${input.reason.trim()}::text, ${input.evidenceReviewed}::boolean, ${requestId}::text,
          ${input.expectedAssignmentId}::uuid) AS review`;
      return rows[0]?.review ?? null;
    }));
  }

  private async reviewOperation<T>(work: () => Promise<T>): Promise<T> {
    try { return await work(); }
    catch (error) {
      const code = databaseErrorCode(error);
      if (code === 'TF002') throw new ForbiddenException('Review assignment or evidence access is not permitted');
      if (code === 'TF003') throw new NotFoundException('No assigned identity review');
      if (code === 'TF004') throw new ConflictException('Review is expired or no longer eligible');
      throw error;
    }
  }
}
