import { BadRequestException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { ClassSearchQueryDto } from './dto/class-search-query.dto.js';
import type { ApplicationListQueryDto, OfferingListQueryDto } from './dto/owned-list-query.dto.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { dateRange, pagination, pageResult } from '../common/read-api.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { MarketplaceDistanceService, distanceSearch, geoBounds } from '../common/marketplace-distance.service.js';

// Both projections load the same related records over multiple database round trips.
const classReadBudget = { maxWait: 5_000, timeout: 15_000 };
const selection = {
  id: true, title: true, learning_goal: true, discipline_id: true, format: true, address_id: true, learner_id: true,
  session_minutes: true, status: true, moderation_status: true, created_at: true, expires_at: true,
  disciplines: { select: { name: true } },
  class_post_education_levels: { select: { education_level_id: true, education_levels: { select: { name: true } } } },
  class_post_skill_levels: { select: { skill_level_id: true, skill_levels: { select: { name: true } } } },
  class_listing_prices: { select: { fee_per_session_minor: true, currency: true } },
  class_post_schedule_slots: { select: { starts_at: true, ends_at: true }, orderBy: { starts_at: 'asc' } },
  tutoring_requests: { where: { status: 'accepted' }, select: { id: true, learner_id: true }, orderBy: { id: 'asc' }, take: 1 },
} satisfies Prisma.class_postsSelect;
type Listing = Prisma.class_postsGetPayload<{ select: typeof selection }>;
const participantSelection = (user: AuthPrincipal) => ({ ...selection, tutoring_requests: {
  ...selection.tutoring_requests, where: { status: 'accepted', learner_id: user.userId },
} });

@Injectable()
export class ClassesReadService {
  constructor(private readonly prisma: PrismaService, private readonly distances: MarketplaceDistanceService) {}

  private scope(user: AuthPrincipal): Prisma.class_postsWhereInput {
    return user.role === 'learner' ? { learner_id: user.userId } : {
      status: 'open', moderation_status: 'approved',
      OR: [{ expires_at: null }, { expires_at: { gt: new Date() } }],
      users_class_posts_learner_idTousers: { role: 'learner', status: 'active' },
      class_listing_prices: { isNot: null },
    };
  }

  private present(row: Listing, user: AuthPrincipal) {
    const { class_listing_prices: price, tutoring_requests: requests, address_id: _addressId, learner_id: _learnerId, ...listing } = row;
    if (!price || price.fee_per_session_minor <= 0n || price.currency !== 'VND') {
      throw new ServiceUnavailableException('Class tuition unavailable');
    }
    const hasBoundHistory = row.status === 'matched' || row.status === 'closed';
    const request = user.role === 'learner' && hasBoundHistory
      ? requests?.find(item => item.learner_id === user.userId)
      : undefined;
    return { ...listing, request_id: request?.id ?? null, feePerSessionMinor: price.fee_per_session_minor.toString(), currency: price.currency };
  }

  async list(user: AuthPrincipal, query: ClassSearchQueryDto) {
    const min = query.minFee === undefined ? undefined : BigInt(query.minFee);
    const max = query.maxFee === undefined ? undefined : BigInt(query.maxFee);
    if ((min !== undefined && min > 9223372036854775807n) || (max !== undefined && max > 9223372036854775807n) || (min !== undefined && max !== undefined && min > max)) throw new BadRequestException('Invalid fee range');
    const q = query.q?.trim();
    const filters: Prisma.class_postsWhereInput = {
      ...(q ? { OR: [{ title: { contains: q, mode: 'insensitive' } }, { learning_goal: { contains: q, mode: 'insensitive' } }, { disciplines: { name: { contains: q, mode: 'insensitive' } } }, { class_post_education_levels: { some: { education_levels: { name: { contains: q, mode: 'insensitive' } } } } }] } : {}),
      ...(query.disciplineIds ? { discipline_id: { in: query.disciplineIds } } : {}),
      ...(query.educationLevelIds ? { class_post_education_levels: { some: { education_level_id: { in: query.educationLevelIds } } } } : {}),
      ...(query.format ? { format: query.format } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(min !== undefined || max !== undefined ? { class_listing_prices: { is: { fee_per_session_minor: { ...(min !== undefined ? { gte: min } : {}), ...(max !== undefined ? { lte: max } : {}) } } } } : {}),
    };
    const scoped = user.role === 'tutor' && distanceSearch(query);
    const anchor = user.role === 'tutor' && query.format !== 'online' ? await this.distances.anchor(user.userId, 'tutor') : null;
    if (scoped && query.maxDistanceKm !== undefined) {
      const inArea: Prisma.class_postsWhereInput = anchor ? { user_addresses: { is: geoBounds(anchor, query.maxDistanceKm) } } : { id: { in: [] } };
      filters.AND = query.format === 'in_person' ? [inArea] : [{ OR: [{ format: 'online' }, inArea] }];
    }
    const read = await this.prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${user.userId},true)`;
      const rows = await tx.class_posts.findMany({
        where: { AND: [this.scope(user), filters, ...(query.statuses ? [{ status: { in: query.statuses } }] : [])], created_at: dateRange(query) },
        select: participantSelection(user), orderBy: [...(query.sort === 'price_desc' ? [{ class_listing_prices: { fee_per_session_minor: 'desc' as const } }] : []), { created_at: query.order }, { id: query.order }], ...(scoped ? { skip: 0, take: 201 } : pagination(query)),
      });
      if (scoped) this.distances.assertBound(rows.length);
      const schedules = rows.length ? await tx.$queryRaw<Array<{ id: string; schedule: unknown }>>`SELECT x.id,tnm_private.class_post_schedule_public(x.id::uuid) AS schedule FROM jsonb_array_elements_text(${JSON.stringify(rows.map(row => row.id))}::jsonb) AS x(id)` : [];
      const byId = new Map(schedules.map(row => [row.id, row.schedule]));
      const activeApplications = user.role === 'tutor' && rows.length
        ? await tx.class_applications.findMany({
            where: {
              class_post_id: { in: rows.map(row => row.id) },
              tutor_profiles: { user_id: user.userId },
              status: { in: ['submitted', 'selected'] },
            },
            select: { class_post_id: true },
          })
        : [];
      return { rows, schedules: byId, appliedClassIds: new Set(activeApplications.map(row => row.class_post_id)) };
    }, classReadBudget);
    if (user.role !== 'tutor') return pageResult(read.rows.map(row => ({ ...this.present(row, user), schedule: read.schedules.get(row.id) ?? null })), query);
    // HERE requests run after the short read transaction releases its connection.
    const estimates = await this.distances.classes(anchor, read.rows.filter(row => row.format === 'in_person'));
    const result = read.rows.map(row => ({ ...this.present(row, user), schedule: read.schedules.get(row.id) ?? null,
      viewerHasActiveApplication: read.appliedClassIds.has(row.id),
      ...(row.format === 'online' ? this.distances.missing(true) : estimates.get(row.id) || this.distances.missing()) }));
    return scoped ? this.distances.finish(result, query, row => row.format === 'online') : pageResult(result, query);
  }

  async detail(user: AuthPrincipal, id: string) {
    return this.prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${user.userId},true)`;
      const row = await tx.class_posts.findFirst({ where: { ...this.scope(user), id }, select: participantSelection(user) });
      if (!row) throw new NotFoundException('Class not found');
      const result = this.present(row, user);
      const [proposal] = await tx.$queryRaw<Array<{ schedule: unknown; publicRevision: string; editRevision: string | null;
        ownerDeclaration?: { studentDeclaration: unknown; registrantName: string } | null }>>`
        SELECT tnm_private.class_post_schedule_public(c.id) AS schedule,
          c.public_content_revision::text AS "publicRevision",
          CASE WHEN ${user.role === 'learner'}::boolean AND c.learner_id=${user.userId}::uuid
            THEN ((extract(epoch FROM c.updated_at)*1000000)::bigint)::text
            ELSE NULL END AS "editRevision",
          CASE WHEN ${user.role === 'learner'}::boolean
            THEN tnm_private.class_post_student_declaration_for_owner(${user.userId}::uuid,c.id)
            ELSE NULL END AS "ownerDeclaration"
        FROM public.class_posts c WHERE c.id=${id}::uuid`;
      if (!proposal) throw new NotFoundException('Class not found');
      return { ...result, ...proposal.ownerDeclaration, schedule: proposal.schedule ?? null,
        publicRevision: proposal.publicRevision, ...(proposal.editRevision ? { editRevision: proposal.editRevision } : {}), availabilityWarnings: [] };
    }, { ...classReadBudget, isolationLevel: 'RepeatableRead' });
  }

  async applications(user: AuthPrincipal, query: ApplicationListQueryDto, classId?: string) {
    const tutorScope = { tutor_profiles: { user_id: user.userId } };
    if (classId) {
      const owned = user.role === 'learner'
        ? await this.prisma.class_posts.findFirst({
            where: { id: classId, learner_id: user.userId }, select: { id: true },
          })
        : await this.prisma.class_applications.findFirst({
            where: { class_post_id: classId, ...tutorScope }, select: { id: true },
          });
      if (!owned) throw new NotFoundException('Class not found');
    }
    const rows = await this.prisma.class_applications.findMany({
      where: {
        ...(classId ? { class_post_id: classId } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(user.role === 'learner'
          ? { class_posts_class_applications_class_post_idToclass_posts: { learner_id: user.userId } }
          : tutorScope),
        created_at: dateRange(query),
      },
      select: {
        id: true, class_post_id: true, tutor_id: true, offering_id: true, cover_note: true,
        status: true, submitted_at: true, selected_at: true, withdrawn_at: true,
        proposed_fee_minor: true, currency: true,
        class_posts_class_applications_class_post_idToclass_posts: { select: selection },
        tutor_profiles: { select: { public_slug: true, university: true, major: true, experience_months: true,
          users_tutor_profiles_user_idTousers: { select: { display_name: true } } } },
      }, orderBy: [{ created_at: query.order }, { id: query.order }], ...pagination(query),
    });
    return pageResult(rows.map(({ class_posts_class_applications_class_post_idToclass_posts: post, ...row }) => ({ ...row, classPost: post.class_listing_prices ? this.present(post, user) : null, proposed_fee_minor: row.proposed_fee_minor.toString() })), query);
  }

  async ownOfferings(userId: string, query: OfferingListQueryDto) {
    const rows = await this.prisma.tutor_offerings.findMany({
      where: { tutor_profiles: { user_id: userId }, created_at: dateRange(query), ...(query.status ? { status: query.status } : {}),
        ...(query.q?.trim() ? { OR: [{ title: { contains: query.q.trim(), mode: 'insensitive' } }, { description: { contains: query.q.trim(), mode: 'insensitive' } }] } : {}) },
      select: { id: true, title: true, description: true, discipline_id: true, session_minutes: true,
        status: true, created_at: true, updated_at: true,
        disciplines: { select: { name: true } },
        tutor_offering_education_levels: { select: { education_level_id: true, education_levels: { select: { name: true } } } },
        tutor_offering_formats: { select: { format: true } },
        class_listing_prices: { select: { fee_per_session_minor: true, currency: true } } },
      orderBy: [{ created_at: query.order }, { id: query.order }], ...pagination(query),
    });
    return pageResult(rows.map(({ class_listing_prices: price, ...row }) => ({
      ...row, feePerSessionMinor: price?.fee_per_session_minor.toString() ?? null, currency: price?.currency ?? null,
    })), query);
  }
}
