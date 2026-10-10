import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { dateRange, pagination, pageResult } from '../common/read-api.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { RequestsQueryDto } from './requests-query.dto.js';

const requestSelect = {
  id: true, learner_id: true, tutor_id: true, discipline_id: true, offering_id: true,
  goal: true, source_type: true, fee_per_session_minor: true, currency: true, status: true,
  created_at: true, updated_at: true, accepted_at: true, rejected_at: true, cancelled_at: true,
  disciplines: { select: { name: true } },
  users: { select: { display_name: true } },
  tutor_profiles: { select: { users_tutor_profiles_user_idTousers: { select: { display_name: true } } } },
  request_schedule_slots: { select: { id: true, starts_at: true, ends_at: true, status: true },
    orderBy: [{ starts_at: 'asc' }, { id: 'asc' }] },
  request_subjects: { select: { subject_id: true, subjects: { select: { name: true } } } },
  request_levels: { select: { education_level_id: true, education_levels: { select: { name: true } } } },
  request_formats: { select: { format: true } },
} satisfies Prisma.tutoring_requestsSelect;

type SelectedRequest = Prisma.tutoring_requestsGetPayload<{ select: typeof requestSelect }>;
const present = (row: SelectedRequest) => ({ ...row, fee_per_session_minor: row.fee_per_session_minor.toString() });

export function participantScope(user: AuthPrincipal): Prisma.tutoring_requestsWhereInput {
  if (user.role === 'learner') return { learner_id: user.userId };
  if (user.role === 'tutor') return { tutor_profiles: { is: { user_id: user.userId } } };
  throw new ForbiddenException('Participant access required');
}

@Injectable()
export class RequestsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(user: AuthPrincipal, query: RequestsQueryDto) {
    const rows = await this.prisma.tutoring_requests.findMany({
      where: { ...participantScope(user), ...(query.status ? { status: query.status } : {}), created_at: dateRange(query) },
      select: requestSelect, orderBy: [{ [query.sort]: query.order }, { id: query.order }], ...pagination(query),
    });
    return pageResult(rows.map(present), query);
  }

  async detail(user: AuthPrincipal, id: string) {
    const row = await this.prisma.tutoring_requests.findFirst({
      where: { id, ...participantScope(user) }, select: requestSelect,
    });
    if (!row) throw new NotFoundException('Request not found');
    return present(row);
  }
}
