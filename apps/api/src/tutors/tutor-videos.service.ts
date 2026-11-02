import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException, ServiceUnavailableException, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import { databaseErrorCode } from '../common/database-error.js';
import { PrivateUploadStorage } from '../common/private-upload-storage.js';
import { dateRange, pageResult, type PageQueryDto } from '../common/read-api.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { TutorVideoReviewDto, TutorVideoUploadIntentDto } from './dto/tutor-video.dto.js';
import { videoContent, videoMaximumBytes } from './video-content.js';

const bucket = 'tutor-videos-private';
const opaqueKey = /^[a-f0-9-]{36}\/[a-f0-9-]{36}$/;
export interface TutorVideo {
  id: string; title?: string | null; status: string; mimeType: string | null; sizeBytes: number | null;
  durationSeconds?: number | null; published?: boolean; [key: string]: unknown;
}
interface InternalVideo { video: TutorVideo; storageKey: string | null; state: string; expiresAt: string; sha256?: string | null }
interface CleanupReference { id: string; storageKey: string; lease: string }

@Injectable()
export class TutorVideosService extends PrivateUploadStorage implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TutorVideosService.name);
  private timer?: ReturnType<typeof setInterval>;
  private cleaning = false;
  constructor(private readonly prisma: PrismaService, config: ConfigService) { super(config, bucket, 'VIDEO'); }
  onModuleInit() {
    this.timer = setInterval(() => { void this.cleanup().catch(() => this.logger.error('Video deletion requires retry')); }, 60_000);
    this.timer.unref();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  private async run<T>(userId: string, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    try {
      return await this.prisma.$transaction(async tx => {
        await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${userId},true)`;
        return work(tx);
      }, { maxWait: 3000, timeout: 15_000 });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const code = databaseErrorCode(error);
      if (['TV002', 'TC002', '42501'].includes(code ?? '')) throw new ForbiddenException({ code: 'VIDEO_ACCESS_DENIED', message: 'Video access denied' });
      if (['TV003', 'TC003'].includes(code ?? '')) throw new NotFoundException({ code: 'VIDEO_NOT_FOUND', message: 'Video not found' });
      if (code === '22023') throw new BadRequestException({ code: 'VIDEO_INPUT_INVALID', message: 'Invalid video input' });
      if (['TV004', 'TV005', 'TC004', '23505', '23514', '40001', '40P01'].includes(code ?? '')) throw new ConflictException({ code: 'VIDEO_STATE_CONFLICT', message: 'Video state changed; refresh before retrying' });
      throw new ServiceUnavailableException({ code: 'VIDEO_DATABASE_UNAVAILABLE', message: 'Videos are temporarily unavailable' });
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
    const record = await this.command<InternalVideo>(userId, 'inspect', id, null, {});
    if (!['pending_upload', 'processing'].includes(record.state)) return this.command<TutorVideo>(userId, 'confirm', id, operationId,
      { mimeType: record.video.mimeType, sizeBytes: record.video.sizeBytes, sha256: record.sha256, durationSeconds: record.video.durationSeconds });
    await this.assertPrivateBucket();
    const response = await this.request(`/storage/v1/object/${bucket}/${this.key(record)}`);
    if (!response.ok) {
      if (await this.objectMissing(response)) throw new ConflictException({ code: 'VIDEO_OBJECT_MISSING', message: 'Upload has not arrived; retry the upload' });
      throw this.unavailable();
    }
    const bytes = await this.bounded(response, videoMaximumBytes);
    const actual = await videoContent(bytes, record.video.mimeType ?? '', record.video.sizeBytes ?? 0,
      { ffprobePath: this.config.get<string>('FFPROBE_PATH'), ffmpegPath: this.config.get<string>('FFMPEG_PATH') });
    return this.command<TutorVideo>(userId, 'confirm', id, operationId, actual);
  }
  async access(userId: string, id: string, tutorId?: string, range?: string) {
    const action = tutorId ? 'learner_access' : 'access';
    const payload = tutorId ? { tutorId } : {};
    const record = await this.command<InternalVideo>(userId, action, id, null, payload);
    const bytes = await this.readVideo(record);
    await this.command<InternalVideo>(userId, action, id, null, payload);
    return this.range(bytes, record.video.mimeType ?? '', range);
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
    try { deleted = await this.cleanup(id); } catch { this.logger.error('Video deletion requires retry'); }
    // The final cleanup repeats after outstanding upload capabilities expire.
    return { ...result, cleanupPending: !deleted };
  }
  async moderation(userId: string, action: 'claim' | 'current' | 'viewed' | 'decide', id: string | null, operationId: string | null, payload: unknown) {
    return this.run(userId, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: unknown }>>`SELECT tnm_private.tutor_video_moderation_command(${action}::text,${id}::uuid,${operationId}::uuid,${JSON.stringify(payload)}::jsonb) AS data`;
      return row?.data ?? null;
    });
  }
  async reviewAccess(userId: string, taskId: string, leaseToken: string, range?: string) {
    const record = await this.run(userId, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: { storageKey: string; sha256: string; mimeType: string; sizeBytes: number } }>>`SELECT tnm_private.tutor_video_moderation_command('access'::text,${taskId}::uuid,NULL::uuid,${JSON.stringify({ leaseToken })}::jsonb) AS data`;
      if (!row?.data) throw this.unavailable();
      return { video: { id: taskId, status: 'pending_review', mimeType: row.data.mimeType, sizeBytes: row.data.sizeBytes },
        storageKey: row.data.storageKey, sha256: row.data.sha256, state: 'pending_review', expiresAt: '' };
    });
    const bytes = await this.readVideo(record);
    const result = this.range(bytes, record.video.mimeType ?? '', range);
    // Revalidate assignment after Storage I/O before returning any private bytes.
    await this.moderation(userId, 'viewed', taskId, null, { leaseToken });
    return result;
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
  private async readVideo(record: InternalVideo) {
    await this.assertPrivateBucket();
    const response = await this.request(`/storage/v1/object/${bucket}/${this.key(record)}`);
    if (!response.ok) { await response.body?.cancel(); throw this.unavailable(); }
    const bytes = await this.bounded(response, videoMaximumBytes);
    if (!record.sha256 || createHash('sha256').update(bytes).digest('hex') !== record.sha256
      || bytes.length !== record.video.sizeBytes || !['video/mp4', 'video/webm'].includes(record.video.mimeType ?? '')) throw this.unavailable();
    return bytes;
  }
  private range(bytes: Buffer, mimeType: string, requested?: string) {
    let start = 0; let end = bytes.length - 1;
    if (requested) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(requested);
      if (!match || (!match[1] && !match[2])) throw new HttpException({ code: 'VIDEO_RANGE_INVALID', message: 'Invalid byte range', sizeBytes: bytes.length }, 416);
      if (!match[1]) start = Math.max(0, bytes.length - Number(match[2]));
      else { start = Number(match[1]); if (match[2]) end = Math.min(Number(match[2]), end); }
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= bytes.length
        || (!match[1] && Number(match[2]) === 0)) throw new HttpException({ code: 'VIDEO_RANGE_INVALID', message: 'Invalid byte range', sizeBytes: bytes.length }, 416);
    }
    return { buffer: bytes.subarray(start, end + 1), mimeType, status: requested ? 206 : 200,
      ...(requested ? { contentRange: `bytes ${start}-${end}/${bytes.length}` } : {}) };
  }
  async cleanup(id: string | null = null): Promise<boolean> {
    if (this.cleaning) return false;
    this.cleaning = true;
    try {
      const records = await this.run('', async tx => {
        const [row] = await tx.$queryRaw<Array<{ data: CleanupReference[] }>>`SELECT tnm_private.tutor_video_cleanup_claim(${id}::uuid) AS data`;
        return row?.data ?? [];
      });
      if (!Array.isArray(records) || records.length > 10) throw this.unavailable();
      let completed = records.length > 0;
      for (const record of records) {
        if (!/^[a-f0-9-]{36}$/.test(record.id) || !/^[a-f0-9-]{36}$/.test(record.lease) || !opaqueKey.test(record.storageKey)) throw this.unavailable();
        try {
          await this.deleteObjectAndVerify(record.storageKey);
          await this.run('', tx => tx.$executeRaw`SELECT tnm_private.tutor_video_cleanup_complete(${record.id}::uuid,${record.lease}::uuid)`);
        } catch {
          completed = false;
          await this.run('', tx => tx.$executeRaw`SELECT tnm_private.tutor_video_cleanup_failed(${record.id}::uuid,${record.lease}::uuid)`)
            .catch(() => this.logger.error('Video deletion lease will retry after expiry'));
          this.logger.error('Video deletion requires retry');
        }
      }
      return completed;
    } finally { this.cleaning = false; }
  }
}
