import { scheduleBackgroundWorker, workerRetryDiagnostic } from '../prisma/background-worker.js';
import { authRequestScope, lockScopedSession } from '../auth/auth-scope.js';
import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException, Optional, ServiceUnavailableException, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { databaseErrorCode } from '../common/database-error.js';
import { PrivateUploadStorage } from '../common/private-upload-storage.js';
import { dateRange, pageResult, type PageQueryDto } from '../common/read-api.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { TutorVideoReviewDto, TutorVideoUploadIntentDto } from './dto/tutor-video.dto.js';
import { VideoProcessingService } from './video-processing.service.js';
import { privateVideoStream } from './private-video-stream.js';
import { ResourceBulkhead } from '../common/resource-bulkhead.js';

const bucket = 'tutor-videos-private';
const opaqueKey = /^[a-f0-9-]{36}\/[a-f0-9-]{36}$/;
export interface TutorVideo {
  id: string; title?: string | null; status: string; mimeType: string | null; sizeBytes: number | null;
  durationSeconds?: number | null; published?: boolean; [key: string]: unknown;
}
interface InternalVideo { video: TutorVideo; storageKey: string | null; state: string; expiresAt: string; sha256?: string | null; storageEtag?: string | null }
interface CleanupReference { id: string; storageKey: string; lease: string }

