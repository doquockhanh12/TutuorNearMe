import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { dateRange, pageResult, pagination } from '../../common/read-api.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { TutorDiscoveryQueryDto } from './tutor-discovery-query.dto.js';

const visibleTutor = {
  moderation_status: 'approved',
  users_tutor_profiles_user_idTousers: {
    role: 'tutor', status: 'active', identity_verification_status: 'verified',
  },
};
const listProfile = {
  id: true, public_slug: true, experience_months: true,
  users_tutor_profiles_user_idTousers: { select: { display_name: true } },
  tutor_subjects: {
    where: { subjects: { is_active: true } },
    select: { subject_id: true, subjects: { select: { name: true } } },
    orderBy: { subject_id: 'asc' },
  },
  tutor_formats: { select: { format: true }, orderBy: { format: 'asc' } },
  tutor_levels: {
    where: { education_levels: { is_active: true } },
    select: { education_level_id: true, education_levels: { select: { name: true } } },
    orderBy: { education_level_id: 'asc' },
  },
  tutor_offerings: {
    where: { status: 'active', disciplines: { is_active: true }, class_listing_prices: { isNot: null } },
    select: {
      id: true, discipline_id: true, session_minutes: true,
      class_listing_prices: { select: { fee_per_session_minor: true, currency: true } },
    },
    orderBy: { id: 'asc' },
    take: 50,
  },
} as const;
const detailProfile = {
  ...listProfile, university: true, major: true, bio: true,
  teaching_approach: true, session_minutes: true,
} as const;

function serializeProfile<T extends { tutor_offerings: Array<{ id: string; discipline_id: string; session_minutes: number | null; class_listing_prices: { fee_per_session_minor: bigint; currency: string } | null }> }>(profile: T) {
  return {
    ...profile,
    tutor_offerings: profile.tutor_offerings.map((offering) => ({
      id: offering.id, discipline_id: offering.discipline_id, session_minutes: offering.session_minutes,
      class_listing_prices: offering.class_listing_prices ? {
        fee_per_session_minor: offering.class_listing_prices.fee_per_session_minor.toString(),
        currency: offering.class_listing_prices.currency,
      } : null,
    })),
  };
}

@Injectable()
export class TutorDiscoveryService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: TutorDiscoveryQueryDto) {
    const q = query.q?.trim();
    const rows = await this.prisma.tutor_profiles.findMany({
      where: {
        ...visibleTutor,
        ...(dateRange(query) ? { created_at: dateRange(query) } : {}),
        ...(q ? { AND: { users_tutor_profiles_user_idTousers: { display_name: { contains: q, mode: 'insensitive' } } } } : {}),
        ...(query.subjectId ? { tutor_subjects: { some: { subject_id: query.subjectId, subjects: { is_active: true } } } } : {}),
        ...(query.disciplineId ? { tutor_offerings: { some: { discipline_id: query.disciplineId, status: 'active', disciplines: { is_active: true } } } } : {}),
        ...(query.educationLevelId ? { tutor_levels: { some: { education_level_id: query.educationLevelId, education_levels: { is_active: true } } } } : {}),
        ...(query.format ? { tutor_formats: { some: { format: query.format } } } : {}),
      },
      select: listProfile,
      orderBy: [{ created_at: query.order }, { id: query.order }],
      ...pagination(query),
    });
    return pageResult(rows.map(serializeProfile), query);
  }

  async detail(tutorId: string) {
    const profile = await this.prisma.tutor_profiles.findFirst({
      where: { id: tutorId, ...visibleTutor }, select: detailProfile,
    });
    if (!profile) throw new NotFoundException('Tutor profile not found');
    return serializeProfile(profile);
  }

  async availability(tutorId: string, from: Date, to: Date) {
    if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime())) {
      throw new BadRequestException({ code: 'INVALID_AVAILABILITY_DATE', message: 'Invalid availability date range' });
    }
    if (from >= to) {
      throw new BadRequestException({ code: 'INVALID_AVAILABILITY_RANGE', message: 'from must be earlier than to' });
    }
    if (to.getTime() - from.getTime() > 31 * 86400000) {
      throw new BadRequestException({ code: 'AVAILABILITY_RANGE_TOO_LARGE', message: 'Date range must not exceed 31 days' });
    }
    await this.detail(tutorId);
    const now = new Date();
    const slots = await this.prisma.$queryRaw<Array<{
      id: string; starts_at: Date; ends_at: Date; session_minutes_snapshot: number;
    }>>`
      SELECT a.id, a.starts_at, a.ends_at, a.session_minutes_snapshot
      FROM public.tutor_availability_slots a
      JOIN public.tutor_profiles t ON t.id = a.tutor_id
      JOIN public.users u ON u.id = t.user_id
      WHERE a.tutor_id = ${tutorId}::uuid
        AND t.moderation_status = 'approved'
        AND u.role = 'tutor' AND u.status = 'active'
        AND u.identity_verification_status = 'verified'
        AND a.status = 'available' AND a.invalidated_at IS NULL
        AND a.starts_at >= ${now}
        AND a.starts_at < ${to} AND a.ends_at > ${from}
        AND NOT EXISTS (
          SELECT 1 FROM public.confirmed_schedule_slots c
          WHERE c.tutor_id = a.tutor_id AND c.status = 'confirmed'
            AND c.starts_at < a.ends_at AND c.ends_at > a.starts_at
        )
      ORDER BY a.starts_at ASC, a.id ASC
    `;
    return { slots };
  }
}
