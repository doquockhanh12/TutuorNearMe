import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { dateRange, pagination, pageResult } from '../common/read-api.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { LessonsQueryDto } from './lessons-query.dto.js';

const lessonSelect = {
  id: true, request_id: true, tutor_id: true, learner_id: true, discipline_id: true,
  subject_id: true, education_level_id: true, learning_title_snapshot: true,
  starts_at: true, ends_at: true, format: true, address_snapshot: true, meeting_url: true,
  fee_per_session_minor: true, currency: true, status: true, completed_at: true,
  created_at: true, updated_at: true,
  users: { select: { display_name: true } },
  tutor_profiles: { select: { users_tutor_profiles_user_idTousers: { select: { display_name: true } } } },
  disciplines: { select: { name: true } }, subjects: { select: { name: true } },
  education_levels: { select: { name: true } },
  // Tutor-private notes/material object keys have no approved disclosure policy.
} satisfies Prisma.lessonsSelect;

type SelectedLesson = Prisma.lessonsGetPayload<{ select: typeof lessonSelect }>;
const present = (row: SelectedLesson) => ({ ...row, fee_per_session_minor: row.fee_per_session_minor.toString() });

function scope(user: AuthPrincipal): Prisma.lessonsWhereInput {
  if (user.role === 'learner') return { learner_id: user.userId };
  if (user.role === 'tutor') return { tutor_profiles: { is: { user_id: user.userId } } };
  throw new ForbiddenException('Participant access required');
}

@Injectable()
export class LessonsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(user: AuthPrincipal, query: LessonsQueryDto) {
    const rows = await this.prisma.lessons.findMany({
      where: { ...scope(user), ...(query.status ? { status: query.status } : {}), starts_at: dateRange(query) },
      select: lessonSelect, orderBy: [{ [query.sort]: query.order }, { id: query.order }], ...pagination(query),
    });
    return pageResult(rows.map(present), query);
  }

  async detail(user: AuthPrincipal, id: string) {
    const row = await this.prisma.lessons.findFirst({ where: { id, ...scope(user) }, select: lessonSelect });
    if (!row) throw new NotFoundException('Lesson not found');
    return present(row);
  }
}
