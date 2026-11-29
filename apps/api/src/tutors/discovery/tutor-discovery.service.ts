import { BadRequestException, GoneException, Injectable, NotFoundException } from '@nestjs/common';
import { dateRange, pageResult, pagination } from '../../common/read-api.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { discoveryCategories, type TutorDiscoveryQueryDto } from './tutor-discovery-query.dto.js';
import { Prisma } from '../../generated/prisma/client.js';
import { MarketplaceDistanceService, distanceSearch, geoBounds } from '../../common/marketplace-distance.service.js';
import type { TravelEstimate } from '../../common/here-location.service.js';

const visibleTutor = {
  moderation_status: 'approved',
  users_tutor_profiles_user_idTousers: {
    role: 'tutor', status: 'active', identity_verification_status: 'verified',
  },
};
const publicTutorProfile = {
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
} as const;
const listProfile = {
  ...publicTutorProfile,
  tutor_offerings: {
    where: { status: 'active', disciplines: { is_active: true }, class_listing_prices: { isNot: null } },
    select: {
      id: true, title: true, description: true, discipline_id: true, session_minutes: true,
      disciplines: { select: { name: true } },
      tutor_offering_formats: { select: { format: true }, orderBy: { format: 'asc' } },
      tutor_offering_education_levels: {
        where: { education_levels: { is_active: true, is_selectable: true } },
        select: { education_level_id: true, education_levels: { select: { name: true } } },
        orderBy: { education_level_id: 'asc' },
      },
      class_listing_prices: { select: { fee_per_session_minor: true, currency: true } },
    },
    orderBy: { id: 'asc' },
    take: 50,
  },
} as const;
const detailProfile = {
  ...listProfile, university: true, major: true, bio: true,
  users_tutor_profiles_user_idTousers: { select: { id: true, display_name: true } },
  teaching_approach: true, session_minutes: true,
} as const;

const publicOffering = {
  ...listProfile.tutor_offerings.select,
  min_age: true, max_age: true,
  tutor_offering_topics: {
    where: { discipline_topics: { is_active: true } },
    select: { discipline_topics: { select: { id: true, name: true } } },
    orderBy: { topic_id: 'asc' },
  },
  tutor_offering_skill_levels: {
    where: { skill_levels: { is_active: true } },
    select: { skill_levels: { select: { id: true, name: true } } },
    orderBy: { skill_level_id: 'asc' },
  },
  tutor_profiles: { select: {
    id: true, public_slug: true, university: true, major: true, bio: true,
    teaching_approach: true, experience_months: true, user_id: true,
    users_tutor_profiles_user_idTousers: { select: { display_name: true } },
  } },
} as const satisfies Prisma.tutor_offeringsSelect;

function serializeProfile<T extends { tutor_offerings: Array<Prisma.tutor_offeringsGetPayload<{ select: typeof listProfile.tutor_offerings.select }>> }>(profile: T) {
  return {
    ...profile,
    tutor_offerings: profile.tutor_offerings.map((offering) => ({
      ...offering,
      class_listing_prices: offering.class_listing_prices ? {
        fee_per_session_minor: offering.class_listing_prices.fee_per_session_minor.toString(),
        currency: offering.class_listing_prices.currency,
      } : null,
    })),
  };
}

@Injectable()
export class TutorDiscoveryService {
  constructor(private readonly prisma: PrismaService, private readonly distances: MarketplaceDistanceService) {}

