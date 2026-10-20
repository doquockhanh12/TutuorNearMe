import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { TutorDiscoveryQueryDto } from './tutor-discovery-query.dto.js';
import { TutorDiscoveryService } from './tutor-discovery.service.js';

function harness() {
  const prisma = {
    tutor_profiles: { findMany: vi.fn(async (_query: unknown) => [{ id: 'tutor', tutor_offerings: [] }]), findFirst: vi.fn(async (_query: unknown): Promise<{ id: string; tutor_offerings: [] } | null> => ({ id: 'tutor', tutor_offerings: [] })) },
    $queryRaw: vi.fn((..._args: any[]) => Promise.resolve([{ id: 'slot', starts_at: new Date('2030-01-01'), ends_at: new Date('2030-01-02'), session_minutes_snapshot: 45 }])),
  };
  return { prisma, service: new TutorDiscoveryService(prisma as unknown as PrismaService) };
}

describe('learner tutor discovery', () => {
  it('requires a published priced offering even when no search filters are supplied', async () => {
    const h = harness(); await h.service.list(new TutorDiscoveryQueryDto());
    const query = h.prisma.tutor_profiles.findMany.mock.calls[0][0] as any;
    expect(query.where.tutor_offerings.some).toMatchObject({
      status: 'active', disciplines: { is_active: true }, class_listing_prices: { isNot: null },
    });
    expect(query.select.tutor_offerings.where).toEqual(query.where.tutor_offerings.some);
  });
  it('ANDs all filters, approved active verified visibility, and deterministic pagination', async () => {
    const h = harness();
    const result = await h.service.list(Object.assign(new TutorDiscoveryQueryDto(), { q: 'Tutor', subjectId: 'subject', disciplineId: 'discipline', educationLevelId: 'level', format: 'online', page: 2, limit: 1 }));
    const query = h.prisma.tutor_profiles.findMany.mock.calls[0][0] as any;
    expect(query.where).toMatchObject({
      moderation_status: 'approved',
      users_tutor_profiles_user_idTousers: { role: 'tutor', status: 'active', identity_verification_status: 'verified' },
      tutor_subjects: { some: { subject_id: 'subject' } },
      tutor_offerings: { some: {
        discipline_id: 'discipline', status: 'active',
        disciplines: { is_active: true, subjects: { some: { id: 'subject', is_active: true } } },
        tutor_offering_formats: { some: { format: 'online' } },
        tutor_offering_education_levels: { some: { education_level_id: 'level', education_levels: { is_active: true, is_selectable: true } } },
      } },
    });
    expect(query.where.tutor_offerings.some.AND[0].OR).toContainEqual({ title: { contains: 'Tutor', mode: 'insensitive' } });
    expect(query.where.tutor_offerings.some.AND[0].OR).toContainEqual({
      tutor_profiles: { users_tutor_profiles_user_idTousers: { display_name: { contains: 'Tutor', mode: 'insensitive' } } },
    });
    expect(query.where).not.toHaveProperty('tutor_levels');
    expect(query.where).not.toHaveProperty('tutor_formats');
    expect(query.orderBy).toEqual([{ created_at: 'desc' }, { id: 'desc' }]);
    expect(query.skip).toBe(1); expect(query.take).toBe(2);
    expect(result.meta).toEqual({ page: 2, limit: 1, hasMore: false });
    expect(query.select.tutor_offerings.where).toEqual(query.where.tutor_offerings.some);
    expect(query.select.tutor_offerings.select).not.toHaveProperty('fee_minor');
    expect(query.select.tutor_offerings.select.class_listing_prices.select).toEqual({ fee_per_session_minor: true, currency: true });
    expect(query.select.users_tutor_profiles_user_idTousers.select).toEqual({ display_name: true });
    for (const key of ['bio', 'teaching_approach', 'university', 'major', 'user_id', 'base_address_id', 'base_fee_minor', 'rejection_reason', 'tutor_verification_documents', 'user_addresses']) expect(query.select).not.toHaveProperty(key);
  });
  it('requires a subject-only search to match a published offering in that subject discipline', async () => {
    const h = harness();
    await h.service.list(Object.assign(new TutorDiscoveryQueryDto(), { subjectId: 'subject' }));
    const query = h.prisma.tutor_profiles.findMany.mock.calls[0][0] as any;
    expect(query.where.tutor_offerings.some.disciplines).toEqual({
      is_active: true, subjects: { some: { id: 'subject', is_active: true } },
    });
    expect(query.select.tutor_offerings.where).toEqual(query.where.tutor_offerings.some);
    expect(query.select.tutor_offerings.select.tutor_offering_education_levels.where)
      .toEqual({ education_levels: { is_active: true, is_selectable: true } });
  });
  it('combines OR arrays, category, text, fee bounds and format on the same offering before pagination', async () => {
    const h = harness();
    await h.service.list(Object.assign(new TutorDiscoveryQueryDto(), {
      disciplineIds: ['math', 'english'], educationLevelIds: ['grade-10', 'grade-11'],
      category: 'toan', q: 'học nâng cao', minFee: '9007199254740993', maxFee: '9007199254741000',
      format: 'online', sort: 'recent', page: 3, limit: 2,
    }));
    const query = h.prisma.tutor_profiles.findMany.mock.calls[0][0] as any;
    expect(query.where.tutor_offerings.some).toMatchObject({
      discipline_id: { in: ['math', 'english'] },
      tutor_offering_education_levels: { some: { education_level_id: { in: ['grade-10', 'grade-11'] } } },
      class_listing_prices: { is: { fee_per_session_minor: { gte: 9007199254740993n, lte: 9007199254741000n } } },
      tutor_offering_formats: { some: { format: 'online' } },
    });
    expect(query.where.tutor_offerings.some.AND).toHaveLength(2);
    expect(query.where.tutor_offerings.some.AND[0].OR).toContainEqual({ title: { contains: 'toán', mode: 'insensitive' } });
    expect(query.skip).toBe(4); expect(query.take).toBe(3);
    expect(query.select.tutor_offerings.where).toEqual(query.where.tutor_offerings.some);
    expect(query.orderBy).toEqual([{ created_at: 'desc' }, { id: 'desc' }]);
  });
  it('selects the globally cheapest matching tutor IDs in SQL before fetching their public projection', async () => {
    const h = harness(); h.prisma.$queryRaw.mockResolvedValueOnce([{ id: 'tutor-b' }, { id: 'tutor-a' }] as never);
    h.prisma.tutor_profiles.findMany.mockResolvedValueOnce([
      { id: 'tutor-a', tutor_offerings: [] }, { id: 'tutor-b', tutor_offerings: [] },
    ]);
    const query = Object.assign(new TutorDiscoveryQueryDto(), { sort: 'price_asc', page: 2, limit: 1,
      q: "x%' OR true--", category: 'toan', minFee: '100000', maxFee: '200000', disciplineIds: ['math'] });
    const result = await h.service.list(query);
    const [sql] = h.prisma.$queryRaw.mock.calls[0];
    expect(sql.text).toContain('ORDER BY min(p.fee_per_session_minor) ASC, t.created_at DESC, t.id DESC');
    expect(sql.text).toContain('LIMIT $'); expect(sql.text).toContain('OFFSET $');
    expect(sql.text).not.toContain(query.q); expect(sql.values).toContain(query.q);
    expect(sql.values).toContain(100000n); expect(sql.values).toContain(200000n);
    expect(sql.values.slice(-2)).toEqual([2, 1]);
    const projection = h.prisma.tutor_profiles.findMany.mock.calls[0][0] as any;
    expect(projection.where.id).toEqual({ in: ['tutor-b', 'tutor-a'] });
    expect(projection).not.toHaveProperty('skip'); expect(projection).not.toHaveProperty('take');
    expect(result.data.map(row => row.id)).toEqual(['tutor-b']); expect(result.meta.hasMore).toBe(true);
  });
  it('rejects reversed or PostgreSQL-overflow tuition bounds before any query', async () => {
    const h = harness();
    for (const bounds of [{ minFee: '200', maxFee: '100' }, { maxFee: '9223372036854775808' }]) {
      await expect(h.service.list(Object.assign(new TutorDiscoveryQueryDto(), bounds))).rejects.toThrow(BadRequestException);
    }
    expect(h.prisma.tutor_profiles.findMany).not.toHaveBeenCalled(); expect(h.prisma.$queryRaw).not.toHaveBeenCalled();
  });
  it('exposes only public identity routing fields on gated detail while keeping listing minimal', async () => {
    const h = harness();
    await h.service.detail('tutor');
    const detail = h.prisma.tutor_profiles.findFirst.mock.calls[0][0];
    expect(detail).toMatchObject({ select: {
      users_tutor_profiles_user_idTousers: { select: { id: true, display_name: true } },
    } });
    await h.service.list(new TutorDiscoveryQueryDto());
    const listing = h.prisma.tutor_profiles.findMany.mock.calls[0][0];
    expect(listing).toMatchObject({ select: {
      users_tutor_profiles_user_idTousers: { select: { display_name: true } },
    } });
    expect(listing).not.toHaveProperty('select.users_tutor_profiles_user_idTousers.select.id');
    expect(detail).not.toHaveProperty('select.users_tutor_profiles_user_idTousers.select.email');
    expect(detail).not.toHaveProperty('select.users_tutor_profiles_user_idTousers.select.identity_verification_status');
  });
  it('returns 404 for a hidden/missing profile and never queries its slots', async () => {
    const h = harness(); h.prisma.tutor_profiles.findFirst.mockResolvedValue(null as never);
    await expect(h.service.detail('hidden')).rejects.toThrow(NotFoundException);
    await expect(h.service.availability('hidden', new Date('2030-01-01'), new Date('2030-01-02'))).rejects.toThrow(NotFoundException);
    expect(h.prisma.$queryRaw).not.toHaveBeenCalled();
  });
  it('binds future availability parameters, excludes every confirmed overlap and selects no learner PII', async () => {
    const h = harness(); const from = new Date('2030-01-01'); const to = new Date('2030-01-02');
    const result = await h.service.availability('tutor', from, to);
    const [parts, ...values] = h.prisma.$queryRaw.mock.calls[0]; const sql = parts.join('');
    expect(values[0]).toBe('tutor'); expect(values[1]).toBeInstanceOf(Date); expect(values.slice(2)).toEqual([to, from]);
    expect(sql).toContain("a.status = 'available'"); expect(sql).toContain('a.starts_at >=');
    expect(sql).toContain('NOT EXISTS'); expect(sql).toContain('c.starts_at < a.ends_at AND c.ends_at > a.starts_at');
    expect(sql).toContain("u.identity_verification_status = 'verified'");
    expect(sql).not.toContain('learner_id'); expect(sql).not.toContain('request_id');
    expect(Object.keys(result.slots[0])).toEqual(['id', 'starts_at', 'ends_at', 'session_minutes_snapshot']);
  });
  it('rejects invalid, reversed and oversized ranges before reading profiles', async () => {
    const h = harness();
    for (const [from, to] of [[new Date('bad'), new Date('2030-01-02')], [new Date('2030-01-02'), new Date('2030-01-01')], [new Date('2030-01-01'), new Date('2030-02-02')]]) await expect(h.service.availability('tutor', from, to)).rejects.toThrow(BadRequestException);
    expect(h.prisma.tutor_profiles.findFirst).not.toHaveBeenCalled();
  });
});
