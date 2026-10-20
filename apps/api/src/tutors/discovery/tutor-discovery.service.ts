import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { dateRange, pageResult, pagination } from '../../common/read-api.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { discoveryCategories, type TutorDiscoveryQueryDto } from './tutor-discovery-query.dto.js';
import { Prisma } from '../../generated/prisma/client.js';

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
  constructor(private readonly prisma: PrismaService) {}

  async list(query: TutorDiscoveryQueryDto) {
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
    const where: Prisma.tutor_profilesWhereInput = {
      ...visibleTutor,
      ...(range ? { created_at: range } : {}),
      ...(query.subjectId ? { tutor_subjects: { some: { subject_id: query.subjectId, subjects: { is_active: true } } } } : {}),
      tutor_offerings: { some: offeringFilter },
    };
    const ranked = query.sort === 'price_asc' ? await this.priceOrderedIds(query, categories, minFee, maxFee) : undefined;
    if (ranked && !ranked.length) return pageResult([], query);
    const rows = await this.prisma.tutor_profiles.findMany({
      where: { ...where, ...(ranked ? { id: { in: ranked.map(row => row.id) } } : {}) },
      select: { ...listProfile, tutor_offerings: { ...listProfile.tutor_offerings, where: offeringFilter,
        ...(ranked ? { orderBy: [{ class_listing_prices: { fee_per_session_minor: 'asc' as const } }, { id: 'asc' as const }] } : {}),
      } },
      orderBy: [{ created_at: query.sort === 'recent' ? 'desc' : query.order }, { id: query.sort === 'recent' ? 'desc' : query.order }],
      ...(!ranked ? pagination(query) : {}),
    });
    // SQL already selected the page globally; restore that order after the public Prisma projection.
    const byId = new Map(rows.map(row => [row.id, row]));
    const ordered = ranked ? ranked.flatMap(row => { const profile = byId.get(row.id); return profile ? [profile] : []; }) : rows;
    return pageResult(ordered.map(serializeProfile), query);
  }

  private priceOrderedIds(query: TutorDiscoveryQueryDto, categories: readonly string[], minFee?: bigint, maxFee?: bigint) {
    const q = query.q?.trim();
    const textMatch = (column: Prisma.Sql, value: string) => Prisma.sql`strpos(lower(${column}), lower(${value})) > 0`;
    const filters = [Prisma.sql`o.status = 'active' AND d.is_active`,
      ...(query.disciplineId ? [Prisma.sql`o.discipline_id = ${query.disciplineId}::uuid`] : []),
      ...(query.disciplineIds ? [Prisma.sql`o.discipline_id IN (${Prisma.join(query.disciplineIds.map(id => Prisma.sql`${id}::uuid`))})`] : []),
      ...(query.subjectId ? [Prisma.sql`EXISTS (SELECT 1 FROM public.subjects s JOIN public.tutor_subjects ts ON ts.subject_id=s.id
        WHERE s.id=${query.subjectId}::uuid AND s.discipline_id=o.discipline_id AND s.is_active AND ts.tutor_id=t.id)`] : []),
      ...(query.educationLevelId || query.educationLevelIds ? [Prisma.sql`EXISTS (
        SELECT 1 FROM public.tutor_offering_education_levels ol JOIN public.education_levels el ON el.id=ol.education_level_id
        WHERE ol.offering_id=o.id AND el.is_active AND el.is_selectable
        ${query.educationLevelId ? Prisma.sql`AND el.id=${query.educationLevelId}::uuid` : Prisma.empty}
        ${query.educationLevelIds ? Prisma.sql`AND el.id IN (${Prisma.join(query.educationLevelIds.map(id => Prisma.sql`${id}::uuid`))})` : Prisma.empty})`] : []),
      ...(query.format ? [Prisma.sql`EXISTS (SELECT 1 FROM public.tutor_offering_formats f WHERE f.offering_id=o.id AND f.format=${query.format})`] : []),
      ...(minFee !== undefined ? [Prisma.sql`p.fee_per_session_minor >= ${minFee}::bigint`] : []),
      ...(maxFee !== undefined ? [Prisma.sql`p.fee_per_session_minor <= ${maxFee}::bigint`] : []),
      ...(categories.length ? [Prisma.sql`(${Prisma.join(categories.map(keyword => Prisma.sql`(
        ${textMatch(Prisma.sql`o.title`, keyword)} OR ${textMatch(Prisma.sql`d.name`, keyword)})`), ' OR ')})`] : []),
      ...(q ? [Prisma.sql`(${textMatch(Prisma.sql`u.display_name`, q)} OR ${textMatch(Prisma.sql`o.title`, q)}
        OR ${textMatch(Prisma.sql`COALESCE(o.description, '')`, q)} OR ${textMatch(Prisma.sql`d.name`, q)})`] : []),
      ...(query.from ? [Prisma.sql`t.created_at >= ${new Date(query.from)}`] : []),
      ...(query.to ? [Prisma.sql`t.created_at <= ${new Date(query.to)}`] : []),
    ];
    return this.prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT t.id FROM public.tutor_profiles t JOIN public.users u ON u.id=t.user_id
      JOIN public.tutor_offerings o ON o.tutor_id=t.id
      JOIN public.disciplines d ON d.id=o.discipline_id
      JOIN public.class_listing_prices p ON p.tutor_offering_id=o.id
      WHERE t.moderation_status='approved' AND u.role='tutor' AND u.status='active'
        AND u.identity_verification_status='verified' AND ${Prisma.join(filters, ' AND ')}
      GROUP BY t.id, t.created_at
      ORDER BY min(p.fee_per_session_minor) ASC, t.created_at DESC, t.id DESC
      LIMIT ${query.limit + 1} OFFSET ${(query.page - 1) * query.limit}
    `);
  }

  async detail(tutorId: string) {
    const profile = await this.prisma.tutor_profiles.findFirst({
      where: { id: tutorId, ...visibleTutor }, select: detailProfile,
    });
    if (!profile) throw new NotFoundException('Tutor profile not found');
    return serializeProfile(profile);
  }

  async offeringDetail(tutorId: string, offeringId: string) {
    const offering = await this.prisma.tutor_offerings.findFirst({
      where: { id: offeringId, tutor_id: tutorId, status: 'active',
        disciplines: { is_active: true }, class_listing_prices: { isNot: null },
        tutor_profiles: { is: visibleTutor } },
      select: publicOffering,
    });
    if (!offering) throw new NotFoundException('Offering not found');
    const [rating, schedules] = await Promise.all([
      this.prisma.lesson_reviews.aggregate({ where: {
        reviewee_id: offering.tutor_profiles.user_id, direction: 'learner_to_tutor', moderation_status: 'approved',
      }, _avg: { rating: true }, _count: { rating: true } }),
      this.prisma.$queryRaw<Array<{ schedule: Prisma.JsonValue }>>`
        SELECT tnm_private.offering_schedule_public(${offeringId}::uuid) AS schedule`,
    ]);
    return {
      id: offering.id, tutorId, title: offering.title, description: offering.description,
      discipline: { id: offering.discipline_id, name: offering.disciplines.name },
      educationLevels: offering.tutor_offering_education_levels.map(row => ({ id: row.education_level_id, name: row.education_levels.name })),
      topics: offering.tutor_offering_topics.map(row => row.discipline_topics),
      skillLevels: offering.tutor_offering_skill_levels.map(row => row.skill_levels),
      formats: offering.tutor_offering_formats.map(row => row.format),
      sessionMinutes: offering.session_minutes,
      feePerSessionMinor: offering.class_listing_prices!.fee_per_session_minor.toString(),
      currency: offering.class_listing_prices!.currency,
      minAge: offering.min_age, maxAge: offering.max_age,
      schedule: schedules[0]?.schedule ?? null,
      tutor: {
        id: offering.tutor_profiles.id, publicSlug: offering.tutor_profiles.public_slug,
        displayName: offering.tutor_profiles.users_tutor_profiles_user_idTousers.display_name,
        bio: offering.tutor_profiles.bio, university: offering.tutor_profiles.university, major: offering.tutor_profiles.major,
        teachingApproach: offering.tutor_profiles.teaching_approach, experienceMonths: offering.tutor_profiles.experience_months,
        rating: { average: rating._avg.rating, count: rating._count.rating },
      },
    };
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
