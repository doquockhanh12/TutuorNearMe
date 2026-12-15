import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { lockActiveActor } from '../common/active-actor.js';
import { withMutationReceipt } from '../common/mutation-receipt.js';
import { PageQueryDto, dateRange, pageResult, pagination } from '../common/read-api.js';
import { databaseErrorCode } from '../common/database-error.js';
import type { AppealEvidenceDto } from './dto/appeal-evidence.dto.js';
import type { CreateAppealDto, IndependentClassAppealKind } from './dto/create-appeal.dto.js';
import type { AppealResponseDto } from './dto/appeal-response.dto.js';

const appealSelect = {
  id: true, issue_id: true, appellant_id: true, reason: true, content: true, status: true,
  review_note: true, reviewed_at: true, created_at: true,
  issues: { select: { code: true, category: true } },
  appeal_evidence: { where: { response_id: null }, orderBy: [{ created_at: 'asc' as const }, { id: 'asc' as const }],
    select: { id: true, kind: true, external_url: true, description: true, created_at: true } },
  appeal_responses: { orderBy: [{ created_at: 'asc' as const }, { id: 'asc' as const }], select: {
    id: true, user_id: true, content: true, created_at: true,
    appeal_evidence_appeal_evidence_response_idToappeal_responses: { orderBy: [{ created_at: 'asc' as const }, { id: 'asc' as const }],
      select: { id: true, kind: true, external_url: true, description: true, created_at: true } },
  } },
} satisfies Prisma.appealsSelect;

function evidenceView(row: { id: string; kind: string; external_url: string | null; description: string; created_at: Date }) {
  return { id: row.id, kind: row.kind, url: row.external_url, description: row.description, createdAt: row.created_at };
}
function appealView(row: Prisma.appealsGetPayload<{ select: typeof appealSelect }>) {
  return { id: row.id, issueId: row.issue_id, issueCode: row.issues.code, issueCategory: row.issues.category,
    accountId: row.appellant_id, reason: row.reason, content: row.content, status: row.status, reviewNote: row.review_note,
    reviewedAt: row.reviewed_at, createdAt: row.created_at, evidence: row.appeal_evidence.map(evidenceView),
    responses: row.appeal_responses.map(response => ({ id: response.id, accountId: response.user_id, content: response.content,
      createdAt: response.created_at, evidence: response.appeal_evidence_appeal_evidence_response_idToappeal_responses.map(evidenceView) })) };
}
function validatedEvidence(evidence: AppealEvidenceDto[] | undefined) {
  if (!Array.isArray(evidence) || evidence.length < 1 || evidence.length > 3) throw new BadRequestException('Provide one to three evidence links');
  return evidence.map(item => {
    let url: URL;
    try { url = new URL(item.url); } catch { throw new BadRequestException('Evidence links must be valid http or https URLs'); }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
      throw new BadRequestException('Evidence links must be public http or https URLs without credentials');
    }
    if (typeof item.description !== 'string' || !item.description.trim()) throw new BadRequestException('Evidence needs a description');
    return { kind: 'link', external_url: url.href, description: item.description.trim() };
  });
}

