import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { dateRange, pagination, pageResult } from '../common/read-api.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { LessonsQueryDto } from './lessons-query.dto.js';
import { UpdateLessonNotesDto } from './lesson-mutations.dto.js';
import { lockActiveActor } from '../common/active-actor.js';
import { lockVerifiedUser } from '../authorization/identity-verification.policy.js';
import { withMutationReceipt } from '../common/mutation-receipt.js';

const lessonSelect = {
  id: true, request_id: true, tutor_id: true, learner_id: true, discipline_id: true,
  subject_id: true, education_level_id: true, education_level_ids_snapshot: true, learning_title_snapshot: true,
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

  private async ownedTutorLesson(tx: Prisma.TransactionClient, actor: AuthPrincipal, id: string, lock = false) {
    if (actor.role !== 'tutor') throw new ForbiddenException('Tutor participant required');
    if (lock) await tx.$queryRaw`SELECT id FROM public.tutor_profiles WHERE user_id=${actor.userId}::uuid FOR UPDATE`;
    const rows=lock ? await tx.$queryRaw<Array<{id:string;status:string;ends_at:Date}>>`
      SELECT l.id,l.status,l.ends_at FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
      WHERE l.id=${id}::uuid AND t.user_id=${actor.userId}::uuid FOR UPDATE OF l`
      : await tx.$queryRaw<Array<{id:string;status:string;ends_at:Date}>>`
      SELECT l.id,l.status,l.ends_at FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
      WHERE l.id=${id}::uuid AND t.user_id=${actor.userId}::uuid`;
    if (!rows[0]) throw new NotFoundException('Lesson not found');
    return rows[0];
  }

  async notes(actor: AuthPrincipal, id: string) {
    return this.prisma.$transaction(async tx=>{
      await lockActiveActor(tx,actor);
      await this.ownedTutorLesson(tx,actor,id);
      const rows=await tx.$queryRaw<Array<{tutor_notes:string|null;note_revision:bigint;updated_at:Date}>>`
        SELECT tutor_notes,note_revision,updated_at FROM public.lesson_learning_records WHERE lesson_id=${id}::uuid`;
      return {lessonId:id,privateNote:rows[0]?.tutor_notes ?? '',revision:rows[0]?.note_revision.toString() ?? '0',
        updatedAt:rows[0]?.updated_at.toISOString() ?? null};
    });
  }

  async updateNotes(actor: AuthPrincipal, id: string, input: UpdateLessonNotesDto) {
    if (actor.role !== 'tutor') throw new ForbiddenException('Tutor participant required');
    if (!/^(?:0|[1-9]\d{0,18})$/.test(input.expectedRevision) || BigInt(input.expectedRevision)>=9223372036854775807n) {
      throw new BadRequestException('Note revision is outside its supported range');
    }
    return this.prisma.$transaction(async tx=>{
      const authorize=async()=>{
        await lockVerifiedUser(tx,actor.userId,'tutor');
        await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor.userId},true)`;
        await this.ownedTutorLesson(tx,actor,id,true);
      };
      const receiptInput={operationId:input.operationId,lessonId:id,privateNote:input.privateNote,expectedRevision:input.expectedRevision};
      return withMutationReceipt(tx,{userId:actor.userId,kind:'lesson_note',input:receiptInput},authorize,async()=>{
        await authorize();
        const existing=await tx.$queryRaw<Array<{note_revision:bigint}>>`
          SELECT note_revision FROM public.lesson_learning_records WHERE lesson_id=${id}::uuid`;
        if ((existing[0]?.note_revision ?? 0n)!==BigInt(input.expectedRevision)) throw new ConflictException('Note revision changed');
        const rows=existing[0] ? await tx.$queryRaw<Array<{note_revision:bigint;updated_at:Date}>>`
          UPDATE public.lesson_learning_records SET tutor_notes=${input.privateNote},updated_by=${actor.userId}::uuid,
            note_revision=note_revision+1,updated_at=clock_timestamp() WHERE lesson_id=${id}::uuid
          RETURNING note_revision,updated_at`
          : await tx.$queryRaw<Array<{note_revision:bigint;updated_at:Date}>>`
          INSERT INTO public.lesson_learning_records(lesson_id,tutor_notes,updated_by,note_revision)
          VALUES(${id}::uuid,${input.privateNote},${actor.userId}::uuid,1) RETURNING note_revision,updated_at`;
        if (!rows[0]) throw new ConflictException('Note was not updated');
        // Private note contents never enter the generic mutation receipt response.
        return {lessonId:id,revision:rows[0].note_revision.toString(),updatedAt:rows[0].updated_at.toISOString()};
      });
    },{maxWait:5000,timeout:15000});
  }

  async list(user: AuthPrincipal, query: LessonsQueryDto) {
    if (query.summary && user.role !== 'tutor') throw new ForbiddenException('Tutor income summary required');
    const q = query.q?.trim();
    const rows = await this.prisma.lessons.findMany({
      where: { ...scope(user), ...(query.status ? { status: query.status } : {}), starts_at: dateRange(query),
        ...(query.requestId ? { request_id: query.requestId } : {}),
        AND: [ ...(query.statuses ? [{ status: { in: query.statuses } }] : []), ...(query.relationshipId ? [{ OR: [{ id: query.relationshipId }, { request_id: query.relationshipId }] }] : []),
          ...(q ? [{ OR: [{ learning_title_snapshot: { contains: q, mode: 'insensitive' as const } }, { users: { display_name: { contains: q, mode: 'insensitive' as const } } }, { disciplines: { name: { contains: q, mode: 'insensitive' as const } } }] }] : []) ] },
      select: lessonSelect, orderBy: [{ [query.sort]: query.order }, { id: query.order }], ...pagination(query),
    });
    return { ...pageResult(rows.map(present), query), ...(query.summary ? { summary: await this.income(user.userId) } : {}) };
  }

  private async income(userId: string) {
    const groups = await this.prisma.$queryRaw<Array<{ key: string; subject: string | null; total: string; count: number }>>`
      SELECT to_char(l.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh','YYYY-MM') AS key,
        coalesce(d.name,s.name,l.learning_title_snapshot) AS subject,sum(l.fee_per_session_minor)::text AS total,count(*)::int AS count
      FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
      LEFT JOIN public.disciplines d ON d.id=l.discipline_id LEFT JOIN public.subjects s ON s.id=l.subject_id
      WHERE t.user_id=${userId}::uuid AND l.status='completed'
        AND l.starts_at >= (date_trunc('month',now() AT TIME ZONE 'Asia/Ho_Chi_Minh')-interval '5 months') AT TIME ZONE 'Asia/Ho_Chi_Minh'
        AND l.starts_at < (date_trunc('month',now() AT TIME ZONE 'Asia/Ho_Chi_Minh')+interval '1 month') AT TIME ZONE 'Asia/Ho_Chi_Minh'
      GROUP BY key,coalesce(d.name,s.name,l.learning_title_snapshot) ORDER BY key,subject`;
    const clock = await this.prisma.$queryRaw<Array<{ month: string; activeLessons: number; completedLessons: number; eligibleLessons: number; pendingCount: number }>>`
      SELECT to_char(now() AT TIME ZONE 'Asia/Ho_Chi_Minh','YYYY-MM') AS month,
        count(*) FILTER(WHERE l.status NOT IN ('completed','cancelled'))::int AS "activeLessons",
        count(*) FILTER(WHERE l.status='completed')::int AS "completedLessons",
        count(*) FILTER(WHERE l.status<>'cancelled')::int AS "eligibleLessons",
        (SELECT count(*)::int FROM public.tutoring_requests r JOIN public.tutor_profiles tr ON tr.id=r.tutor_id
          WHERE tr.user_id=${userId}::uuid AND r.status='pending') AS "pendingCount"
      FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id WHERE t.user_id=${userId}::uuid`;
    const anchor = new Date(`${clock[0].month}-01T00:00:00Z`);
    const months = Array.from({ length: 6 }, (_, index) => {
      const date = new Date(anchor); date.setUTCMonth(date.getUTCMonth() - 5 + index);
      const key = date.toISOString().slice(0, 7), bySubject = groups.filter(row => row.key === key)
        .map(row => ({ subject: row.subject, total: row.total, lessonCount: row.count }))
        .sort((a,b) => BigInt(a.total) === BigInt(b.total) ? String(a.subject).localeCompare(String(b.subject)) : BigInt(a.total) > BigInt(b.total) ? -1 : 1);
      return { key, month: date.getUTCMonth()+1, year: date.getUTCFullYear(), total: bySubject.reduce((sum,row)=>sum+BigInt(row.total),0n).toString(),
        lessonCount: bySubject.reduce((sum,row)=>sum+row.lessonCount,0), bySubject, topSubject: bySubject[0] ?? null };
    });
    const { month: _month, ...stats } = clock[0];
    return { months, currentMonth: months[5], stats: { ...stats, completionRate: stats.eligibleLessons ? Math.round(stats.completedLessons/stats.eligibleLessons*100) : null } };
  }

  async detail(user: AuthPrincipal, id: string) {
    const row = await this.prisma.lessons.findFirst({ where: { id, ...scope(user) }, select: lessonSelect });
    if (!row) throw new NotFoundException('Lesson not found');
    return present(row);
  }
}
