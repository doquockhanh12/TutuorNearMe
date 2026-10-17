import { ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { AdminDataService } from '../admin-data.service.js';
import { AdminDecisionDto, AdminIdentityQueryDto } from '../admin-query.dto.js';
import { dateRange, pageResult, pagination } from '../../common/read-api.js';
import type { AuthPrincipal } from '../../auth/supabase-auth.guard.js';

// The private SQL function returns only operational metadata. It never returns
// document storage keys, document numbers, extracted legal identity or biometrics.
type AdminIdentityMetadata = {
  id: string;
  user_id: string;
  document_type: string;
  verification_status: string;
  verification_method: string | null;
  uploaded_at: Date | null;
  verified_at: Date | null;
  rejection_reason: string | null;
  created_at: Date;
};

const managedUsers = { users_user_identity_documents_user_idTousers: { is: { role: { in: ['learner', 'tutor'] } } } };

@Injectable()
export class AdminIdentityService {
  constructor(private readonly data: AdminDataService) {}

  list(actor: AuthPrincipal, query: AdminIdentityQueryDto) {
    return this.data.run(actor, async tx => {
      const range = dateRange(query);
      const { skip, take } = pagination(query);
      // A direct Prisma SELECT would require granting metadata columns to the
      // shared tnm_backend role, whose existing KYC SELECT policy is USING(true).
      const rows = await tx.$queryRaw<AdminIdentityMetadata[]>`
        SELECT * FROM tnm_private.admin_identity_metadata(
          ${actor.userId}::uuid, ${null}::uuid, ${query.status ?? null}::text,
          ${range?.gte ?? null}::timestamptz, ${range?.lte ?? null}::timestamptz,
          ${query.order}::text, ${take}::integer, ${skip}::integer
        )`;
      return pageResult(rows, query);
    });
  }

  detail(actor: AuthPrincipal, id: string) {
    return this.data.run(actor, async tx => {
      const rows = await tx.$queryRaw<AdminIdentityMetadata[]>`
        SELECT * FROM tnm_private.admin_identity_metadata(
          ${actor.userId}::uuid, ${id}::uuid, ${null}::text,
          ${null}::timestamptz, ${null}::timestamptz,
          ${'desc'}::text, ${1}::integer, ${0}::integer
        )`;
      if (!rows[0]) throw new NotFoundException('Identity request not found');
      return rows[0];
    });
  }

  async approve(actor: AuthPrincipal, id: string) {
    await this.detail(actor, id);
    throw new ServiceUnavailableException({
      code: 'KYC_PROVIDER_EVIDENCE_REQUIRED',
      message: 'Trusted provider/reviewer verification contract is not available',
    });
  }

  reject(actor: AuthPrincipal, id: string, input: AdminDecisionDto) {
    return this.data.mutate(actor, 'admin.identity.reject', id, input, async tx => {
      // Only pre-check id/ownership here; both columns are already available to
      // backend KYC. The privileged mutation rechecks the state under locks.
      if (!await tx.user_identity_documents.findFirst({
        where: { id, ...managedUsers }, select: { id: true },
      })) throw new NotFoundException('Identity request not found');
      const rows = await tx.$queryRaw<Array<{ id: string; verification_status: string }>>`
        SELECT * FROM tnm_private.admin_reject_identity(
          ${actor.userId}::uuid, ${id}::uuid, ${input.reason.trim()}::text
        )`;
      if (!rows[0]) throw new ConflictException('Identity request is no longer pending');
      return rows[0];
    });
  }
}
