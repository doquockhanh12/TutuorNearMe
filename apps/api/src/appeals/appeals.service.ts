import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { lockActiveActor } from '../common/active-actor.js';
import { withMutationReceipt } from '../common/mutation-receipt.js';
import { PageQueryDto, dateRange, pageResult, pagination } from '../common/read-api.js';
import { databaseErrorCode } from '../common/database-error.js';
import type { AppealEvidenceDto } from './dto/appeal-evidence.dto.js';
import type { CreateAppealDto } from './dto/create-appeal.dto.js';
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
function validatedEvidence(evidence: AppealEvidenceDto[]) {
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
  eligibleIssues(actor: AuthPrincipal, query: PageQueryDto) {
    return this.run(actor, async tx => {
      const rows = await tx.issues.findMany({ where: { target_user_id: actor.userId, created_at: dateRange(query),
        appeals: { none: { status: { in: ['pending', 'in_review'] } } } }, orderBy: [{ created_at: query.order }, { id: query.order }],
        ...pagination(query), select: { id: true, code: true, category: true, created_at: true } });
      return pageResult(rows, query);
    });
  }
  list(actor: AuthPrincipal, query: PageQueryDto) {
    return this.run(actor, async tx => {
      const rows = await tx.appeals.findMany({ where: { created_at: dateRange(query), OR: [
        { appellant_id: actor.userId }, { issues: { reporter_id: actor.userId } },
      ] }, orderBy: [{ created_at: query.order }, { id: query.order }], ...pagination(query), select: appealSelect });
      return pageResult(rows.map(appealView), query);
    });
  }
  detail(actor: AuthPrincipal, id: string) {
    return this.run(actor, async tx => {
      const row = await tx.appeals.findFirst({ where: { id, OR: [
        { appellant_id: actor.userId }, { issues: { reporter_id: actor.userId } },
      ] }, select: appealSelect });
      if (!row) throw new NotFoundException('Appeal not found');
      return appealView(row);
    });
  }
  create(actor: AuthPrincipal, input: CreateAppealDto) {
    if (!['wrongful', 'misunderstanding', 'exceptional', 'other'].includes(input.reason)
      || typeof input.content !== 'string' || input.content.trim().length < 20 || input.content.trim().length > 10000 || input.truthful !== true) {
      throw new BadRequestException('Appeal reason, explanation, and declaration are invalid');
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
  respond(actor: AuthPrincipal, id: string, input: AppealResponseDto) {
    if (typeof input.content !== 'string' || input.content.trim().length < 20 || input.content.trim().length > 10000 || input.truthful !== true) {
      throw new BadRequestException('Response explanation and declaration are invalid');
    }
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
