import { offlineDistances } from '../../../test/location-fixture.js';
import { describe, expect, it, vi } from 'vitest';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { IdentityVerificationGuard } from '../../authorization/identity-verification.guard.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { TutorDiscoveryController } from './tutor-discovery.controller.js';
import { TutorDiscoveryService } from './tutor-discovery.service.js';

function harness() {
  const offering = {
    id: 'offering', title: 'Math class', description: 'Description', discipline_id: 'math', disciplines: { name: 'Math' },
    tutor_offering_education_levels: [{ education_level_id: 'grade10', education_levels: { name: 'Grade 10' } }],
    tutor_offering_formats: [{ format: 'online' }], tutor_offering_topics: [{ discipline_topics: { id: 'algebra', name: 'Algebra' } }],
    tutor_offering_skill_levels: [{ skill_levels: { id: 'beginner', name: 'Beginner' } }],
    class_listing_prices: { fee_per_session_minor: 9007199254740993n, currency: 'VND' }, session_minutes: 90, min_age: null, max_age: null,
    tutor_profiles: { id: 'tutor', user_id: 'private-routing-id', public_slug: 'public', university: 'University', major: 'Math', bio: 'Bio',
      teaching_approach: 'Practice', experience_months: 30, users_tutor_profiles_user_idTousers: { display_name: 'Tutor' } },
  };
  const schedule = { timezone: 'Asia/Ho_Chi_Minh', weeklySlots: [{ id: 'proposal', weekday: 1, startsAt: '09:00', sessionMinutes: 90 }] };
  const tx = {
    tutor_offerings: { findFirst: vi.fn(async (_query: unknown) => offering as typeof offering | null) },
    lesson_reviews: { aggregate: vi.fn(async (_query: unknown) => ({ _avg: { rating: 4.5 }, _count: { rating: 2 } })) },
    $queryRaw: vi.fn(async (..._args: any[]) => [{ schedule, public_revision: '42' }]),
  };
  const prisma = { ...tx, $transaction: vi.fn(async (read: (client: typeof tx) => Promise<unknown>) => read(tx)) };
  return { prisma, schedule, service: new TutorDiscoveryService(prisma as unknown as PrismaService, offlineDistances()) };
}

describe('rich public offering detail', () => {
  it('fetches one matching visible published offering, exact price, catalog, tutor and weekly proposals', async () => {
    const h = harness();
    const result = await h.service.offeringDetail('tutor', 'offering');
    expect(h.prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'RepeatableRead' });
    expect(h.prisma.tutor_offerings.findFirst.mock.calls[0][0]).toMatchObject({ where: {
      id: 'offering', tutor_id: 'tutor', status: 'active', disciplines: { is_active: true },
      class_listing_prices: { isNot: null }, tutor_profiles: { is: {
        moderation_status: 'approved', users_tutor_profiles_user_idTousers: { role: 'tutor', status: 'active', identity_verification_status: 'verified' },
      } },
    } });
    expect(result).toMatchObject({ id: 'offering', tutorId: 'tutor', sessionMinutes: 90, feePerSessionMinor: '9007199254740993', publicRevision: '42',
      formats: ['online'], discipline: { id: 'math', name: 'Math' }, educationLevels: [{ id: 'grade10', name: 'Grade 10' }],
      topics: [{ id: 'algebra', name: 'Algebra' }], skillLevels: [{ id: 'beginner', name: 'Beginner' }], schedule: h.schedule,
      tutor: { displayName: 'Tutor', rating: { average: 4.5, count: 2 } },
    });
    expect(h.prisma.lesson_reviews.aggregate).toHaveBeenCalledWith({ where: {
      reviewee_id: 'private-routing-id', direction: 'learner_to_tutor', moderation_status: 'approved',
    }, _avg: { rating: true }, _count: { rating: true } });
    const [sql, ...values] = h.prisma.$queryRaw.mock.calls[0];
    expect(sql.join('')).toContain('tnm_private.offering_schedule_public('); expect(values).toEqual(['offering','tutor']);
    const projection = JSON.stringify(h.prisma.tutor_offerings.findFirst.mock.calls[0][0]);
    const response = JSON.stringify(result);
    expect(response).not.toContain('private-routing-id');
    for (const privateField of ['legal_name', 'email', 'phone_e164', 'base_address_id', 'user_addresses', 'latitude', 'longitude', 'tutor_verification_documents', 'storage_key']) {
      expect(projection).not.toContain(privateField); expect(response).not.toContain(privateField);
    }
  });

  it('returns 404 before reading schedule/reviews for hidden, missing, or another tutor offering', async () => {
    const h = harness(); h.prisma.tutor_offerings.findFirst.mockResolvedValue(null);
    await expect(h.service.offeringDetail('other-tutor', 'offering')).rejects.toMatchObject({ status: 404 });
    expect(h.prisma.lesson_reviews.aggregate).not.toHaveBeenCalled(); expect(h.prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('keeps identity verification on the new rich detail route', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, TutorDiscoveryController.prototype.offeringDetail)).toContain(IdentityVerificationGuard);
  });
});
