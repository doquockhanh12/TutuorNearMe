import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { lockActiveActor } from '../common/active-actor.js';
import { databaseErrorCode } from '../common/database-error.js';
import { type PageQueryDto, dateRange, pageResult, pagination } from '../common/read-api.js';
import type { Prisma } from '../generated/prisma/client.js';
import { evidenceImage } from '../lessons/evidence-image.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface SupportReceipt {
  id: string;
  requestId: string;
  status: 'received';
  receivedAt: string;
}

export interface EvidenceReceipt {
  id: string;
  sha256: string;
  sizeBytes: number;
  receivedAt: string;
}

export interface SupportCase extends SupportReceipt {
  accountId: string;
  content: string;
  evidence?: EvidenceReceipt[];
  legalInstructions?: LegalInstruction[];
}

export interface LegalInstructionInput {
  operationId: string;
  authority: string;
  decisionReference: string;
  effectiveAt: string;
  evidenceId: string;
  verificationNote: string;
  kind: 'record_only' | 'wallet_transfer';
  fromRole?: 'learner' | 'tutor';
  amountMinor?: string;
}

export interface LegalReviewInput {
  operationId: string;
  decision: 'approve' | 'reject';
  reason: string;
}

export interface LegalInstruction {
  id: string;
  caseId: string;
  requestId: string;
  status: 'proposed' | 'approved' | 'rejected';
  authority: string;
  decisionReference: string;
  effectiveAt: string;
  kind: LegalInstructionInput['kind'];
  fromRole: LegalInstructionInput['fromRole'] | null;
  amountMinor: string | null;
  proposedAt: string;
  ledgerTransactionId?: string | null;
  reviewedAt?: string | null;
  verificationNote?: string;
  evidenceId?: string;
  proposedBy?: string;
  reviewedBy?: string | null;
  reviewReason?: string | null;
}

export interface LegalReviewReceipt {
  instructionId: string;
  status: 'approved' | 'rejected';
  ledgerTransactionId: string | null;
  reviewedAt: string;
}

@Injectable()
export class PostSettlementSupportService {
  constructor(private readonly prisma: PrismaService) {}

  private async run<T>(actor: AuthPrincipal, fn: (tx: Prisma.TransactionClient) => Promise<T>) {
    try {
      return await this.prisma.$transaction(async tx => {
        await lockActiveActor(tx, actor);
        return fn(tx);
      }, { maxWait: 2000, timeout: 10000 });
    } catch (error) {
      switch (databaseErrorCode(error)) {
        case 'TF001': throw new BadRequestException('Invalid support request or evidence');
        case 'TF002': throw new ForbiddenException('Support access denied');
        case 'TF003': throw new NotFoundException('Support case or class not found');
        case 'TF004': throw new ConflictException({ code: 'SUPPORT_SETTLEMENT_REQUIRED', message: 'This class has no posted settlement' });
        case 'TF005': throw new ConflictException({ code: 'SUPPORT_OPERATION_CONFLICT', message: 'Operation ID was already used with different content' });
        case 'TL001': throw new ConflictException({ code: 'SUPPORT_LEGAL_CONFLICT', message: 'The instruction conflicts with the class or an earlier review' });
        case 'TL002': throw new ConflictException({ code: 'SUPPORT_LEGAL_AVAILABLE_BALANCE', message: 'The debit wallet has insufficient posted available funds' });
        default: throw error;
      }
    }
  }

  create(actor: AuthPrincipal, input: { requestId: string; operationId: string; content: string }) {
    const content = input.content.trim();
    if (!content) throw new BadRequestException('Support case needs a description');
    return this.run(actor, async tx => {
      const [row] = await tx.$queryRaw<Array<{ receipt: SupportReceipt }>>`
        SELECT tnm_private.post_settlement_support_create(${actor.userId}::uuid,${actor.sessionId}::uuid,
          ${input.requestId}::uuid,${input.operationId}::uuid,${content}::text) AS receipt`;
      return row.receipt;
    });
  }

