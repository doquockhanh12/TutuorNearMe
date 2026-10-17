import { BadRequestException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AdminIdentityService } from './admin-identity.service.js';
import { AdminDataService } from '../admin-data.service.js';
import { AdminIdentityQueryDto } from '../admin-query.dto.js';
import type { AuthPrincipal } from '../../auth/supabase-auth.guard.js';

const actor: AuthPrincipal = {
  userId: '10000000-0000-4000-8000-000000000001',
  authUserId: '10000000-0000-4000-8000-000000000002',
  sessionId: '10000000-0000-4000-8000-000000000003',
  role: 'admin',
  expiresAt: 2000000000,
};

const metadata = {
  id: '10000000-0000-4000-8000-000000000004',
  user_id: '10000000-0000-4000-8000-000000000005',
  document_type: 'national_id',
  verification_status: 'pending',
  verification_method: null,
  uploaded_at: null,
  verified_at: null,
  rejection_reason: null,
  created_at: new Date('2026-10-17T08:00:00.000Z'),
};

function setup(rows: unknown[]) {
  // Deliberately no findMany/findFirst: Admin metadata must not depend on
  // direct column SELECT permissions of the shared backend DB role.
  const tx = { $queryRaw: vi.fn().mockResolvedValue(rows) };
  const run = vi.fn(async (_actor: AuthPrincipal, work: (client: typeof tx) => Promise<unknown>) => work(tx));
  const service = new AdminIdentityService({ run } as unknown as AdminDataService);
  return { service, tx, run };
}

describe('Admin Identity metadata isolation (unit; no database or provider)', () => {
  it('uses the actor-checked private function for a filtered, bounded page', async () => {
    const { service, tx, run } = setup([metadata, { ...metadata, id: actor.userId }, { ...metadata, id: actor.authUserId }]);
    const query = new AdminIdentityQueryDto();
    query.status = 'pending';
    query.order = 'asc';
    query.page = 2;
    query.limit = 2;
    query.from = '2026-10-01T00:00:00Z';
    query.to = '2026-10-18T00:00:00Z';
    const result = await service.list(actor, query);
    expect(run).toHaveBeenCalledWith(actor, expect.any(Function));
    expect(result.data).toHaveLength(2);
    expect(result.meta).toEqual({ page: 2, limit: 2, hasMore: true });
    const [segments, ...values] = tx.$queryRaw.mock.calls[0] as unknown as [TemplateStringsArray, ...unknown[]];
    expect(segments.join('?')).toContain('tnm_private.admin_identity_metadata');
    expect(values).toEqual([
      actor.userId, null, 'pending', new Date(query.from), new Date(query.to), 'asc', 3, 2,
    ]);
  });

  it('uses the same restricted function to read a detail and preserves 404', async () => {
    const found = setup([metadata]);
    await expect(found.service.detail(actor, metadata.id)).resolves.toEqual(metadata);
    const [segments, ...values] = found.tx.$queryRaw.mock.calls[0] as unknown as [TemplateStringsArray, ...unknown[]];
    expect(segments.join('?')).toContain('tnm_private.admin_identity_metadata');
    expect(values).toEqual([actor.userId, metadata.id, null, null, null, 'desc', 1, 0]);

    const missing = setup([]);
    await expect(missing.service.detail(actor, metadata.id)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('preserves date-range validation before requesting DB metadata', async () => {
    const { service, tx } = setup([]);
    const query = new AdminIdentityQueryDto();
    query.from = '2026-10-18T00:00:00Z';
    query.to = '2026-10-17T00:00:00Z';
    await expect(service.list(actor, query)).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });

  it('does not silently enable KYC approval without provider evidence', async () => {
    const { service } = setup([metadata]);
    await expect(service.approve(actor, metadata.id)).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
