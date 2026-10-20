import { ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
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
  request_schedule_slots: { select: { id: true, starts_at: true, ends_at: true, status: true,
    tutor_availability_slots: { select: { id: true, starts_at: true, ends_at: true } },
    offer_session_slots: { select: { tutor_availability_slots: { select: { id: true, starts_at: true, ends_at: true } } } } },
    orderBy: [{ starts_at: 'asc' }, { id: 'asc' }] },
  request_subjects: { select: { subject_id: true, subjects: { select: { name: true } } } },
  request_levels: { select: { education_level_id: true, education_levels: { select: { name: true } } } },
  request_formats: { select: { format: true } },
  lessons_lessons_request_idTotutoring_requests: { where: { status: { not: 'cancelled' } }, select: { status: true } },
} satisfies Prisma.tutoring_requestsSelect;

type SelectedRequest = Prisma.tutoring_requestsGetPayload<{ select: typeof requestSelect }>;
function present(row: SelectedRequest, user: AuthPrincipal) {
  const { lessons_lessons_request_idTotutoring_requests: lessons, ...publicRow } = row;
  const completed = row.status === 'accepted' && Array.isArray(lessons) && lessons.length > 0 && lessons.every(lesson => lesson.status === 'completed');
  const availabilityWarnings = row.request_schedule_slots.flatMap(slot => {
    const original = slot.tutor_availability_slots ?? slot.offer_session_slots?.tutor_availability_slots;
    return user.role === 'tutor' && row.status === 'pending' && original ? [{ slotId: original.id,
      startsAt: original.starts_at.toISOString(), endsAt: original.ends_at.toISOString(),
      lessonStartsAt: slot.starts_at.toISOString(), lessonEndsAt: slot.ends_at.toISOString(),
      code: 'ENTIRE_AVAILABILITY_SLOT_INVALIDATED',
      message: 'Acceptance invalidates this entire free slot; remaining time is not reopened automatically.' }] : [];
  });
  return { ...publicRow, completed, fee_per_session_minor: row.fee_per_session_minor.toString(),
    request_schedule_slots: row.request_schedule_slots.map(({ tutor_availability_slots: _free, offer_session_slots: _offer, ...slot }) => slot),
    ...(user.role === 'tutor' ? { availabilityWarnings } : {}) };
}

export function participantScope(user: AuthPrincipal): Prisma.tutoring_requestsWhereInput {
  if (user.role === 'learner') return { learner_id: user.userId };
  if (user.role === 'tutor') return { tutor_profiles: { is: { user_id: user.userId } } };
  throw new ForbiddenException('Participant access required');
}

@Injectable()
export class RequestsService {
  constructor(private readonly prisma: PrismaService) {}

  private async funding(tx: Prisma.TransactionClient, user: AuthPrincipal, rows: SelectedRequest[]) {
    if(!rows.length)return [];
    const summaries=await tx.$queryRaw<Array<{id:string;funding:object}>>`
      SELECT id,tnm_private.request_tuition_summary(id) AS funding
      FROM public.tutoring_requests WHERE id=ANY(${rows.map(row=>row.id)}::uuid[])`
      .catch(error=>{throw new ServiceUnavailableException({code:'PAYMENT_DATABASE_CAPABILITY_UNAVAILABLE',message:'Request funding state unavailable'},{cause:error});});
    const byId=new Map(summaries.map(row=>[row.id,row.funding]));
    return rows.map(row=>{
      const funding=byId.get(row.id);
      if(!funding)throw new ServiceUnavailableException('Request funding state unavailable');
      return {...present(row,user),funding};
    });
  }

  async list(user: AuthPrincipal, query: RequestsQueryDto) {
    const q = query.q?.trim().replace(/[\\%_]/g, value => '\\' + value);
    const completed: Prisma.tutoring_requestsWhereInput = { status: 'accepted',
      lessons_lessons_request_idTotutoring_requests: {
        some: { status: { not: 'cancelled' } }, none: { status: { notIn: ['completed', 'cancelled'] } },
      },
    };
    return this.prisma.$transaction(async tx=>{
    await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${user.userId},true)`;
    const rows = await tx.tutoring_requests.findMany({
      where: { ...participantScope(user), ...(query.status ? { status: query.status } : {}), created_at: dateRange(query),
        AND: [
          ...(q ? [{ OR: [
            { goal: { contains: q, mode: 'insensitive' as const } },
            { disciplines: { name: { contains: q, mode: 'insensitive' as const } } },
            { users: { display_name: { contains: q, mode: 'insensitive' as const } } },
            { tutor_profiles: { users_tutor_profiles_user_idTousers: { display_name: { contains: q, mode: 'insensitive' as const } } } },
          ] }] : []),
          ...(query.completion === 'completed' ? [completed] : query.completion === 'incomplete' ? [{ NOT: completed }] : []),
        ],
      },
      select: requestSelect, orderBy: [{ [query.sort]: query.order }, { id: query.order }], ...pagination(query),
    });
    return pageResult(await this.funding(tx,user,rows), query);
    },{isolationLevel:'RepeatableRead',maxWait:5000,timeout:15000});
  }

  async detail(user: AuthPrincipal, id: string) {
    return this.prisma.$transaction(async tx=>{
    await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${user.userId},true)`;
    const row = await tx.tutoring_requests.findFirst({
      where: { id, ...participantScope(user) }, select: requestSelect,
    });
    if (!row) throw new NotFoundException('Request not found');
    return (await this.funding(tx,user,[row]))[0];
    },{isolationLevel:'RepeatableRead',maxWait:5000,timeout:15000});
  }
}
