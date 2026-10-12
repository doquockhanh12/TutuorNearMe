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
  it('ANDs all filters, approved active verified visibility, and deterministic pagination', async () => {
    const h = harness();
    const result = await h.service.list(Object.assign(new TutorDiscoveryQueryDto(), { q: 'Tutor', subjectId: 'subject', disciplineId: 'discipline', educationLevelId: 'level', format: 'online', page: 2, limit: 1 }));
    const query = h.prisma.tutor_profiles.findMany.mock.calls[0][0] as any;
    expect(query.where).toMatchObject({ moderation_status: 'approved', users_tutor_profiles_user_idTousers: { role: 'tutor', status: 'active', identity_verification_status: 'verified' }, tutor_subjects: { some: { subject_id: 'subject' } }, tutor_offerings: { some: { discipline_id: 'discipline', status: 'active' } }, tutor_formats: { some: { format: 'online' } } });
    expect(query.where.AND).toEqual({ users_tutor_profiles_user_idTousers: { display_name: { contains: 'Tutor', mode: 'insensitive' } } });
    expect(query.where.tutor_levels).toMatchObject({ some: { education_level_id: 'level', education_levels: { is_active: true } } });
    expect(query.orderBy).toEqual([{ created_at: 'desc' }, { id: 'desc' }]);
    expect(query.skip).toBe(1); expect(query.take).toBe(2);
    expect(result.meta).toEqual({ page: 2, limit: 1, hasMore: false });
    expect(query.select.tutor_offerings.where).toEqual({ status: 'active', disciplines: { is_active: true }, class_listing_prices: { isNot: null } });
    expect(query.select.tutor_offerings.select).not.toHaveProperty('fee_minor');
    expect(query.select.tutor_offerings.select.class_listing_prices.select).toEqual({ fee_per_session_minor: true, currency: true });
    expect(query.select.users_tutor_profiles_user_idTousers.select).toEqual({ display_name: true });
    for (const key of ['bio', 'teaching_approach', 'university', 'major', 'user_id', 'base_address_id', 'base_fee_minor', 'rejection_reason', 'tutor_verification_documents', 'user_addresses']) expect(query.select).not.toHaveProperty(key);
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
