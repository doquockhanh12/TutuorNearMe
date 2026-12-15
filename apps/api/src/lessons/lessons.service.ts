import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { dateRange, pagination, pageResult } from '../common/read-api.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { LessonsQueryDto } from './lessons-query.dto.js';
import { UpdateLessonMeetingUrlDto, UpdateLessonNotesDto } from './lesson-mutations.dto.js';
import { lockActiveActor } from '../common/active-actor.js';
import { retryLessonRead } from './retry-lesson-read.js';
import { lockVerifiedUser } from '../authorization/identity-verification.policy.js';
import { withMutationReceipt } from '../common/mutation-receipt.js';
import { databaseErrorCode } from '../common/database-error.js';
import { calculateClassCloseout, type CloseoutLesson } from '../payments/class-closeout.js';

type LessonFields = Pick<Prisma.lessonsGetPayload<object>,
  'id' | 'request_id' | 'tutor_id' | 'learner_id' | 'discipline_id' | 'subject_id' |
  'education_level_id' | 'education_level_ids_snapshot' | 'learning_title_snapshot' |
  'starts_at' | 'ends_at' | 'format' | 'address_snapshot' | 'meeting_url' |
  'fee_per_session_minor' | 'currency' | 'status' | 'completed_at' | 'created_at' | 'updated_at'>;
type LessonReadRow = LessonFields & {
  learner_name: string | null;
  tutor_name: string | null;
  discipline_name: string;
  subject_name: string | null;
  level_name: string | null;
  outcome: 'completed' | 'not_completed' | null;
  outcome_at: Date | null;
  join_allowed: boolean;
  group_lesson_ids: string[] | null;
  group_revision: string | null;
  group_starts_at: Date | null;
  group_ends_at: Date | null;
};
type TutorCloseoutFacts = {
  request_id: string;
  expected_count: number;
  reserved_hundredths: string;
  platform_fee_bps: number;
  chargeable_termination_role: 'learner' | 'tutor' | null;
  lessons: Array<Omit<CloseoutLesson, 'feeHundredths'> & { feeHundredths: string }>;
};
const lessonReadTransaction = { isolationLevel: 'RepeatableRead', maxWait: 5000, timeout: 10000 } as const;

function present(row: LessonReadRow, role: 'learner' | 'tutor') {
  const { learner_name, tutor_name, discipline_name, subject_name, level_name,
    outcome, outcome_at, join_allowed, group_lesson_ids: _groupIds, group_revision: _groupRevision,
    group_starts_at: _groupStartsAt, group_ends_at: _groupEndsAt, ...lesson } = row;
  return {
    ...lesson,
    users: { display_name: learner_name },
    tutor_profiles: { users_tutor_profiles_user_idTousers: { display_name: tutor_name } },
    disciplines: { name: discipline_name },
    subjects: subject_name === null ? null : { name: subject_name },
    education_levels: level_name === null ? null : { name: level_name },
    teachingOutcome: outcome ? { outcome, recordedAt: outcome_at } : null,
    meeting_url: join_allowed && role === 'learner' && lesson.format === 'online'
      && ['scheduled', 'in_progress'].includes(lesson.status) ? lesson.meeting_url : null,
    fee_per_session_minor: lesson.fee_per_session_minor.toString(),
  };
}

