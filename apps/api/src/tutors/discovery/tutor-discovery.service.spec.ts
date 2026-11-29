import { offlineDistances } from '../../../test/location-fixture.js';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { TutorDiscoveryQueryDto } from './tutor-discovery-query.dto.js';
import { TutorDiscoveryService } from './tutor-discovery.service.js';

const offering = (id = 'math', amount = 150000n) => ({
  id, title: id, description: null, discipline_id: 'discipline', session_minutes: 60,
  disciplines: { name: 'Toán' }, tutor_offering_formats: [{ format: 'online' }],
  tutor_offering_education_levels: [], class_listing_prices: { fee_per_session_minor: amount, currency: 'VND' },
  tutor_profiles: { id: 'tutor', public_slug: 'tutor', experience_months: 12,
    users_tutor_profiles_user_idTousers: { display_name: 'Gia sư' }, tutor_subjects: [], tutor_formats: [], tutor_levels: [] },
});
function harness() {
  const tx = {
    tutor_offerings: { findMany: vi.fn(async (_query: Prisma.tutor_offeringsFindManyArgs) => [offering()]),
      findFirst: vi.fn().mockResolvedValue({ ...offering(), tutor_offering_topics: [], tutor_offering_skill_levels: [] }) },
    tutor_profiles: { findFirst: vi.fn(async (_query: unknown): Promise<{ id: string; tutor_offerings: [] } | null> => ({ id: 'tutor', tutor_offerings: [] })) },
    lesson_reviews: { aggregate: vi.fn().mockResolvedValue({ _avg: { rating: null }, _count: { rating: 0 } }) },
    $queryRaw: vi.fn(),
  };
  const prisma = { ...tx, $transaction: vi.fn(async (read: (client: typeof tx) => Promise<unknown>) => read(tx)) };
  return { prisma, service: new TutorDiscoveryService(prisma as unknown as PrismaService, offlineDistances()) };
}

