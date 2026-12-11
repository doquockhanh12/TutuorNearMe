import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { dateRange, pagination, pageResult } from '../common/read-api.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { LessonsQueryDto } from './lessons-query.dto.js';
import { UpdateLessonMeetingUrlDto, UpdateLessonNotesDto } from './lesson-mutations.dto.js';
import { lockActiveActor } from '../common/active-actor.js';
import { lockVerifiedUser } from '../authorization/identity-verification.policy.js';
import { withMutationReceipt } from '../common/mutation-receipt.js';
import { databaseErrorCode } from '../common/database-error.js';
import { calculateClassCloseout, type CloseoutLesson } from '../payments/class-closeout.js';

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
type TutorCloseoutFacts = {
  request_id: string;
  expected_count: number;
  reserved_hundredths: string;
  platform_fee_bps: number;
  chargeable_termination_role: 'learner' | 'tutor' | null;
  lessons: Array<Omit<CloseoutLesson, 'feeHundredths'> & { feeHundredths: string }>;
};
type LessonStatus = { id: string; status: string; outcome: 'completed' | 'not_completed' | null;
  outcome_at: Date | null; completed_at: Date | null; join_allowed: boolean };
const present = (row: SelectedLesson, status: LessonStatus, user: AuthPrincipal) => ({
  ...row,
  status: status.status,
  completed_at: status.completed_at,
  teachingOutcome: status.outcome ? { outcome: status.outcome, recordedAt: status.outcome_at } : null,
  meeting_url: status.join_allowed && user.role === 'learner' && row.format === 'online'
    && ['scheduled', 'in_progress'].includes(status.status) ? row.meeting_url : null,
  fee_per_session_minor: row.fee_per_session_minor.toString(),
});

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
        return this.ownedTutorLesson(tx,actor,id,true);
      };
      const receiptInput={operationId:input.operationId,lessonId:id,privateNote:input.privateNote,expectedRevision:input.expectedRevision};
      return withMutationReceipt(tx,{userId:actor.userId,kind:'lesson_note',input:receiptInput},async()=>{await authorize();},async()=>{
        const lesson=await authorize();
        if (lesson.status==='cancelled') {
          throw new ConflictException({ code:'LESSON_CANCELLED', message:'A cancelled lesson does not accept note changes' });
        }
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

  async updateMeetingUrl(actor: AuthPrincipal, id: string, input: UpdateLessonMeetingUrlDto) {
    if (actor.role !== 'tutor') throw new ForbiddenException('Tutor participant required');
    let url: URL;
    try {
      url = new URL(input.meetingUrl);
      if (!/^https?:\/\//.test(input.meetingUrl) || /[\s\\]/u.test(input.meetingUrl) || url.username || url.password) {
        throw new Error('Invalid meeting URL');
      }
    } catch {
      throw new BadRequestException('Use an external HTTP or HTTPS meeting URL');
    }
    try {
      return await this.prisma.$transaction(async tx => {
        const authorize = async () => {
          await lockVerifiedUser(tx, actor.userId, 'tutor');
          await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor.userId},true)`;
          await this.ownedTutorLesson(tx, actor, id, true);
        };
        const receiptInput = { lessonId: id, action: 'meeting-url', operationId: input.operationId, meetingUrl: url.href };
        return withMutationReceipt(tx, { userId: actor.userId, kind: 'lesson.workflow', input: receiptInput },
        authorize, async () => {
          await authorize();
          const [result] = await tx.$queryRaw<Array<{ updated_at: Date }>>`
            SELECT tnm_private.set_online_lesson_meeting_url(${actor.userId}::uuid,${id}::uuid,${url.href}) AS updated_at`;
          return { lessonId: id, updatedAt: result.updated_at.toISOString() };
        });
      }, { maxWait: 5000, timeout: 15000 });
    } catch (error) {
      const code = databaseErrorCode(error);
      if (code === 'ML004') throw new NotFoundException('Lesson not found');
      if (code === 'ML009') throw new ConflictException('Lesson does not accept a meeting link');
      if (code === '22023') throw new BadRequestException('Use an external HTTP or HTTPS meeting URL');
      if (code === '42501') throw new ForbiddenException('Tutor participant required');
      throw error;
    }
  }

  async list(user: AuthPrincipal, query: LessonsQueryDto) {
    if (query.summary && user.role !== 'tutor') throw new ForbiddenException('Tutor income summary required');
    const participant = scope(user);
    const q = query.q?.trim();
    const range = dateRange(query);
    const { skip, take } = pagination(query);
    return this.prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${user.userId},true)`;
      const statuses = await tx.$queryRaw<LessonStatus[]>`
        SELECT effective.id,effective.status,effective.outcome,effective.outcome_at,effective.completed_at,
          tnm_private.lesson_join_allowed(${user.userId}::uuid,l.id) AS join_allowed
        FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
        LEFT JOIN public.users learner ON learner.id=l.learner_id
        LEFT JOIN public.disciplines d ON d.id=l.discipline_id
        JOIN LATERAL tnm_private.lesson_participant_status(${user.userId}::uuid,l.id) effective ON true
        WHERE (${user.role}='learner' AND l.learner_id=${user.userId}::uuid
          OR ${user.role}='tutor' AND t.user_id=${user.userId}::uuid)
          AND (${query.status??null}::text IS NULL OR effective.status=${query.status??null}::text)
          AND (${query.statuses??null}::text[] IS NULL OR effective.status=ANY(${query.statuses??null}::text[]))
          AND (${range?.gte??null}::timestamptz IS NULL OR l.starts_at>=${range?.gte??null}::timestamptz)
          AND (${range?.lte??null}::timestamptz IS NULL OR l.starts_at<=${range?.lte??null}::timestamptz)
          AND (${query.requestId??null}::uuid IS NULL OR l.request_id=${query.requestId??null}::uuid)
          AND (${query.relationshipId??null}::uuid IS NULL OR ${query.relationshipId??null}::uuid IN (l.id,l.request_id))
          AND (${q||null}::text IS NULL OR l.learning_title_snapshot ILIKE '%'||${q||null}||'%'
            OR learner.display_name ILIKE '%'||${q||null}||'%' OR d.name ILIKE '%'||${q||null}||'%')
        ORDER BY CASE WHEN ${query.order}='asc' THEN CASE WHEN ${query.sort}='created_at' THEN l.created_at ELSE l.starts_at END END ASC,
          CASE WHEN ${query.order}='desc' THEN CASE WHEN ${query.sort}='created_at' THEN l.created_at ELSE l.starts_at END END DESC,
          CASE WHEN ${query.order}='asc' THEN l.id END ASC,CASE WHEN ${query.order}='desc' THEN l.id END DESC
        LIMIT ${take} OFFSET ${skip}`;
      const rows = statuses.length ? await tx.lessons.findMany({
        where: { ...participant, id: { in: statuses.map(item => item.id) } }, select: lessonSelect,
      }) : [];
      const byId = new Map(rows.map(row => [row.id, row]));
      const page = pageResult(statuses.flatMap(status => {
        const row = byId.get(status.id);
        return row ? [present(row, status, user)] : [];
      }), query);
      return { ...page, ...(query.summary ? { summary: await this.income(tx,user.userId) } : {}) };
    }, { isolationLevel: 'RepeatableRead' });
  }

  private async expectedTeachingIncome(tx: Prisma.TransactionClient, userId: string, requestId: string | null = null) {
    const classes = await tx.$queryRaw<TutorCloseoutFacts[]>`
      SELECT * FROM tnm_private.tutor_class_closeout_facts(${userId}::uuid,${requestId}::uuid)`;
    if (!classes.length) return null;

    let total = 0n;
    try {
      for (const facts of classes) {
        const amount = calculateClassCloseout({
          requestId: facts.request_id,
          expectedCount: facts.expected_count,
          reservedHundredths: BigInt(facts.reserved_hundredths),
          platformFeeBps: facts.platform_fee_bps,
          chargeableTerminationBy: facts.chargeable_termination_role,
          lessons: facts.lessons.map(lesson => ({ ...lesson, feeHundredths: BigInt(lesson.feeHundredths) })),
        });
        total += amount.teachingIncome;
      }
    } catch (error) {
      if (error instanceof Error && error.message === 'CLASS_CLOSEOUT_RECONCILIATION_REQUIRED') return null;
      throw error;
    }
    return total.toString();
  }

  private async income(tx: Prisma.TransactionClient,userId: string) {
    const groups = await tx.$queryRaw<Array<{ key: string; subject: string | null; total: string; count: number }>>`
      SELECT to_char(l.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh','YYYY-MM') AS key,
        coalesce(d.name,s.name,l.learning_title_snapshot) AS subject,sum(l.fee_per_session_minor)::text AS total,count(*)::int AS count
      FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
      LEFT JOIN public.disciplines d ON d.id=l.discipline_id LEFT JOIN public.subjects s ON s.id=l.subject_id
      WHERE t.user_id=${userId}::uuid AND l.status='completed'
        AND l.starts_at >= (date_trunc('month',now() AT TIME ZONE 'Asia/Ho_Chi_Minh')-interval '5 months') AT TIME ZONE 'Asia/Ho_Chi_Minh'
        AND l.starts_at < (date_trunc('month',now() AT TIME ZONE 'Asia/Ho_Chi_Minh')+interval '1 month') AT TIME ZONE 'Asia/Ho_Chi_Minh'
      GROUP BY key,coalesce(d.name,s.name,l.learning_title_snapshot) ORDER BY key,subject`;
    const clock = await tx.$queryRaw<Array<{ month: string; activeLessons: number; completedLessons: number; eligibleLessons: number; pendingCount: number; ratingAverage: number | null }>>`
      SELECT to_char(now() AT TIME ZONE 'Asia/Ho_Chi_Minh','YYYY-MM') AS month,
        count(*) FILTER(WHERE effective.status NOT IN ('completed','cancelled'))::int AS "activeLessons",
        count(*) FILTER(WHERE effective.status='completed')::int AS "completedLessons",
        count(*) FILTER(WHERE NOT effective.physically_cancelled)::int AS "eligibleLessons",
        (SELECT count(*)::int FROM public.tutoring_requests r JOIN public.tutor_profiles tr ON tr.id=r.tutor_id
          WHERE tr.user_id=${userId}::uuid AND r.status='pending') AS "pendingCount",
        (SELECT round(avg(review.rating),2)::double precision
          FROM public.lesson_reviews review JOIN public.lessons rated ON rated.id=review.lesson_id
          JOIN public.tutor_profiles owner ON owner.id=rated.tutor_id
          JOIN LATERAL tnm_private.lesson_participant_status(${userId}::uuid,rated.id) lesson_status ON true
          WHERE owner.user_id=${userId}::uuid AND review.reviewee_id=${userId}::uuid AND review.reviewer_id=rated.learner_id
            AND review.direction='learner_to_tutor' AND review.moderation_status='approved' AND lesson_status.status='completed') AS "ratingAverage"
      FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
      JOIN LATERAL tnm_private.lesson_participant_status(${userId}::uuid,l.id) effective ON true
      WHERE t.user_id=${userId}::uuid`;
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
    const expectedTeachingIncomeHundredths = await this.expectedTeachingIncome(tx, userId);
    return { months, currentMonth: months[5], expectedTeachingIncomeHundredths,
      stats: { ...stats, completionRate: stats.eligibleLessons ? Math.round(stats.completedLessons/stats.eligibleLessons*100) : null } };
  }

  async detail(user: AuthPrincipal, id: string) {
    const participant = scope(user);
    return this.prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${user.userId},true)`;
      const row = await tx.lessons.findFirst({ where: { id, ...participant }, select: lessonSelect });
      if (!row) throw new NotFoundException('Lesson not found');
      const [status] = await tx.$queryRaw<LessonStatus[]>`
        SELECT id,status,outcome,outcome_at,completed_at,
          tnm_private.lesson_join_allowed(${user.userId}::uuid,id) AS join_allowed
        FROM tnm_private.lesson_participant_status(${user.userId}::uuid,${id}::uuid)`;
      if (!status) throw new NotFoundException('Lesson not found');
      const [group] = await tx.$queryRaw<Array<{
        groupLessonIds: string[]; groupRevision: string; startsAt: Date; endsAt: Date;
      }>>`
        SELECT lesson_ids AS "groupLessonIds", revision AS "groupRevision",
          starts_at AS "startsAt", ends_at AS "endsAt"
        FROM tnm_private.lesson_attendance_group(${user.userId}::uuid,${id}::uuid)`;
      const result = { ...present(row, status, user), attendanceGroup: group ?? null };
      if (user.role !== 'tutor') return result;
      const expectedTeachingIncomeHundredths = row.request_id ? await this.expectedTeachingIncome(tx, user.userId, row.request_id) : null;
      return { ...result, expectedTeachingIncomeHundredths };
    }, { isolationLevel: 'RepeatableRead' });
  }
}
