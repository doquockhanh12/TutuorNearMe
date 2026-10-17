import { BadRequestException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { ClassSearchQueryDto } from './dto/class-search-query.dto.js';
import type { ApplicationListQueryDto, OfferingListQueryDto } from './dto/owned-list-query.dto.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { dateRange, PageQueryDto, pagination, pageResult } from '../common/read-api.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

const selection = {
  id: true, title: true, learning_goal: true, discipline_id: true, format: true,
  session_minutes: true, status: true, moderation_status: true, created_at: true, expires_at: true,
  disciplines: { select: { name: true } },
  class_post_education_levels: { select: { education_level_id: true, education_levels: { select: { name: true } } } },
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
  constructor(private readonly prisma: PrismaService) {}

  private scope(user: AuthPrincipal): Prisma.class_postsWhereInput {
    return user.role === 'learner' ? { learner_id: user.userId } : {
      status: 'open', moderation_status: 'approved',
      OR: [{ expires_at: null }, { expires_at: { gt: new Date() } }],
      users_class_posts_learner_idTousers: { role: 'learner', status: 'active' },
      class_listing_prices: { isNot: null },
    };
  }

  private present(row: Listing, user: AuthPrincipal) {
    const { class_listing_prices: price, tutoring_requests: requests, ...listing } = row;
    if (!price || price.fee_per_session_minor <= 0n || price.currency !== 'VND') {
      throw new ServiceUnavailableException('Class tuition unavailable');
    }
    const request = user.role === 'learner' && row.status === 'matched' ? requests?.find(item => item.learner_id === user.userId) : undefined;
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
    const rows = await this.prisma.class_posts.findMany({
      where: { AND: [this.scope(user), filters, ...(query.statuses ? [{ status: { in: query.statuses } }] : [])], created_at: dateRange(query) },
      select: participantSelection(user), orderBy: [...(query.sort === 'price_desc' ? [{ class_listing_prices: { fee_per_session_minor: 'desc' as const } }] : []), { created_at: query.order }, { id: query.order }], ...pagination(query),
    });
    return pageResult(rows.map(row => this.present(row, user)), query);
  }

  async detail(user: AuthPrincipal, id: string) {
    const row = await this.prisma.class_posts.findFirst({ where: { ...this.scope(user), id }, select: participantSelection(user) });
    if (!row) throw new NotFoundException('Class not found');
    const result = this.present(row, user);
    if (user.role !== 'tutor') return result;
    const tutor = await this.prisma.tutor_profiles.findUnique({ where: { user_id: user.userId }, select: { id: true } });
    const slots = tutor ? await this.prisma.tutor_availability_slots.findMany({
      where: { tutor_id: tutor.id, status: 'available', OR: row.class_post_schedule_slots.map(slot => ({
        starts_at: { lt: slot.ends_at }, ends_at: { gt: slot.starts_at },
      })) }, select: { id: true, starts_at: true, ends_at: true }, orderBy: { starts_at: 'asc' },
    }) : [];
    return { ...result, availabilityWarnings: slots.map(slot => ({ slotId: slot.id,
      startsAt: slot.starts_at.toISOString(), endsAt: slot.ends_at.toISOString(), code: 'ENTIRE_AVAILABILITY_SLOT_INVALIDATED',
      message: 'Acceptance invalidates this entire free slot; remaining time is not reopened automatically.' })) };
  }

  async applications(user: AuthPrincipal, query: ApplicationListQueryDto, classId?: string) {
    if (classId && user.role === 'learner' && !await this.prisma.class_posts.findFirst({
      where: { id: classId, learner_id: user.userId }, select: { id: true },
    })) throw new NotFoundException('Class not found');
    const rows = await this.prisma.class_applications.findMany({
      where: {
        ...(classId ? { class_post_id: classId } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(user.role === 'learner'
          ? { class_posts_class_applications_class_post_idToclass_posts: { learner_id: user.userId } }
          : { tutor_profiles: { user_id: user.userId } }),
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