function participantRole(user: AuthPrincipal) {
  if (user.role === 'learner' || user.role === 'tutor') return user.role;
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
    return retryLessonRead(() => this.prisma.$transaction(async tx=>{
      await lockActiveActor(tx,actor);
      if (actor.role !== 'tutor') throw new ForbiddenException('Tutor participant required');
      const [record]=await tx.$queryRaw<Array<{tutor_notes:string|null;note_revision:bigint|null;updated_at:Date|null}>>`
        SELECT n.tutor_notes,n.note_revision,n.updated_at
        FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
        LEFT JOIN public.lesson_learning_records n ON n.lesson_id=l.id
        WHERE l.id=${id}::uuid AND t.user_id=${actor.userId}::uuid`;
      if (!record) throw new NotFoundException('Lesson not found');
      return {lessonId:id,privateNote:record.tutor_notes ?? '',revision:record.note_revision?.toString() ?? '0',
        updatedAt:record.updated_at?.toISOString() ?? null};
    }, { maxWait: 5000, timeout: 15000 }));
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
    const role = participantRole(user);
    const range = dateRange(query);
    const { skip, take } = pagination(query);
    return retryLessonRead(() => this.prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${user.userId},true)`;
      const rows = await this.readLessons(tx, user.userId, role, { query, range, skip, take });
      const page = pageResult(rows.map(row => present(row, role)), query);
      return { ...page, ...(query.summary ? { summary: await this.income(tx,user.userId) } : {}) };
    }, lessonReadTransaction));
  }

  private readLessons(tx: Prisma.TransactionClient, userId: string, role: 'learner' | 'tutor', selection:
    { id: string } | { query: LessonsQueryDto; range: ReturnType<typeof dateRange>; skip: number; take: number }) {
    const id = 'id' in selection ? selection.id : null;
    const { query, range, skip, take } = 'query' in selection ? selection : { skip: 0, take: 1 };
    const search = query?.q?.trim() || null;
    // Select only the participant-facing fields. Keep canonical status, link and attendance authorization in their existing SQL functions.
    return tx.$queryRaw<LessonReadRow[]>`
      WITH filters AS (
        SELECT ${userId}::uuid AS actor_id, ${role}::text AS actor_role, ${id}::uuid AS lesson_id,
          ${query?.status ?? null}::text AS status, ${query?.statuses ?? null}::text[] AS statuses,
          ${range?.gte ?? null}::timestamptz AS since, ${range?.lte ?? null}::timestamptz AS until,
          ${query?.requestId ?? null}::uuid AS request_id, ${query?.relationshipId ?? null}::uuid AS relationship_id,
          ${search}::text AS search, ${query?.sort === 'created_at'}::boolean AS sort_by_created,
          ${query?.order === 'asc'}::boolean AS ascending
      )
      SELECT l.id,l.request_id,l.tutor_id,l.learner_id,l.discipline_id,l.subject_id,l.education_level_id,
        l.education_level_ids_snapshot,l.learning_title_snapshot,l.starts_at,l.ends_at,l.format,l.address_snapshot,
        l.meeting_url,l.fee_per_session_minor,l.currency,l.created_at,l.updated_at,
        learner.display_name AS learner_name,tutor.display_name AS tutor_name,d.name AS discipline_name,
        subject.name AS subject_name,level.name AS level_name,effective.status,effective.completed_at,
        effective.outcome,effective.outcome_at,
        CASE WHEN f.actor_role='learner' AND l.format='online' AND effective.status IN ('scheduled','in_progress')
          THEN tnm_private.lesson_join_allowed(f.actor_id,l.id) ELSE false END AS join_allowed,
        attendance.lesson_ids AS group_lesson_ids,attendance.revision AS group_revision,
        attendance.starts_at AS group_starts_at,attendance.ends_at AS group_ends_at
      FROM filters f
      JOIN public.lessons l ON f.lesson_id IS NULL OR l.id=f.lesson_id
      JOIN public.tutor_profiles t ON t.id=l.tutor_id
      LEFT JOIN public.users learner ON learner.id=l.learner_id
      LEFT JOIN public.users tutor ON tutor.id=t.user_id
      LEFT JOIN public.disciplines d ON d.id=l.discipline_id
      LEFT JOIN public.subjects subject ON subject.id=l.subject_id
      LEFT JOIN public.education_levels level ON level.id=l.education_level_id
      JOIN LATERAL tnm_private.lesson_participant_status(f.actor_id,l.id) effective ON true
      LEFT JOIN LATERAL (
        SELECT g.lesson_ids,g.revision,g.starts_at,g.ends_at
        FROM tnm_private.lesson_attendance_group(f.actor_id,f.lesson_id) g
        WHERE f.lesson_id IS NOT NULL
      ) attendance ON true
      WHERE ((f.actor_role='learner' AND l.learner_id=f.actor_id) OR (f.actor_role='tutor' AND t.user_id=f.actor_id))
        AND (f.status IS NULL OR effective.status=f.status)
        AND (f.statuses IS NULL OR effective.status=ANY(f.statuses))
        AND (f.since IS NULL OR l.starts_at>=f.since)
        AND (f.until IS NULL OR l.starts_at<=f.until)
        AND (f.request_id IS NULL OR l.request_id=f.request_id)
        AND (f.relationship_id IS NULL OR f.relationship_id IN (l.id,l.request_id))
        AND (f.search IS NULL OR l.learning_title_snapshot ILIKE '%'||f.search||'%'
          OR learner.display_name ILIKE '%'||f.search||'%' OR d.name ILIKE '%'||f.search||'%')
      ORDER BY CASE WHEN f.ascending THEN CASE WHEN f.sort_by_created THEN l.created_at ELSE l.starts_at END END ASC,
        CASE WHEN NOT f.ascending THEN CASE WHEN f.sort_by_created THEN l.created_at ELSE l.starts_at END END DESC,
        CASE WHEN f.ascending THEN l.id END ASC,CASE WHEN NOT f.ascending THEN l.id END DESC
      LIMIT ${take} OFFSET ${skip}`;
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
    const role = participantRole(user);
    return retryLessonRead(() => this.prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${user.userId},true)`;
      const [row] = await this.readLessons(tx, user.userId, role, { id });
      if (!row) throw new NotFoundException('Lesson not found');
      const attendanceGroup = row.group_lesson_ids === null ? null : {
        groupLessonIds: row.group_lesson_ids, groupRevision: row.group_revision,
        startsAt: row.group_starts_at, endsAt: row.group_ends_at,
      };
      const result = { ...present(row, role), attendanceGroup };
      if (role !== 'tutor') return result;
      const expectedTeachingIncomeHundredths = row.request_id ? await this.expectedTeachingIncome(tx, user.userId, row.request_id) : null;
      return { ...result, expectedTeachingIncomeHundredths };
    }, lessonReadTransaction));
  }
}