@Injectable()
export class TutorVideosService extends PrivateUploadStorage implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TutorVideosService.name);
  private timer?: () => void;
  private cleaning = false;
  private readonly playback = new ResourceBulkhead(8, 32, 5000);
  constructor(private readonly prisma: PrismaService, config: ConfigService, @Optional() private readonly processing?: VideoProcessingService) { super(config, bucket, 'VIDEO'); }
  onModuleInit() {
    this.timer = scheduleBackgroundWorker(() => { void this.cleanup().catch(error => this.logger.error(workerRetryDiagnostic('VIDEO_CLEANUP_RETRY', 'claim', error))); }, 60_000, 5_000);
  }
  onModuleDestroy() { this.timer?.(); }

  private async run<T>(userId: string, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    try {
      return await this.prisma.$transaction(async tx => {
        await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${userId},true)`;
        await lockScopedSession(tx, userId);
        return work(tx);
      }, { maxWait: 3000, timeout: 15_000 });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const code = databaseErrorCode(error);
      if (['TV002', 'TC002', '42501'].includes(code ?? '')) throw new ForbiddenException({ code: 'VIDEO_ACCESS_DENIED', message: 'Video access denied' });
      if (['TV003', 'TC003'].includes(code ?? '')) throw new NotFoundException({ code: 'VIDEO_NOT_FOUND', message: 'Video not found' });
      if (code === '22023') throw new BadRequestException({ code: 'VIDEO_INPUT_INVALID', message: 'Invalid video input' });
      if (['TV004', 'TV005', 'TC004', '23505', '23514', '40001', '40P01'].includes(code ?? '')) throw new ConflictException({ code: 'VIDEO_STATE_CONFLICT', message: 'Video state changed; refresh before retrying' });
      throw new ServiceUnavailableException({ code: 'VIDEO_DATABASE_UNAVAILABLE', message: 'Videos are temporarily unavailable' }, { cause: error });
    }
  }
  private async command<T>(userId: string, action: string, id: string | null, operationId: string | null, payload: unknown): Promise<T> {
    return this.run(userId, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: T }>>`SELECT tnm_private.tutor_video_command(${action}::text,${id}::uuid,${operationId}::uuid,${JSON.stringify(payload)}::jsonb) AS data`;
      if (!row?.data) throw new ServiceUnavailableException('Videos are temporarily unavailable');
      return row.data;
    });
  }
  async list(userId: string, query: PageQueryDto) {
    dateRange(query);
    return pageResult(await this.run(userId, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: TutorVideo[] }>>`SELECT tnm_private.tutor_video_list(${JSON.stringify(query)}::jsonb) AS data`;
      return row?.data ?? [];
    }), query);
  }
  async createUploadIntent(userId: string, body: TutorVideoUploadIntentDto) {
    await this.assertPrivateBucket();
    const { operationId, ...input } = body;
    const record = await this.command<InternalVideo>(userId, 'intent', null, operationId, input);
    return { id: record.video.id, status: record.video.status, upload: await this.uploadGrant(this.key(record), record.expiresAt) };
  }
  async confirm(userId: string, id: string, operationId: string) {
    if (!this.processing) throw new ServiceUnavailableException({ code: 'VIDEO_PROCESSOR_UNAVAILABLE', message: 'Video processing is temporarily unavailable' });
    const record = await this.command<InternalVideo>(userId, 'inspect', id, null, {});
    if (record.state === 'pending_upload') {
      await this.assertPrivateBucket();
      const exists = await this.request(`/storage/v1/object/${bucket}/${this.key(record)}`, { method: 'HEAD' });
      if (!exists.ok) {
        if (await this.objectMissing(exists)) throw new ConflictException({ code: 'VIDEO_OBJECT_MISSING', message: 'Upload has not arrived; retry the upload' });
        throw this.unavailable();
      }
      await exists.body?.cancel();
    }
    return this.processing.enqueueAndWait(userId, id, operationId);
  }
  async access(userId: string, id: string, tutorId?: string, range?: string, signal?: AbortSignal) {
    const action = tutorId ? 'learner_access' : 'access';
    const payload = tutorId ? { tutorId } : {};
    const record = await this.command<InternalVideo>(userId, action, id, null, payload);
    return this.stream(record, range, signal, async () => {
      const current = await this.command<InternalVideo>(userId, action, id, null, payload);
      if (current.storageKey !== record.storageKey || current.storageEtag !== record.storageEtag) throw this.unavailable();
    });
  }
  async published(userId: string, tutorId: string, query: PageQueryDto) {
    dateRange(query);
    return this.run(userId, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: TutorVideo[] }>>`SELECT tnm_private.tutor_video_published(${tutorId}::uuid,NULL::uuid,${JSON.stringify(query)}::jsonb) AS data`;
      return pageResult(row?.data ?? [], query);
    });
  }
  async publish(userId: string, id: string, operationId: string, published: boolean) {
    return this.run(userId, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: TutorVideo }>>`SELECT tnm_private.tutor_video_publication(${id}::uuid,${operationId}::uuid,${published}::boolean) AS data`;
      if (!row?.data) throw this.unavailable();
      return row.data;
    });
  }
  async remove(userId: string, id: string, operationId: string) {
    const result = await this.command<TutorVideo>(userId, 'remove', id, operationId, {});
    if (result.status === 'deleted') return result;
    let deleted = false;
    try { deleted = await this.cleanup(id); } catch (error) { this.logger.error(workerRetryDiagnostic('VIDEO_CLEANUP_RETRY', 'claim', error)); }
    // The final cleanup repeats after outstanding upload capabilities expire.
    return { ...result, cleanupPending: !deleted };
  }
  async moderation(userId: string, action: 'claim' | 'current' | 'viewed' | 'decide', id: string | null, operationId: string | null, payload: unknown) {
    return this.run(userId, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: unknown }>>`SELECT tnm_private.tutor_video_moderation_command(${action}::text,${id}::uuid,${operationId}::uuid,${JSON.stringify(payload)}::jsonb) AS data`;
      return row?.data ?? null;
    });
  }
  async reviewAccess(userId: string, taskId: string, leaseToken: string, range?: string, signal?: AbortSignal) {
    const authorize = () => this.run(userId, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: { storageKey: string; sha256: string; mimeType: string; sizeBytes: number; storageEtag: string | null } }>>`SELECT tnm_private.tutor_video_moderation_command('access'::text,${taskId}::uuid,NULL::uuid,${JSON.stringify({ leaseToken })}::jsonb) AS data`;
      if (!row?.data) throw this.unavailable();
      return { video: { id: taskId, status: 'pending_review', mimeType: row.data.mimeType, sizeBytes: row.data.sizeBytes },
        storageKey: row.data.storageKey, sha256: row.data.sha256, storageEtag: row.data.storageEtag, state: 'pending_review', expiresAt: '' };
    });
    const record = await authorize();
    return this.stream(record, range, signal, async () => {
      const current = await authorize();
      if (current.storageKey !== record.storageKey || current.storageEtag !== record.storageEtag) throw this.unavailable();
      await this.moderation(userId, 'viewed', taskId, null, { leaseToken });
    });
  }
  async decide(userId: string, taskId: string, body: TutorVideoReviewDto) {
    const result = await this.moderation(userId, 'decide', taskId, body.operationId,
      { leaseToken: body.leaseToken, decision: body.decision, reason: body.reason });
    if (body.decision !== 'rejected' || !result || typeof result !== 'object') return result;
    const id: unknown = Reflect.get(result, 'videoId');
    let deleted = false;
    if (typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id)) {
      try { deleted = await this.cleanup(id); } catch { this.logger.error('Rejected video deletion requires retry'); }
    }
    return { ...result, cleanupPending: !deleted };
  }
  private key(record: InternalVideo) {
    if (!record.storageKey || !opaqueKey.test(record.storageKey)) throw this.unavailable();
    return record.storageKey;
  }
  private async stream(record: InternalVideo, range: string | undefined, signal: AbortSignal | undefined, authorize: () => Promise<unknown>) {
    return privateVideoStream({ size: record.video.sizeBytes ?? 0, mimeType: record.video.mimeType ?? '',
      etag: record.storageEtag, range, signal, authorize, slots: this.playback,
      open: async (headers, abort) => {
        await this.assertPrivateBucket(abort);
        return this.request(`/storage/v1/object/${bucket}/${this.key(record)}`, { headers, signal: abort }, 600_000);
      } });
  }
  async cleanup(id: string | null = null): Promise<boolean> {
    if (this.cleaning) return false;
    this.cleaning = true;
    try {
      const claim = async (tx: Pick<Prisma.TransactionClient, '$queryRaw'>) => {
        const [row] = await tx.$queryRaw<Array<{ data: CleanupReference[] }>>`SELECT tnm_private.tutor_video_cleanup_claim(${id}::uuid) AS data`;
        return row?.data ?? [];
      };
      const records = id === null && !authRequestScope.getStore()
        ? await claim(this.prisma)
        : await this.run('', claim);
      if (!Array.isArray(records) || records.length > 10) throw this.unavailable();
      let completed = records.length > 0;
      for (const record of records) {
        if (!/^[a-f0-9-]{36}$/.test(record.id) || !/^[a-f0-9-]{36}$/.test(record.lease) || !opaqueKey.test(record.storageKey)) throw this.unavailable();
        let stage = 'storage_delete';
        try {
          await this.deleteObjectAndVerify(record.storageKey);
          stage = 'finalize';
          await this.run('', tx => tx.$executeRaw`SELECT tnm_private.tutor_video_cleanup_complete(${record.id}::uuid,${record.lease}::uuid)`);
        } catch (error) {
          completed = false;
          await this.run('', tx => tx.$executeRaw`SELECT tnm_private.tutor_video_cleanup_failed(${record.id}::uuid,${record.lease}::uuid)`)
            .catch(failure => this.logger.error(workerRetryDiagnostic('VIDEO_CLEANUP_LEASE_RECOVERY_PENDING', 'record_failure', failure)));
          this.logger.error(workerRetryDiagnostic('VIDEO_CLEANUP_RETRY', stage, error));
        }
      }
      return completed;
    } finally { this.cleaning = false; }
  }
}
