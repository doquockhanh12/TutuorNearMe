import { scheduleBackgroundWorker, workerRetryDiagnostic } from '../prisma/background-worker.js';
import { authRequestScope, lockScopedSession } from '../auth/auth-scope.js';
import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException, ServiceUnavailableException, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { databaseErrorCode } from '../common/database-error.js';
import { dateRange, pageResult, type PageQueryDto } from '../common/read-api.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { credentialContent } from './credential-content.js';
import { PrivateUploadStorage } from '../common/private-upload-storage.js';
import type { TutorDocumentUploadIntentDto } from './dto/tutor-document.dto.js';

const bucket = 'tutor-credentials-private';
const opaqueKey = /^[a-f0-9-]{36}\/[a-f0-9-]{36}$/;
export interface TutorDocument {
  id: string; documentType: string; fileName: string; issuer: string | null;
  status: 'pending_upload' | 'pending_review' | 'verified' | 'rejected' | 'removed' | 'deletion_requested' | 'purging';
  reviewStatus: 'pending' | 'verified' | 'rejected' | null;
  sizeBytes: number | null; mimeType: string | null; createdAt: string; canRemove: boolean;
  retryRequired?: boolean; retryAfter?: number;
  technicalValidationStatus?: 'passed';
  contentModerationStatus?: string; authenticityStatus?: string; published?: boolean; canPublish?: boolean;
}
export interface TutorDocumentDeletion {
  id: string; status: 'deletion_requested' | 'purging' | 'deleted'; canRemove: false;
  retryAfter?: number; retryRequired?: boolean;
}
interface InternalDocument { document: TutorDocument; storageKey: string | null; state: string | null; expiresAt: string; sha256?: string }
interface CleanupReference { id: string; storageKey: string; lease: string }