describe('offering discovery contract', () => {
  it('pages published priced offerings and preserves the public response shape', async () => {
    const h = harness(); const result = await h.service.list(new TutorDiscoveryQueryDto());
    const query = h.prisma.tutor_offerings.findMany.mock.calls[0][0];
    expect(query.where).toMatchObject({ status: 'active', disciplines: { is_active: true },
      class_listing_prices: { isNot: null }, tutor_profiles: { is: { moderation_status: 'approved',
        users_tutor_profiles_user_idTousers: { role: 'tutor', status: 'active', identity_verification_status: 'verified' } } } });
    expect(query.take).toBe(21);
    expect(result.data[0]).toMatchObject({ id: 'tutor', offeringId: 'math', tutor_offerings: [{ id: 'math',
      class_listing_prices: { fee_per_session_minor: '150000', currency: 'VND' } }] });
    expect(h.prisma.$queryRaw).not.toHaveBeenCalled();
  });
  it('matches subject, level, format, text and exact money on the same offering before pagination', async () => {
    const h = harness();
    const result = await h.service.list(Object.assign(new TutorDiscoveryQueryDto(), { q: 'Tutor', subjectId: 'subject',
      disciplineId: 'discipline', educationLevelId: 'level', format: 'online', page: 2, limit: 1, minFee: '9007199254740993' }));
    const query = h.prisma.tutor_offerings.findMany.mock.calls[0][0];
    expect(query.where).toMatchObject({ discipline_id: 'discipline', disciplines: { subjects: { some: { id: 'subject', is_active: true } } },
      tutor_offering_formats: { some: { format: 'online' } },
      tutor_offering_education_levels: { some: { education_level_id: 'level', education_levels: { is_active: true, is_selectable: true } } },
      class_listing_prices: { is: { fee_per_session_minor: { gte: 9007199254740993n } } } });
    expect(query.skip).toBe(1); expect(query.take).toBe(2);
    expect(result.meta).toEqual({ page: 2, limit: 1, hasMore: false });
    expect(query.where).not.toHaveProperty('tutor_levels');
  });
  it('combines OR filters within a group and AND filters across groups', async () => {
    const h = harness();
    await h.service.list(Object.assign(new TutorDiscoveryQueryDto(), { disciplineIds: ['math', 'english'],
      educationLevelIds: ['grade-10', 'grade-11'], category: 'toan', q: 'nâng cao', format: 'online' }));
    const query = h.prisma.tutor_offerings.findMany.mock.calls[0][0];
    expect(query.where).toMatchObject({ discipline_id: { in: ['math', 'english'] },
      tutor_offering_education_levels: { some: { education_level_id: { in: ['grade-10', 'grade-11'] } } } });
    expect(query.where?.AND).toHaveLength(2);
  });
  it('sorts creator-owned offering prices in the database before taking a page', async () => {
    const h = harness(); h.prisma.tutor_offerings.findMany.mockResolvedValue([offering('math'), offering('english')]);
    const result = await h.service.list(Object.assign(new TutorDiscoveryQueryDto(), { sort: 'price_asc', page: 2, limit: 1 }));
    const query = h.prisma.tutor_offerings.findMany.mock.calls[0][0];
    expect(query.orderBy).toEqual([{ class_listing_prices: { fee_per_session_minor: 'asc' } }, { created_at: 'desc' }, { id: 'desc' }]);
    expect(query.skip).toBe(1); expect(query.take).toBe(2);
    expect(result.data.map(row => row.offeringId)).toEqual(['math']); expect(result.meta.hasMore).toBe(true);
    expect(h.prisma.tutor_offerings.findMany).toHaveBeenCalledOnce();
  });
  it('keeps two offerings of one tutor as distinct cards without N+1 calls', async () => {
    const h = harness(); h.prisma.tutor_offerings.findMany.mockResolvedValue([offering('math'), offering('english')]);
    const result = await h.service.list(new TutorDiscoveryQueryDto());
    expect(result.data.map(row => [row.id, row.offeringId])).toEqual([['tutor', 'math'], ['tutor', 'english']]);
    expect(h.prisma.tutor_profiles.findFirst).not.toHaveBeenCalled(); expect(h.prisma.$queryRaw).not.toHaveBeenCalled();
  });
  it('never selects private addresses, coordinates or sensitive identity data', async () => {
    const h = harness(); await h.service.list(new TutorDiscoveryQueryDto());
    const projection = JSON.stringify(h.prisma.tutor_offerings.findMany.mock.calls[0][0].select);
    for (const field of ['address', 'latitude', 'longitude', 'email', 'phone', 'verification_documents']) expect(projection).not.toContain(field);
    await h.service.detail('tutor');
    expect(h.prisma.tutor_profiles.findFirst.mock.calls[0][0]).not.toHaveProperty('select.user_addresses');
  });
  it.each([{ minFee: '200', maxFee: '100' }, { maxFee: '9223372036854775808' }])('rejects invalid money bounds before querying: %j', async bounds => {
    const h = harness(); await expect(h.service.list(Object.assign(new TutorDiscoveryQueryDto(), bounds))).rejects.toThrow(BadRequestException);
    expect(h.prisma.tutor_offerings.findMany).not.toHaveBeenCalled();
  });
  it('preserves literal search characters instead of treating them as SQL wildcards', async () => {
    const h = harness(); await h.service.list(Object.assign(new TutorDiscoveryQueryDto(), { q: '50%' }));
    expect(queryText(h)).toContain('50\\\\%');
  });
  it('returns 404 for hidden profiles and retires shared availability without reading the old pool', async () => {
    const h = harness(); h.prisma.tutor_profiles.findFirst.mockResolvedValue(null);
    await expect(h.service.detail('hidden')).rejects.toThrow(NotFoundException);
    await expect(h.service.availability('tutor', new Date('2030-01-01'), new Date('2030-01-02'))).rejects.toMatchObject({
      status: 410, response: { code: 'SHARED_AVAILABILITY_RETIRED' } });
    expect(h.prisma.$queryRaw).not.toHaveBeenCalled();
  });
  it('returns the exact public revision for a visible Offering and hides it when publication is paused', async () => {
    const h = harness();
    h.prisma.$queryRaw.mockResolvedValueOnce([{ schedule: null, public_revision: '9007199254740993' }]).mockResolvedValueOnce([]);
    await expect(h.service.offeringDetail('tutor', 'math')).resolves.toMatchObject({ publicRevision: '9007199254740993' });
    expect(h.prisma.$transaction).toHaveBeenLastCalledWith(expect.any(Function), { isolationLevel: 'RepeatableRead' });
    await expect(h.service.offeringDetail('tutor', 'math')).rejects.toThrow(NotFoundException);
  });
});
function queryText(h: ReturnType<typeof harness>) { return JSON.stringify(h.prisma.tutor_offerings.findMany.mock.calls[0][0].where); }
