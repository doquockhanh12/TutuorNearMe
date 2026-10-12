import { Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { dateRange, PageQueryDto, pagination, pageResult } from '../common/read-api.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

const selection = {
  id: true, title: true, learning_goal: true, discipline_id: true, format: true,
  session_minutes: true, status: true, moderation_status: true, created_at: true, expires_at: true,
  class_listing_prices: { select: { fee_per_session_minor: true, currency: true } },
  class_post_schedule_slots: { select: { starts_at: true, ends_at: true }, orderBy: { starts_at: 'asc' } },
} satisfies Prisma.class_postsSelect;
type Listing = Prisma.class_postsGetPayload<{ select: typeof selection }>;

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

  private present(row: Listing) {
    const { class_listing_prices: price, ...listing } = row;
    if (!price || price.fee_per_session_minor <= 0n || price.currency !== 'VND') {
      throw new ServiceUnavailableException('Class tuition unavailable');
    }
    return { ...listing, feePerSessionMinor: price.fee_per_session_minor.toString(), currency: price.currency };
  }

  async list(user: AuthPrincipal, query: PageQueryDto) {
    const rows = await this.prisma.class_posts.findMany({
      where: { ...this.scope(user), created_at: dateRange(query) },
      select: selection, orderBy: [{ created_at: query.order }, { id: query.order }], ...pagination(query),
    });
    return pageResult(rows.map(row => this.present(row)), query);
  }

  async detail(user: AuthPrincipal, id: string) {
    const row = await this.prisma.class_posts.findFirst({ where: { ...this.scope(user), id }, select: selection });
    if (!row) throw new NotFoundException('Class not found');
    return this.present(row);
  }
}
