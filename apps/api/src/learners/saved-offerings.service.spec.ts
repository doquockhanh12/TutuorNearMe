import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { PrismaService } from '../prisma/prisma.service.js';
import { SavedOfferingsService } from './saved-offerings.service.js';
import { SavedOfferingsQueryDto } from './dto/saved-offerings-query.dto.js';

const actorId = '11111111-1111-4111-8111-111111111111';
const offeringId = '22222222-2222-4222-8222-222222222222';

function harness() {
  const actor = { role: 'learner', status: 'active' };
  const tx = {
    $queryRaw: vi.fn(async (sql: { text?: string; join?: (separator: string) => string }) => {
      if (sql.join?.('').includes('SELECT role, status')) return [actor];
      return [{ result: [{ offeringId, feePerSessionMinor: '9007199254740993' }, { offeringId: 'next' }] }];
    }),
    $executeRaw: vi.fn(async () => 1),
  };
  const prisma = { $transaction: vi.fn(async (work: (value: typeof tx) => Promise<unknown>) => work(tx)) };
  return { actor, tx, service: new SavedOfferingsService(prisma as unknown as PrismaService) };
}

describe('per-offering bookmarks', () => {
  it('binds own actor, filters and pagination in SQL and keeps bigint prices exact', async () => {
    const h = harness();
    const result = await h.service.list(actorId, Object.assign(new SavedOfferingsQueryDto(), {
      page: 3, limit: 1, offeringIds: [offeringId], order: 'asc', from: '2030-01-01T00:00:00Z',
    }));
    const call = h.tx.$queryRaw.mock.calls[1][0] as any;
    expect(call.text).toContain('tnm_private.offering_bookmarks(');
    expect(call.text).not.toContain(actorId); expect(call.text).not.toContain(offeringId);
    expect(call.values).toEqual([actorId, 'list', null, 2, 2, 'asc', new Date('2030-01-01'), null, offeringId]);
    expect(result).toEqual({ data: [{ offeringId, feePerSessionMinor: '9007199254740993' }], meta: { page: 3, limit: 1, hasMore: true } });
    expect(h.tx.$executeRaw).toHaveBeenCalled();
  });

  it('saves and removes an offering ID without querying legacy saved tutor rows', async () => {
    const h = harness();
    await h.service.save(actorId, offeringId); await h.service.remove(actorId, offeringId);
    const calls = h.tx.$queryRaw.mock.calls.filter(call => (call[0] as any).text);
    expect(calls.map(call => (call[0] as any).values.slice(0, 3))).toEqual([
      [actorId, 'save', offeringId], [actorId, 'remove', offeringId],
    ]);
  });

  it.each([{ role: 'tutor' }, { status: 'suspended' }])('rejects inactive or wrong-role actors before bookmark SQL: %j', async change => {
    const h = harness(); Object.assign(h.actor, change);
    await expect(h.service.save(actorId, offeringId)).rejects.toMatchObject({ status: 403 });
    expect(h.tx.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('maps DB authorization/not-found errors and redacts unexpected failures', async () => {
    for (const [code, status] of [['42501', 403], ['P0404', 404], ['22023', 400], ['XX000', 503]] as const) {
      const h = harness();
      h.tx.$queryRaw.mockResolvedValueOnce([h.actor] as never).mockRejectedValueOnce({ meta: { code }, message: 'private database text' });
      await expect(h.service.save(actorId, offeringId)).rejects.toMatchObject({ status });
      await expect(h.service.list(actorId, Object.assign(new SavedOfferingsQueryDto(), { from: '2030-02-01', to: '2030-01-01' })))
        .rejects.toMatchObject({ status: 400 });
    }
  });

  it('migration keeps owner binding, visibility before pagination, idempotency and backend-only function access', () => {
    const sql = readFileSync(new URL('../../../../supabase/migrations/20261020174744_saved_offerings_v3.sql', import.meta.url), 'utf8');
    expect(sql).toContain('PRIMARY KEY (user_id, offering_id)');
    expect(sql).toContain('ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain("current_setting('tnm.actor_user_id', true) IS DISTINCT FROM p_actor::text");
    expect(sql).toContain("role='learner' AND status='active' FOR UPDATE");
    expect(sql).toContain('ON CONFLICT(user_id,offering_id) DO NOTHING');
    expect(sql).toContain('WHERE user_id=p_actor AND offering_id=p_offering');
    expect(sql).toContain("b.user_id=p_actor AND o.status='active'");
    expect(sql).toContain("u.identity_verification_status='verified'");
    expect(sql).toContain('LIMIT p_limit OFFSET p_offset');
    expect(sql).toContain('FROM PUBLIC,anon,authenticated,service_role,tnm_backend');
    expect(sql).toContain('TO tnm_backend');
    expect(sql).not.toContain('saved_tutors');
    for (const privateField of ['legal_name', 'phone_e164', 'email', 'user_addresses', 'latitude', 'longitude', 'storage_key']) {
      expect(sql).not.toContain(privateField);
    }
  });
});