  list(actor: AuthPrincipal, query: PageQueryDto) {
    const range = dateRange(query);
    const { skip, take } = pagination(query);
    return this.run(actor, async tx => {
      const rows = await tx.$queryRaw<Array<{ data: SupportCase }>>`
        SELECT data FROM tnm_private.post_settlement_support_read(${actor.userId}::uuid,${actor.sessionId}::uuid,
          NULL::uuid,${skip}::int,${take}::int,${query.order === 'asc'}::boolean,
          ${range?.gte ?? null}::timestamptz,${range?.lte ?? null}::timestamptz) AS cases(data)`;
      return pageResult(rows.map(row => row.data), query);
    });
  }

  detail(actor: AuthPrincipal, id: string) {
    return this.run(actor, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: SupportCase }>>`
        SELECT data FROM tnm_private.post_settlement_support_read(${actor.userId}::uuid,${actor.sessionId}::uuid,
          ${id}::uuid,0,1,false,NULL::timestamptz,NULL::timestamptz) AS cases(data)`;
      if (!row) throw new NotFoundException('Support case not found');
      const legal = await tx.$queryRaw<Array<{ data: LegalInstruction }>>`
        SELECT data FROM tnm_private.post_settlement_legal_read(${actor.userId}::uuid,${actor.sessionId}::uuid,${id}::uuid) AS instructions(data)`;
      return { ...row.data, legalInstructions: legal.map(instruction => instruction.data) };
    });
  }

  proposeLegal(actor: AuthPrincipal, caseId: string, input: LegalInstructionInput) {
    const amount = input.amountMinor == null ? null : BigInt(input.amountMinor);
    if (amount != null && amount > 9223372036854775807n) throw new BadRequestException('Invalid instruction amount');
    return this.run(actor, async tx => {
      const [row] = await tx.$queryRaw<Array<{ receipt: LegalInstruction }>>`
        SELECT tnm_private.post_settlement_legal_propose(${actor.userId}::uuid,${actor.sessionId}::uuid,
          ${caseId}::uuid,${input.operationId}::uuid,${input.authority}::text,${input.decisionReference}::text,
          ${input.effectiveAt}::timestamptz,${input.evidenceId}::uuid,${input.verificationNote}::text,
          ${input.kind}::text,${input.fromRole ?? null}::text,${amount}::bigint) AS receipt`;
      return row.receipt;
    });
  }

  reviewLegal(actor: AuthPrincipal, caseId: string, instructionId: string, input: LegalReviewInput) {
    return this.run(actor, async tx => {
      const [row] = await tx.$queryRaw<Array<{ receipt: LegalReviewReceipt }>>`
        SELECT tnm_private.post_settlement_legal_review(${actor.userId}::uuid,${actor.sessionId}::uuid,
          ${caseId}::uuid,${instructionId}::uuid,${input.operationId}::uuid,${input.decision}::text,${input.reason}::text) AS receipt`;
      return row.receipt;
    });
  }

  append(actor: AuthPrincipal, id: string, operationId: string, file?: { mimetype: string; buffer: Buffer }) {
    if (file?.mimetype !== 'image/png') throw new BadRequestException('A PNG evidence image is required');
    const { buffer } = evidenceImage(file.buffer);
    return this.run(actor, async tx => {
      const [row] = await tx.$queryRaw<Array<{ receipt: EvidenceReceipt }>>`
        SELECT tnm_private.post_settlement_support_append(${actor.userId}::uuid,${actor.sessionId}::uuid,
          ${id}::uuid,${operationId}::uuid,${buffer}::bytea) AS receipt`;
      return row.receipt;
    });
  }

  download(actor: AuthPrincipal, id: string, evidenceId: string) {
    return this.run(actor, async tx => {
      const [row] = await tx.$queryRaw<Array<{ image: Uint8Array | null }>>`
        SELECT tnm_private.post_settlement_support_download(${actor.userId}::uuid,${actor.sessionId}::uuid,
          ${id}::uuid,${evidenceId}::uuid) AS image`;
      if (!row?.image) throw new NotFoundException('Support evidence not found');
      return Buffer.from(row.image);
    });
  }
}
