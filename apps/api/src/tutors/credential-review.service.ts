import { lockScopedSession } from '../auth/auth-scope.js';
import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { databaseErrorCode } from '../common/database-error.js';
import { PrivateUploadStorage } from '../common/private-upload-storage.js';
import { dateRange, pageResult, type PageQueryDto } from '../common/read-api.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { TutorDocumentsService } from './tutor-documents.service.js';
import type { CredentialReviewDecisionDto } from './dto/credential-review.dto.js';

interface EvidenceReference {
  document: { id: string; mimeType: string; sizeBytes: number };
  storageKey: string; sha256: string;
}

@Injectable()
export class CredentialReviewService extends PrivateUploadStorage {
  constructor(private readonly prisma: PrismaService, config: ConfigService, private readonly documents: TutorDocumentsService) {
    super(config, 'tutor-credentials-private', 'DOCUMENT');
  }

  private async run<T>(actor: string, work: (tx: Prisma.TransactionClient) => Promise<T>) {
    try {
      return await this.prisma.$transaction(async tx => {
        await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor},true)`;
        await lockScopedSession(tx, actor);
        return work(tx);
      }, { maxWait: 3000, timeout: 15000 });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const code = databaseErrorCode(error);
      if (code === 'TC002' || code === '42501') throw new ForbiddenException('Document access denied');
      if (code === 'TC003') throw new NotFoundException('Document or assignment not found');
      if (code === '22023') throw new BadRequestException('Invalid review input');
      if (['TC004', '23505', '23514', '40001', '40P01'].includes(code ?? '')) throw new ConflictException('Document or assignment changed');
      throw new ServiceUnavailableException('Documents are temporarily unavailable');
    }
  }

  private command<T>(actor: string, action: string, taskId: string | null, operationId: string | null, payload: unknown) {
    return this.run(actor, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: T }>>`SELECT tnm_private.tutor_credential_moderation_command(
        ${action}::text,${taskId}::uuid,${operationId}::uuid,${JSON.stringify(payload)}::jsonb) AS data`;
      if (!row?.data && !['current', 'claim'].includes(action)) throw new ServiceUnavailableException('Document authorization unavailable');
      return row?.data ?? null;
    });
  }

  claim(actor: string, operationId: string) { return this.command(actor, 'claim', null, operationId, {}); }
  current(actor: string) { return this.command(actor, 'current', null, null, {}); }

  async evidence(actor: string, taskId: string, leaseToken: string, signal?: AbortSignal) {
    const authorize = () => this.command<EvidenceReference>(actor, 'access', taskId, null, { leaseToken });
    const reference = await authorize();
    const evidence = await this.download(reference, async () => this.sameReference(reference, await authorize()), signal);
    await this.command(actor, 'viewed', taskId, null, { leaseToken });
    return evidence;
  }

  async decide(actor: string, taskId: string, input: CredentialReviewDecisionDto) {
    const { operationId, ...payload } = input;
    const result = await this.command<{ taskId: string; status: string; documentId?: string }>(actor, 'decide', taskId, operationId, {
      ...payload, authenticityStatus: 'unverified',
    });
    if (!result) throw new ServiceUnavailableException('Review decision unavailable');
    if (input.decision === 'rejected') {
      const deleted = result.documentId ? await this.documents.retryDeletion(result.documentId) : false;
      return { taskId: result.taskId, status: result.status, cleanupPending: !deleted };
    }
    return { taskId: result.taskId, status: result.status };
  }

  private published<T>(actor: string, tutorId: string, documentId: string | null, query: unknown = {}) {
    return this.run(actor, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: T }>>`SELECT tnm_private.tutor_credential_published(
        ${tutorId}::uuid,${documentId}::uuid,${JSON.stringify(query)}::jsonb) AS data`;
      if (!row?.data && documentId) throw new NotFoundException('Document not found');
      return row?.data ?? null;
    });
  }

  async listPublished(actor: string, tutorId: string, query: PageQueryDto) {
    dateRange(query);
    const rows = await this.published<unknown[]>(actor, tutorId, null, query);
    return pageResult(rows ?? [], query);
  }
  async readPublished(actor: string, tutorId: string, documentId: string, signal?: AbortSignal) {
    const authorize = () => this.published<EvidenceReference>(actor, tutorId, documentId);
    const reference = await authorize();
    return this.download(reference, async () => this.sameReference(reference, await authorize()), signal);
  }

  private sameReference(original: EvidenceReference | null, current: EvidenceReference | null) {
    if (!original || !current || original.storageKey !== current.storageKey || original.sha256 !== current.sha256
      || original.document.mimeType !== current.document.mimeType || original.document.sizeBytes !== current.document.sizeBytes) throw this.unavailable();
  }

  private async download(reference: EvidenceReference | null, authorize: () => Promise<void>, signal?: AbortSignal) {
    if (!reference?.document || !/^[a-f0-9-]{36}\/[a-f0-9-]{36}$/.test(reference.storageKey)
      || !/^[a-f0-9]{64}$/.test(reference.sha256) || !['application/pdf', 'image/png', 'image/jpeg'].includes(reference.document.mimeType)) throw this.unavailable();
    return this.verifiedContent(reference.storageKey, reference.document.mimeType, reference.document.sizeBytes, reference.sha256, authorize, signal);
  }
}