@Injectable()
export class AppealsService {
  constructor(private readonly prisma: PrismaService) {}
  private async bindCanonicalActor(tx: Prisma.TransactionClient, actor: AuthPrincipal) {
    await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor.userId},true)`;
    const [session] = await tx.$queryRaw<Array<{ allowed: boolean }>>`SELECT EXISTS(
      SELECT 1 FROM tnm_private.auth_v5_session_lookup(${actor.sessionId}::uuid) s
      WHERE s.account_id=${actor.userId}::uuid AND s.role=${actor.role} AND s.expires_at>clock_timestamp()
    ) AS allowed`;
    if (!session?.allowed) throw new ForbiddenException('Appeal access required');
  }

  private async canonicalCase(tx: Prisma.TransactionClient, actor: AuthPrincipal, id: string) {
    const [row] = await tx.$queryRaw<Array<{ data: { id: string; lessonId: string } | null }>>`
      SELECT tnm_private.canonical_teaching_appeal_read(${actor.userId}::uuid,${id}::uuid,NULL::uuid) AS data`;
    return row?.data ?? null;
  }

  async acceptDecision(actor: AuthPrincipal, id: string, input: { operationId: string; decisionId: string }) {
    try {
      return await this.prisma.$transaction(async tx => {
        const authorize = async () => {
          await this.bindCanonicalActor(tx, actor);
          if (!await this.canonicalCase(tx, actor, id)) throw new NotFoundException('Class appeal not found');
        };
        const receiptInput = { ...input, id, action: 'appeal.decision.accept' };
        return withMutationReceipt(tx, { userId: actor.userId, kind: 'lesson.workflow', input: receiptInput }, authorize, async () => {
          await authorize();
          const [result] = await tx.$queryRaw<Array<{ data: object }>>`
            SELECT tnm_private.accept_class_appeal_decision(${actor.userId}::uuid,${actor.sessionId}::uuid,
              ${id}::uuid,${input.decisionId}::uuid,${input.operationId}::uuid) AS data`;
          return result.data;
        });
      }, { maxWait: 2000, timeout: 10000 });
    } catch (error) {
      switch (databaseErrorCode(error)) {
        case 'TF001': throw new BadRequestException('Decision and operation required');
        case 'TF002': throw new ForbiddenException('Class appeal access denied');
        case 'TF003': throw new NotFoundException('Class appeal not found');
        case 'TF004': case '23505': case '40001': case '40P01':
          throw new ConflictException({ code: 'CLASS_APPEAL_STATE_CHANGED', message: 'The appeal decision is closed or has changed' });
        default: throw error;
      }
    }
  }

  private async canonicalMutation(actor: AuthPrincipal, id: string, action: 'submit' | 'respond' | 'reconsider', input: {
    operationId: string; content: string; expectedRevision?: number; evidenceIds?: string[]; evidence?: AppealEvidenceDto[];
  }, subjectRole?: 'learner' | 'tutor', attendance?: { lessonId?: string }, termination = false,
  independent?: { sourceId: string; kind: IndependentClassAppealKind }) {
    const reason = input.content.trim();
    const revisionRequired = !attendance || input.expectedRevision !== undefined;
    if (reason.length < (subjectRole || attendance ? 10 : 20) || reason.length > 2000 || input.evidence !== undefined
      || (revisionRequired && (!Number.isSafeInteger(input.expectedRevision) || (input.expectedRevision ?? 0) < 1))) {
      throw new BadRequestException('Class appeals require a current revision and ready lesson evidence references');
    }
    const body = { operationId: input.operationId, expectedRevision: input.expectedRevision, reason,
      evidenceIds: input.evidenceIds ?? [], ...(subjectRole ? { subjectRole } : {}) };
    try {
      return await this.prisma.$transaction(async tx => {
        await this.bindCanonicalActor(tx, actor);
        const canonical = action === 'submit' ? null : await this.canonicalCase(tx, actor, id);
        const attendanceAnchor = attendance ? await tx.$queryRaw<Array<{ lesson_id: string | null }>>`
          SELECT tnm_private.class_attendance_appeal_lesson(${actor.userId}::uuid,${id}::uuid,${attendance.lessonId??null}::uuid) AS lesson_id` : [];
        const terminationAnchor = termination ? await tx.$queryRaw<Array<{ lesson_id: string | null }>>`
          SELECT tnm_private.class_termination_appeal_lesson(${actor.userId}::uuid,${id}::uuid) AS lesson_id` : [];
        const independentAnchor = independent ? await tx.$queryRaw<Array<{ lesson_id: string | null }>>`
          SELECT tnm_private.class_independent_appeal_anchor(${actor.userId}::uuid,${independent.sourceId}::uuid,
            ${id}::uuid,${independent.kind}::text) AS lesson_id` : [];
        const lessonId = independent ? independentAnchor[0]?.lesson_id : termination ? terminationAnchor[0]?.lesson_id
          : attendance ? attendanceAnchor[0]?.lesson_id : action === 'submit' ? id : canonical?.lessonId;
        if (!lessonId) throw new NotFoundException('Class appeal not found');
        await tx.$queryRaw`SELECT u.id FROM public.users u WHERE u.id IN (
          SELECT l.learner_id FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
          WHERE l.id=${lessonId}::uuid AND ${actor.userId}::uuid IN (l.learner_id,t.user_id)
          UNION
          SELECT t.user_id FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
          WHERE l.id=${lessonId}::uuid AND ${actor.userId}::uuid IN (l.learner_id,t.user_id)
        ) ORDER BY u.id FOR UPDATE OF u`;
        await lockActiveActor(tx, actor);
        const receipt = { userId: actor.userId, kind: 'lesson.workflow', input: { ...body, id, ...independent,
          action: independent ? `appeal.${independent.kind}.submit`
            : termination ? 'appeal.termination.submit' : attendance ? 'appeal.attendance.submit' : 'appeal.' + action } };
        return withMutationReceipt(tx, receipt, async () => {
          await this.bindCanonicalActor(tx, actor);
          if (canonical && !await this.canonicalCase(tx, actor, id)) throw new NotFoundException('Class appeal not found');
        }, async () => {
          const rows = independent
            ? await tx.$queryRaw<Array<{ data: object }>>`SELECT tnm_private.submit_class_independent_appeal(
                ${actor.userId}::uuid,${actor.sessionId}::uuid,${independent.sourceId}::uuid,${id}::uuid,
                ${independent.kind}::text,${JSON.stringify(body)}::jsonb) AS data`
            : termination
            ? await tx.$queryRaw<Array<{ data: object }>>`SELECT tnm_private.submit_class_termination_appeal(
                ${actor.userId}::uuid,${actor.sessionId}::uuid,${id}::uuid,${JSON.stringify(body)}::jsonb) AS data`
            : attendance
            ? await tx.$queryRaw<Array<{ data: object }>>`SELECT tnm_private.submit_class_attendance_appeal(
                ${actor.userId}::uuid,${actor.sessionId}::uuid,${lessonId}::uuid,${id}::uuid,${JSON.stringify(body)}::jsonb) AS data`
            : action === 'submit'
            ? (subjectRole
              ? await tx.$queryRaw<Array<{ data: object }>>`SELECT tnm_private.submit_class_absence_appeal(
                ${actor.userId}::uuid,${actor.sessionId}::uuid,${lessonId}::uuid,${JSON.stringify(body)}::jsonb) AS data`
              : await tx.$queryRaw<Array<{ data: object }>>`SELECT tnm_private.submit_early_teaching_appeal(
                ${actor.userId}::uuid,${actor.sessionId}::uuid,${lessonId}::uuid,${JSON.stringify(body)}::jsonb) AS data`
            )
            : await tx.$queryRaw<Array<{ data: object }>>`SELECT tnm_private.canonical_teaching_appeal_mutate(
                ${actor.userId}::uuid,${actor.sessionId}::uuid,${id}::uuid,${action},${JSON.stringify(body)}::jsonb) AS data`;
          if (!rows[0]?.data) throw new ServiceUnavailableException('Class appeal result is unavailable');
          return rows[0].data;
        });
      }, { maxWait: 2000, timeout: 10000 });
    } catch (error) {
      switch (databaseErrorCode(error)) {
        case 'TF001': throw new BadRequestException('Invalid class appeal or lesson evidence');
        case 'TF002': throw new ForbiddenException('Class appeal access denied');
        case 'TF003': throw new NotFoundException('Class appeal or lesson not found');
        case 'TF013': throw new ConflictException({code:'DISPUTE_WINDOW_CLOSED',message:'The class dispute window has closed'});
        case 'TF004': case 'TF011': case '23505': case '40001':
          throw new ConflictException({code:'CLASS_APPEAL_STATE_CHANGED',message:'The class appeal is closed or has changed'});
        default: throw error;
      }
    }
  }
  private async run<T>(actor: AuthPrincipal, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    try {
      return await this.prisma.$transaction(async tx => { await lockActiveActor(tx, actor); return work(tx); },
        { isolationLevel: 'Serializable', maxWait: 2000, timeout: 10000 });
    } catch (error) {
      if (error instanceof BadRequestException || error instanceof ConflictException || error instanceof ForbiddenException || error instanceof NotFoundException) throw error;
      const code = databaseErrorCode(error);
      if (code === 'P2002') throw new ConflictException({ code: 'APPEAL_CONFLICT', message: 'An appeal is already active for this issue, or this party has already responded.' });
      if (code === '42501' || code === '42883') throw new ServiceUnavailableException({ code: 'APPEAL_DATABASE_CAPABILITY_UNAVAILABLE', message: 'Appeal database access is not available' }, { cause: error });
      throw error;
    }
  }
  eligibleIssues(actor: AuthPrincipal, query: PageQueryDto & { lessonId?: string; requestId?: string }) {
    if (query.lessonId && query.requestId) throw new BadRequestException('Filter by a lesson or a class request');
    return this.run(actor, async tx => {
      if (query.requestId) {
        await this.bindCanonicalActor(tx, actor);
        const issues = await tx.$queryRaw<Array<{ data: object | null }>>`
          SELECT tnm_private.class_termination_appeal_issue(${actor.userId}::uuid,${query.requestId}::uuid) AS data
          UNION ALL
          SELECT data FROM tnm_private.class_independent_appeal_issues(${actor.userId}::uuid,NULL::uuid,${query.requestId}::uuid) AS issue(data)`;
        const start = (query.page - 1) * query.limit;
        return pageResult(issues.flatMap(issue => issue.data ? [issue.data] : []).slice(start, start + query.limit + 1), query);
      }
      if (query.lessonId) {
        await this.bindCanonicalActor(tx, actor);
        const issues = await tx.$queryRaw<Array<{ data: object | null }>>`
          SELECT tnm_private.teaching_appeal_issue(${actor.userId}::uuid,${query.lessonId}::uuid) AS data
          UNION ALL
          SELECT data FROM tnm_private.class_absence_appeal_issues(${actor.userId}::uuid,${query.lessonId}::uuid) AS issue(data)
          UNION ALL
          SELECT data FROM tnm_private.class_attendance_appeal_issues(${actor.userId}::uuid,${query.lessonId}::uuid) AS issue(data)
          UNION ALL
          SELECT data FROM tnm_private.class_independent_appeal_issues(${actor.userId}::uuid,${query.lessonId}::uuid,NULL::uuid) AS issue(data)`;
        const start = (query.page - 1) * query.limit;
        return pageResult(issues.flatMap(issue => issue.data ? [issue.data] : []).slice(start, start + query.limit + 1), query);
      }
      const rows = await tx.issues.findMany({ where: { target_user_id: actor.userId, created_at: dateRange(query),
        appeals: { none: { status: { in: ['pending', 'in_review'] } } } }, orderBy: [{ created_at: query.order }, { id: query.order }],
        ...pagination(query), select: { id: true, code: true, category: true, created_at: true } });
      return pageResult(rows, query);
    });
  }
  list(actor: AuthPrincipal, query: PageQueryDto) {
    return this.run(actor, async tx => {
      const range = dateRange(query);
      const { skip, take } = pagination(query);
      await this.bindCanonicalActor(tx, actor);
      const refs = await tx.$queryRaw<Array<{ id: string; canonical: boolean }>>`
        WITH appeal_refs AS (
          SELECT a.id,a.created_at,false AS canonical FROM public.appeals a JOIN public.issues i ON i.id=a.issue_id
            WHERE a.appellant_id=${actor.userId}::uuid OR i.reporter_id=${actor.userId}::uuid
          UNION ALL
          SELECT r.id,r.queued_at,true FROM tnm_private.class_appeal_participant_refs(${actor.userId}::uuid) r
        )
        SELECT id,canonical FROM appeal_refs
        WHERE (${range?.gte??null}::timestamptz IS NULL OR created_at>=${range?.gte??null})
          AND (${range?.lte??null}::timestamptz IS NULL OR created_at<=${range?.lte??null})
        ORDER BY CASE WHEN ${query.order}='asc' THEN created_at END ASC,
          CASE WHEN ${query.order}='desc' THEN created_at END DESC,
          CASE WHEN ${query.order}='asc' THEN id END ASC,CASE WHEN ${query.order}='desc' THEN id END DESC,canonical
        LIMIT ${take} OFFSET ${skip}`;
      const legacyIds = refs.filter(ref => !ref.canonical).map(ref => ref.id);
      const canonicalIds = refs.filter(ref => ref.canonical).map(ref => ref.id);
      const legacy = legacyIds.length ? await tx.appeals.findMany({ where: { id: { in: legacyIds }, OR: [
        { appellant_id: actor.userId }, { issues: { reporter_id: actor.userId } },
      ] }, select: appealSelect }) : [];
      const canonical = canonicalIds.length ? await tx.$queryRaw<Array<{ id: string; data: Record<string, unknown> | null }>>`
        SELECT id,tnm_private.canonical_teaching_appeal_read(${actor.userId}::uuid,id,NULL::uuid) AS data
        FROM unnest(${canonicalIds}::uuid[]) item(id)` : [];
      const legacyById = new Map(legacy.map(row => [row.id, appealView(row)]));
      const canonicalById = new Map(canonical.map(row => [row.id, row.data]));
      return pageResult(refs.flatMap(ref => {
        const appeal = ref.canonical ? canonicalById.get(ref.id) : legacyById.get(ref.id);
        return appeal ? [appeal] : [];
      }), query);
    });
  }
  detail(actor: AuthPrincipal, id: string) {
    return this.run(actor, async tx => {
      const row = await tx.appeals.findFirst({ where: { id, OR: [
        { appellant_id: actor.userId }, { issues: { reporter_id: actor.userId } },
      ] }, select: appealSelect });
      if (row) return appealView(row);
      await this.bindCanonicalActor(tx, actor);
      const canonical = await this.canonicalCase(tx, actor, id);
      if (!canonical) throw new NotFoundException('Appeal not found');
      return canonical;
    });
  }
  create(actor: AuthPrincipal, input: CreateAppealDto) {
    if (!['wrongful', 'misunderstanding', 'exceptional', 'other'].includes(input.reason)
      || typeof input.content !== 'string' || input.content.trim().length < 20 || input.content.trim().length > 10000 || input.truthful !== true) {
      throw new BadRequestException('Appeal reason, explanation, and declaration are invalid');
    }
    if (input.kind === 'learning_material' || input.kind === 'financial_calculation') {
      if (!input.sourceId || input.subjectRole !== undefined) throw new BadRequestException('A class appeal source ID is required');
      return this.canonicalMutation(actor, input.issueId, 'submit', input, undefined, undefined, false,
        { sourceId: input.sourceId, kind: input.kind });
    }
    if (input.sourceId !== undefined) throw new BadRequestException('Source ID is only accepted for a material or Ledger issue');
    if (input.kind === 'teaching_outcome') return this.canonicalMutation(actor, input.issueId, 'submit', input);
    if (input.kind === 'termination') {
      if (input.subjectRole !== undefined) throw new BadRequestException('The termination issue determines the responsible party');
      return this.canonicalMutation(actor, input.issueId, 'submit', input, undefined, undefined, true);
    }
    if (input.kind === 'attendance') {
      if (input.subjectRole !== undefined || !Number.isSafeInteger(input.expectedRevision)) throw new BadRequestException('A current attendance issue revision is required');
      return this.submitAttendance(actor, input.issueId, input);
    }
    if (input.kind === 'absence') {
      if (input.subjectRole !== 'learner' && input.subjectRole !== 'tutor') throw new BadRequestException('Absence subject role is required');
      return this.submitAbsence(actor, input.issueId, input.subjectRole, input);
    }
    const evidence = validatedEvidence(input.evidence);
    return this.run(actor, async tx => withMutationReceipt(tx, { userId: actor.userId, kind: 'appeal_create', input }, async () => {}, async () => {
      const issue = await tx.issues.findFirst({ where: { id: input.issueId, target_user_id: actor.userId }, select: { id: true } });
      if (!issue) throw new NotFoundException('Appeal issue not found');
      const appeal = await tx.appeals.create({ data: { issue_id: issue.id, appellant_id: actor.userId, reason: input.reason,
        content: input.content.trim(), truthful_declared: true }, select: { id: true, issue_id: true, appellant_id: true,
        reason: true, content: true, status: true, created_at: true } });
      await tx.appeal_evidence.createMany({ data: evidence.map(item => ({ appeal_id: appeal.id, submitted_by: actor.userId,
        kind: item.kind, external_url: item.external_url, description: item.description })) });
      return { id: appeal.id, issueId: appeal.issue_id, accountId: appeal.appellant_id, reason: appeal.reason,
        content: appeal.content, status: appeal.status, createdAt: appeal.created_at,
        evidence: evidence.map(item => ({ kind: item.kind, url: item.external_url, description: item.description })) };
    }));
  }

  submitAbsence(actor: AuthPrincipal, lessonId: string, subjectRole: 'learner' | 'tutor', input: {
    operationId: string; content: string; expectedRevision?: number; evidenceIds?: string[]; evidence?: AppealEvidenceDto[];
  }) {
    return this.canonicalMutation(actor, lessonId, 'submit', input, subjectRole);
  }

  submitAttendance(actor: AuthPrincipal, eventId: string, input: {
    operationId: string; content: string; expectedRevision?: number; evidenceIds?: string[]; evidence?: AppealEvidenceDto[];
  }, lessonId?: string) {
    return this.canonicalMutation(actor, eventId, 'submit', input, undefined, { lessonId });
  }
  respond(actor: AuthPrincipal, id: string, input: AppealResponseDto) {
    if (typeof input.content !== 'string' || input.content.trim().length < 20 || input.content.trim().length > 10000 || input.truthful !== true) {
      throw new BadRequestException('Response explanation and declaration are invalid');
    }
    if (input.canonicalAction) return this.canonicalMutation(actor, id, input.canonicalAction, input);
    const evidence = validatedEvidence(input.evidence);
    const receiptInput = { ...input, appealId: id };
    return this.run(actor, async tx => withMutationReceipt(tx, { userId: actor.userId, kind: 'appeal_response', input: receiptInput }, async () => {}, async () => {
      const appeal = await tx.appeals.findFirst({ where: { id, status: { in: ['pending', 'in_review'] }, OR: [
        { appellant_id: actor.userId }, { issues: { reporter_id: actor.userId } },
      ] }, select: { id: true } });
      if (!appeal) throw new NotFoundException('Open appeal not found');
      const response = await tx.appeal_responses.create({ data: { appeal_id: id, user_id: actor.userId,
        content: input.content.trim(), truthful_declared: true }, select: { id: true, user_id: true, content: true, created_at: true } });
      await tx.appeal_evidence.createMany({ data: evidence.map(item => ({ appeal_id: id, response_id: response.id,
        submitted_by: actor.userId, kind: item.kind, external_url: item.external_url, description: item.description })) });
      return { id: response.id, accountId: response.user_id, content: response.content, createdAt: response.created_at,
        evidence: evidence.map(item => ({ kind: item.kind, url: item.external_url, description: item.description })) };
    }));
  }
}