@Injectable()
export class TutorDocumentsService extends PrivateUploadStorage implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TutorDocumentsService.name);
  private timer?: () => void;
  private cleaning = false;
  constructor(private readonly prisma: PrismaService, config: ConfigService) { super(config, bucket, 'DOCUMENT'); }

  onModuleInit() {
    this.timer = scheduleBackgroundWorker(() => { void this.cleanupOrphans().catch(error => this.logger.error(workerRetryDiagnostic('DOCUMENT_CLEANUP_RETRY', 'claim', error))); }, 60_000, 10_000);
  }
  onModuleDestroy() { this.timer?.(); }

  private async run<T>(userId: string, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    try {
      return await this.prisma.$transaction(async tx => {
        await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${userId},true)`;
        await lockScopedSession(tx, userId);
        return work(tx);
      }, { maxWait: 3000, timeout: 15000 });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const code = databaseErrorCode(error);
      if (code === 'TC002') throw new ForbiddenException({ code: 'DOCUMENT_ACCESS_DENIED', message: 'Document access denied' });
      if (code === 'TC003') throw new NotFoundException({ code: 'DOCUMENT_NOT_FOUND', message: 'Document not found' });
      if (code === '22023') throw new BadRequestException({ code: 'DOCUMENT_INPUT_INVALID', message: 'Invalid document input' });
      if (['TC004', '23505', '23514', '40001', '40P01'].includes(code ?? '')) throw new ConflictException({ code: 'DOCUMENT_STATE_CONFLICT', message: 'Document state changed; refresh before retrying' });
      throw new ServiceUnavailableException({ code: 'DOCUMENT_DATABASE_UNAVAILABLE', message: 'Documents are temporarily unavailable' }, { cause: error });
    }
  }
  private async command<T>(userId: string, action: string, id: string | null, operationId: string | null, payload: unknown): Promise<T> {
    return this.run(userId, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: T }>>`SELECT tnm_private.tutor_credential_command(
        ${action}::text,${id}::uuid,${operationId}::uuid,${JSON.stringify(payload)}::jsonb) AS data`;
      if (!row?.data) throw new ServiceUnavailableException('Documents are temporarily unavailable');
      return row.data;
    });
  }

  async list(userId: string, query: PageQueryDto) {
    dateRange(query);
    const rows = await this.run(userId, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: TutorDocument[] }>>`SELECT tnm_private.tutor_credential_list(${JSON.stringify(query)}::jsonb) AS data`;
      return row?.data ?? [];
    });
    return pageResult(rows, query);
  }

  async createUploadIntent(userId: string, body: TutorDocumentUploadIntentDto) {
    await this.assertPrivateBucket();
    const { operationId, ...input } = body;
    const metadata = { ...input, documentType: 'certificate' };
    const record = await this.command<InternalDocument>(userId, 'intent', null, operationId, metadata);
    const key = this.key(record);
    return { id: record.document.id, status: 'pending_upload' as const, upload: await this.uploadGrant(key, record.expiresAt) };
  }

  async confirm(userId: string, id: string, operationId: string) {
    const record = await this.command<InternalDocument>(userId, 'inspect', id, null, {});
    if (record.state === 'confirmed') return this.command<TutorDocument>(userId, 'confirm', id, operationId, {});
    if (record.state !== 'pending_upload') throw new ConflictException({ code: 'DOCUMENT_STATE_CONFLICT', message: 'Upload is closed' });
    return this.boundedFileWork(async () => {
      await this.assertPrivateBucket();
      const response = await this.request(`/storage/v1/object/${bucket}/${this.key(record)}`);
      if (!response.ok) {
        if (await this.objectMissing(response)) throw new ConflictException({ code: 'CREDENTIAL_OBJECT_MISSING', message: 'Upload has not arrived; retry the upload' });
        throw this.unavailable();
      }
      const bytes = await this.bounded(response);
      const actual = await credentialContent(bytes, record.document.mimeType ?? '', record.document.sizeBytes ?? 0);
      // Re-lock the intent and replacement target after I/O; a concurrent remove wins safely.
      return this.command<TutorDocument>(userId, 'confirm', id, operationId, actual);
    });
  }

  async access(userId: string, id: string) {
    await this.command<InternalDocument>(userId, 'access', id, null, {});
    // Keep the URL response shape while requiring fresh session/ownership checks on every read.
    return { id, url: `/api/tutors/me/documents/${id}/content`, expiresIn: 60 as const };
  }

  async content(userId: string, id: string, signal?: AbortSignal) {
    const record = await this.command<InternalDocument>(userId, 'access', id, null, {});
    return this.verifiedContent(this.key(record), record.document.mimeType ?? '', record.document.sizeBytes ?? 0,
      record.sha256 ?? '', async () => {
        const current = await this.command<InternalDocument>(userId, 'access', id, null, {});
        if (current.storageKey !== record.storageKey || current.sha256 !== record.sha256) throw this.unavailable();
      }, signal);
  }

  async remove(userId: string, id: string, operationId: string) {
    const result = await this.command<TutorDocumentDeletion>(userId, 'remove', id, operationId, {});
    if (result.status === 'deleted') return result;
    // Target only this request; enabling unrelated orphan cleanup is a separate opt-in.
    try { await this.cleanupQueue(id, false); }
    catch (error) { this.logger.error(workerRetryDiagnostic('DOCUMENT_CLEANUP_RETRY', 'claim', error)); }
    return this.command<TutorDocumentDeletion>(userId, 'remove', id, operationId, {});
  }

  publication(userId: string, id: string, operationId: string, published: boolean) {
    return this.run(userId, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: TutorDocument }>>`SELECT tnm_private.tutor_credential_publication(
        ${id}::uuid,${operationId}::uuid,${published}::boolean) AS data`;
      if (!row?.data) throw new ServiceUnavailableException('Documents are temporarily unavailable');
      return row.data;
    });
  }

  async retryDeletion(id: string) {
    try { return await this.cleanupQueue(id, false); }
    catch { this.logger.error('Rejected credential deletion requires retry'); return false; }
  }

  private key(record: InternalDocument) {
    if (!record.storageKey || !opaqueKey.test(record.storageKey)) throw this.unavailable();
    return record.storageKey;
  }
  async cleanupOrphans() {
    return this.cleanupQueue(null, this.config.get('TUTOR_CREDENTIAL_CLEANUP_ENABLED') === 'true');
  }

  private async cleanupQueue(id: string | null, includeOrphans: boolean) {
    if (this.cleaning) return false;
    this.cleaning = true;
    let targetDeleted = false;
    try {
      const claim = async (tx: Pick<Prisma.TransactionClient, '$queryRaw'>) => {
        const [row] = await tx.$queryRaw<Array<{ data: CleanupReference[] }>>`SELECT tnm_private.tutor_credential_cleanup_claim(${id}::uuid,${includeOrphans}::boolean) AS data`;
        return row?.data ?? [];
      };
      // Only the autonomous batch has no request principal to bind or revalidate.
      const records = id === null && !authRequestScope.getStore()
        ? await claim(this.prisma)
        : await this.run('', claim);
      if (!Array.isArray(records) || records.length > 10) throw this.unavailable();
      for (const record of records) {
        if (!/^[a-f0-9-]{36}$/.test(record.id) || !/^[a-f0-9-]{36}$/.test(record.lease)) throw this.unavailable();
        let stage = 'storage_delete';
        try {
          await this.deleteObjectAndVerify(record.storageKey);
          stage = 'finalize';
          // PostgreSQL void side effects must bypass Prisma's row deserializer.
          await this.run('', tx => tx.$executeRaw`SELECT tnm_private.tutor_credential_cleanup_complete(${record.id}::uuid,${record.lease}::uuid)`);
          if (record.id === id) targetDeleted = true;
        } catch (error) {
          // A failed finalization leaves the same lease/job recoverable even if Storage is already empty.
          await this.run('', tx => tx.$executeRaw`SELECT tnm_private.tutor_credential_cleanup_failed(${record.id}::uuid,${record.lease}::uuid)`)
            .catch(failure => this.logger.error(workerRetryDiagnostic('DOCUMENT_CLEANUP_LEASE_RECOVERY_PENDING', 'record_failure', failure)));
          this.logger.error(workerRetryDiagnostic('DOCUMENT_CLEANUP_RETRY', stage, error));
        }
      }
      return targetDeleted;
    } finally { this.cleaning = false; }
  }
}