  async list(query: TutorDiscoveryQueryDto, userId?: string) {
    const q = query.q?.trim();
    const search = q?.replace(/[\\%_]/g, value => '\\' + value);
    const range = dateRange(query);
    const minFee = query.minFee === undefined ? undefined : BigInt(query.minFee);
    const maxFee = query.maxFee === undefined ? undefined : BigInt(query.maxFee);
    if ((minFee !== undefined && (minFee < 0n || minFee > 9223372036854775807n)) ||
      (maxFee !== undefined && (maxFee < 0n || maxFee > 9223372036854775807n)) ||
      (minFee !== undefined && maxFee !== undefined && minFee > maxFee)) {
      throw new BadRequestException('Fee range must be ordered nonnegative bigint values');
    }
    const categories = query.category ? discoveryCategories[query.category] : [];
    const offeringFilter: Prisma.tutor_offeringsWhereInput = {
      status: 'active',
      disciplines: {
        is_active: true,
        ...(query.subjectId ? { subjects: { some: { id: query.subjectId, is_active: true } } } : {}),
      },
      class_listing_prices: minFee !== undefined || maxFee !== undefined ? { is: {
        fee_per_session_minor: { ...(minFee !== undefined ? { gte: minFee } : {}), ...(maxFee !== undefined ? { lte: maxFee } : {}) },
      } } : { isNot: null },
      ...(query.disciplineIds ? { discipline_id: {
        ...(query.disciplineId ? { equals: query.disciplineId } : {}), ...(query.disciplineIds ? { in: query.disciplineIds } : {}),
      } } : query.disciplineId ? { discipline_id: query.disciplineId } : {}),
      ...(query.educationLevelId || query.educationLevelIds ? { tutor_offering_education_levels: { some: {
        education_level_id: query.educationLevelIds ? { ...(query.educationLevelId ? { equals: query.educationLevelId } : {}),
          in: query.educationLevelIds } : query.educationLevelId,
        education_levels: { is_active: true, is_selectable: true },
      } } } : {}),
      ...(query.format ? { tutor_offering_formats: { some: { format: query.format } } } : {}),
      AND: [
        ...(categories.length ? [{ OR: categories.flatMap(keyword => [
          { title: { contains: keyword, mode: 'insensitive' as const } },
          { disciplines: { name: { contains: keyword, mode: 'insensitive' as const } } },
        ]) }] : []),
        ...(q ? [{ OR: [
          { title: { contains: search, mode: 'insensitive' as const } },
          { description: { contains: search, mode: 'insensitive' as const } },
          { disciplines: { name: { contains: search, mode: 'insensitive' as const } } },
          { tutor_profiles: { users_tutor_profiles_user_idTousers: { display_name: { contains: search, mode: 'insensitive' as const } } } },
        ] }] : []),
      ],
    };
    const where: Prisma.tutor_offeringsWhereInput = {
      ...offeringFilter,
      ...(range ? { created_at: range } : {}),
      tutor_profiles: { is: visibleTutor },
    };
    const scoped = distanceSearch(query);
    const anchor = userId && query.format !== 'online' ? await this.distances.anchor(userId, 'learner') : null;
    if (scoped && query.maxDistanceKm !== undefined) {
      const inArea: Prisma.tutor_offeringsWhereInput = anchor ? { tutor_profiles: { is: { user_addresses: { is: geoBounds(anchor, query.maxDistanceKm) } } } } : { id: { in: [] } };
      where.AND = [...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []), query.format === 'in_person' ? inArea : { OR: [{ tutor_offering_formats: { some: { format: 'online' } } }, inArea] }];
    }
    const rows = await this.prisma.tutor_offerings.findMany({
      where,
      select: { ...listProfile.tutor_offerings.select, tutor_profiles: { select: publicTutorProfile } },
      orderBy: query.sort === 'price_asc'
        ? [{ class_listing_prices: { fee_per_session_minor: 'asc' } }, { created_at: 'desc' }, { id: 'desc' }]
        : [{ created_at: query.sort === 'recent' ? 'desc' : query.order }, { id: query.sort === 'recent' ? 'desc' : query.order }],
      ...(scoped ? { skip: 0, take: 201 } : pagination(query)),
    });
    if (scoped) this.distances.assertBound(rows.length);
    const needingTravel = rows.filter(row => query.format !== 'online' && row.tutor_offering_formats.some(f => f.format === 'in_person'));
    const estimates = userId ? await this.distances.tutors(anchor, needingTravel.map(row => row.tutor_profiles.id)) : new Map<string, TravelEstimate>();
    const result = rows.map(({ tutor_profiles, ...offering }) => ({ ...serializeProfile({
      ...tutor_profiles, offeringId: offering.id, tutor_offerings: [offering],
    }), ...((query.format === 'online' || !offering.tutor_offering_formats.some(f => f.format === 'in_person')) ? this.distances.missing(true) : estimates.get(tutor_profiles.id) || this.distances.missing()) }));
    if (!scoped) return pageResult(result, query);
    // Use the Offering ID for deterministic ties; the legacy public id remains the Tutor profile ID.
    const selected = this.distances.finish(result.map(row => ({ ...row, id: row.offeringId })), query,
      row => query.format !== 'in_person' && row.tutor_offerings[0].tutor_offering_formats.some(f => f.format === 'online'));
    return { ...selected, data: selected.data.map(row => ({ ...row, id: rows.find(item => item.id === row.offeringId)!.tutor_profiles.id })) };
  }

  async detail(tutorId: string) {
    const profile = await this.prisma.tutor_profiles.findFirst({
      where: { id: tutorId, ...visibleTutor }, select: detailProfile,
    });
    if (!profile) throw new NotFoundException('Tutor profile not found');
    return serializeProfile(profile);
  }

  async offeringDetail(tutorId: string, offeringId: string) {
    const { offering, proposal } = await this.prisma.$transaction(async tx => {
      const offering = await tx.tutor_offerings.findFirst({
        where: { id: offeringId, tutor_id: tutorId, status: 'active',
          disciplines: { is_active: true }, class_listing_prices: { isNot: null },
          tutor_profiles: { is: visibleTutor } },
        select: publicOffering,
      });
      if (!offering) throw new NotFoundException('Offering not found');
      const [proposal] = await tx.$queryRaw<Array<{ schedule: Prisma.JsonValue; public_revision: string }>>`
        SELECT tnm_private.offering_schedule_public(o.id) AS schedule, o.public_content_revision::text AS public_revision
        FROM public.tutor_offerings o
        WHERE o.id=${offeringId}::uuid AND o.tutor_id=${tutorId}::uuid AND o.status='active'`;
      if (!proposal) throw new NotFoundException('Offering not found');
      return { offering, proposal };
    }, { isolationLevel: 'RepeatableRead' });
    const rating = await this.prisma.lesson_reviews.aggregate({ where: {
      reviewee_id: offering.tutor_profiles.user_id, direction: 'learner_to_tutor', moderation_status: 'approved',
    }, _avg: { rating: true }, _count: { rating: true } });
    return {
      id: offering.id, tutorId, title: offering.title, description: offering.description,
      publicRevision: proposal.public_revision,
      discipline: { id: offering.discipline_id, name: offering.disciplines.name },
      educationLevels: offering.tutor_offering_education_levels.map(row => ({ id: row.education_level_id, name: row.education_levels.name })),
      topics: offering.tutor_offering_topics.map(row => row.discipline_topics),
      skillLevels: offering.tutor_offering_skill_levels.map(row => row.skill_levels),
      formats: offering.tutor_offering_formats.map(row => row.format),
      sessionMinutes: offering.session_minutes,
      feePerSessionMinor: offering.class_listing_prices!.fee_per_session_minor.toString(),
      currency: offering.class_listing_prices!.currency,
      minAge: offering.min_age, maxAge: offering.max_age,
      schedule: proposal.schedule,
      tutor: {
        id: offering.tutor_profiles.id, publicSlug: offering.tutor_profiles.public_slug,
        displayName: offering.tutor_profiles.users_tutor_profiles_user_idTousers.display_name,
        bio: offering.tutor_profiles.bio, university: offering.tutor_profiles.university, major: offering.tutor_profiles.major,
        teachingApproach: offering.tutor_profiles.teaching_approach, experienceMonths: offering.tutor_profiles.experience_months,
        rating: { average: rating._avg.rating, count: rating._count.rating },
      },
    };
  }

  async availability(_tutorId: string, _from: Date, _to: Date) {
    // Keep the legacy route explicit while clients move to each offering's proposals.
    throw new GoneException({ code: 'SHARED_AVAILABILITY_RETIRED', message: 'Choose a weekly schedule from the offering detail' });
  }
}
