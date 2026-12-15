import { lockScopedSession } from '../auth/auth-scope.js';
import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException, ServiceUnavailableException, UnprocessableEntityException, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createReadStream } from 'node:fs';
import { lstat, mkdtemp, open, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { databaseErrorCode } from '../common/database-error.js';
import { PrivateUploadStorage } from '../common/private-upload-storage.js';
import type { Prisma } from '../generated/prisma/client.js';
import { workerRetryDiagnostic } from '../prisma/background-worker.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { prepareVideoFile, videoMaximumBytes } from './video-content.js';

interface Job { id: string; videoId: string; userId: string; operationId: string; rawKey: string; canonicalKey: string; mimeType: string; sizeBytes: number; lease: string }
interface JobStatus { state: string; result?: Record<string, unknown>; errorCode?: string }
const bucket = 'tutor-videos-private';
const keyPattern = /^[a-f0-9-]{36}\/[a-f0-9-]{36}$/;
const pending = () => new ServiceUnavailableException({ code: 'VIDEO_PROCESSING_PENDING', message: 'Video processing is pending; retry confirmation with the same operationId' });
type QueueMetrics = { queued: number; running: number; succeeded: number; dead: number };

@Injectable()
export class VideoProcessingService extends PrivateUploadStorage implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(VideoProcessingService.name);
  private timer?: ReturnType<typeof setInterval>;
  private working = false;
  private stopped = false;
  private nextCleanupAt = 0;
  private nextJanitorAt = 0;
  private reportedDead = 0;
  private nextDeadWarningAt = 0;
  private activeWork?: Promise<void>;
  private readonly confirmations = new Map<string, Promise<Record<string, unknown>>>();
  constructor(private readonly prisma: PrismaService, config: ConfigService) { super(config, bucket, 'VIDEO'); }

  onModuleInit() {
    if (String(this.config.get('VIDEO_PROCESSING_WORKER_ENABLED') ?? 'true') === 'false') return;
    this.nextCleanupAt = Date.now() + 16_000;
    this.timer = setInterval(() => { void this.tick(); }, 1000);
    this.timer.unref();
    void this.tick();
  }
  async onModuleDestroy() {
    this.stopped = true; if (this.timer) clearInterval(this.timer);
    await this.activeWork;
  }

  private async run<T>(userId: string, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    try {
      return await this.prisma.$transaction(async tx => {
        await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${userId},true)`;
        await lockScopedSession(tx, userId);
        return work(tx);
      }, { maxWait: 3000, timeout: 5000 });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const code = databaseErrorCode(error);
      if (['TV002', 'TC002', '42501'].includes(code ?? '')) throw new ForbiddenException({ code: 'VIDEO_ACCESS_DENIED' });
      if (['TV003', 'TC003'].includes(code ?? '')) throw new NotFoundException({ code: 'VIDEO_NOT_FOUND' });
      if (code === '22023') throw new BadRequestException({ code: 'VIDEO_INPUT_INVALID' });
      if (['TC004', '23505', '40001', '40P01'].includes(code ?? '')) throw new ConflictException({ code: 'VIDEO_STATE_CONFLICT' });
      throw new ServiceUnavailableException({ code: 'VIDEO_DATABASE_UNAVAILABLE', message: 'Video processing is temporarily unavailable' }, { cause: error });
    }
  }

  enqueueAndWait(userId: string, id: string, operationId: string, timeoutMs = 15_000): Promise<Record<string, unknown>> {
    const key = `${userId}:${id}:${operationId}`;
    const existing = this.confirmations.get(key); if (existing) return existing;
    if (this.confirmations.size >= 100) return Promise.reject(pending());
    const work = this.waitForResult(userId, id, operationId, timeoutMs);
    this.confirmations.set(key, work);
    void work.finally(() => { this.confirmations.delete(key); }).catch(() => undefined);
    return work;
  }

  private async waitForResult(userId: string, id: string, operationId: string, timeoutMs: number) {
    let status = await this.run(userId, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: JobStatus }>>`SELECT tnm_private.tutor_video_processing_enqueue(${id}::uuid,${operationId}::uuid) AS data`;
      return row?.data;
    });
    const deadline = Date.now() + Math.min(Math.max(timeoutMs, 0), 15_000);
    let intervalMs = 250;
    // Enqueuing never starts a decoder on the HTTP stack. The bounded worker polls independently.
    while (status && !['succeeded', 'dead'].includes(status.state) && Date.now() < deadline) {
      await delay(Math.min(intervalMs, Math.max(0, deadline - Date.now())));
      intervalMs = Math.min(intervalMs * 2, 2000);
      if (Date.now() >= deadline) break;
      status = await this.run(userId, async tx => {
        const [row] = await tx.$queryRaw<Array<{ data: JobStatus }>>`SELECT tnm_private.tutor_video_processing_status(${id}::uuid,${operationId}::uuid) AS data`;
        return row?.data;
      });
    }
    if (status?.state === 'succeeded' && status.result) return status.result;
    if (status?.state === 'dead') {
      if (status.errorCode === 'VIDEO_TOO_LARGE') throw new BadRequestException({ code: status.errorCode });
      if (status.errorCode === 'VIDEO_CONTENT_INVALID') throw new UnprocessableEntityException({ code: status.errorCode, message: 'Upload must contain a valid MP4, WebM or MOV video, at most five minutes long' });
      throw new ServiceUnavailableException({ code: 'VIDEO_PROCESSING_FAILED', message: 'Video processing failed after bounded retries' });
    }
    throw pending();
  }

  tick(): Promise<void> {
    if (this.working || this.stopped) return Promise.resolve();
    this.working = true;
    this.activeWork = this.work();
    return this.activeWork;
  }

  private async work() {
    let stage = 'temporary_file_cleanup';
    try {
      if (Date.now() >= this.nextJanitorAt) {
        this.nextJanitorAt = Date.now() + 3_600_000;
        await this.cleanupTemporaryFiles();
      }
      stage = 'claim';
      // Worker grants authorize this atomic statement. The claim function never reads the actor setting.
      const [claim] = await this.prisma.$queryRaw<Array<{ data: Job | null }>>`SELECT tnm_private.tutor_video_processing_claim() AS data`;
      const job = claim?.data;
      stage = 'process';
      if (job && !this.stopped) await this.process(job);
      if (!job && Date.now() >= this.nextCleanupAt) {
        this.nextCleanupAt = Date.now() + 60_000;
        stage = 'orphan_claim';
        await this.cleanupObjects();
        stage = 'queue_metrics';
        const metrics = await this.metrics();
        if (metrics.dead > 0 && (metrics.dead !== this.reportedDead || Date.now() >= this.nextDeadWarningAt)) {
          this.logger.warn(`Video processing dead letters: ${metrics.dead}; queued: ${metrics.queued}; running: ${metrics.running}`);
          this.nextDeadWarningAt = Date.now() + 15 * 60_000;
        }
        this.reportedDead = metrics.dead;
      }
    } catch (error) { this.logger.error(workerRetryDiagnostic('VIDEO_WORKER_RETRY', stage, error)); }
    finally { this.working = false; }
  }

  private async process(job: Job) {
    let directory: string | undefined;
    // Include pre-decode I/O and reserve upload/HEAD/commit time inside the five-minute lease.
    const deadline = Date.now() + 225_000;
    try {
      if (!keyPattern.test(job.rawKey) || !keyPattern.test(job.canonicalKey) || job.rawKey === job.canonicalKey) throw this.unavailable();
      await this.assertPrivateBucket();
      if (!/^[a-f0-9-]{36}$/.test(job.id) || !/^[a-f0-9-]{36}$/.test(job.lease)) throw this.unavailable();
      directory = await mkdtemp(join(tmpdir(), `tnm-video-job-${job.id}-${job.lease}-`));
      const path = join(directory, 'input');
      const response = await this.request(`/storage/v1/object/${bucket}/${job.rawKey}`);
      if (!response.ok) { await response.body?.cancel(); throw this.unavailable(); }
      await this.download(response, path, Number(job.sizeBytes));
      const { path: canonicalPath, ...actual } = await prepareVideoFile(path, job.mimeType, Number(job.sizeBytes), {
        ffprobePath: this.config.get<string>('FFPROBE_PATH'), ffmpegPath: this.config.get<string>('FFMPEG_PATH'),
        deadline,
      });
      // Upload the exact decoded local snapshot to a key never included in a client grant.
      const upload: RequestInit & { duplex: 'half' } = {
        method: 'POST', headers: { 'Content-Type': actual.mimeType, 'Content-Length': String(actual.sizeBytes), 'x-upsert': 'false' },
        body: createReadStream(canonicalPath) as unknown as BodyInit, duplex: 'half',
      };
      const uploaded = await this.request(`/storage/v1/object/${bucket}/${job.canonicalKey}`, upload);
      await uploaded.body?.cancel();
      if (!uploaded.ok) throw this.unavailable();
      const metadata = await this.request(`/storage/v1/object/${bucket}/${job.canonicalKey}`, { method: 'HEAD' });
      await metadata.body?.cancel();
      const storageEtag = metadata.headers.get('etag');
      if (!metadata.ok || !storageEtag || /[\r\n]/.test(storageEtag) || Number(metadata.headers.get('content-length')) !== actual.sizeBytes) throw this.unavailable();
      await this.run(job.userId, async tx => {
        await tx.$queryRaw`SELECT tnm_private.tutor_video_processing_complete(${job.id}::uuid,${job.lease}::uuid,${JSON.stringify({ ...actual, storageEtag })}::jsonb)`;
      });
      // Keep the durable expiry cleanup record: an old upload grant may recreate the raw key.
      try { await this.deleteObjectAndVerify(job.rawKey); }
      catch (error) { this.logger.error(workerRetryDiagnostic('VIDEO_RAW_CLEANUP_RETRY', 'storage_delete', error)); }
    } catch (error) {
      const response = error instanceof HttpException ? error.getResponse() : null;
      const errorCode = response && typeof response === 'object' && 'code' in response && typeof response.code === 'string' ? response.code : 'VIDEO_PROCESSOR_UNAVAILABLE';
      const retryable = !(error instanceof HttpException) || error.getStatus() >= 500 || error.getStatus() === 409;
      if (retryable) this.logger.error(workerRetryDiagnostic('VIDEO_PROCESSING_RETRY', 'process', error));
      await this.run(job.userId, async tx => {
        await tx.$executeRaw`SELECT tnm_private.tutor_video_processing_failed(${job.id}::uuid,${job.lease}::uuid,${errorCode}::text,${retryable}::boolean)`;
      }).catch(error => this.logger.error(workerRetryDiagnostic('VIDEO_JOB_LEASE_RECOVERY_PENDING', 'record_failure', error)));
    } finally {
      if (directory) await rm(directory, { recursive: true, force: true }).catch(() => this.logger.error('Video temporary file removal failed'));
    }
  }

  private async download(response: Response, path: string, expectedSize: number) {
    const reader = response.body?.getReader();
    if (!reader) throw this.unavailable();
    const file = await open(path, 'wx', 0o600); let size = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read(); if (done) break;
        size += value.length;
        if (size > videoMaximumBytes) throw new BadRequestException({ code: 'VIDEO_TOO_LARGE' });
        if (size > expectedSize) throw new UnprocessableEntityException({ code: 'VIDEO_CONTENT_INVALID' });
        let offset = 0;
        while (offset < value.length) offset += (await file.write(value, offset, value.length - offset)).bytesWritten;
      }
      if (size !== expectedSize) throw new UnprocessableEntityException({ code: 'VIDEO_CONTENT_INVALID' });
    } finally { await file.close(); await reader.cancel().catch(() => undefined); }
  }

  private async cleanupObjects() {
    const [claim] = await this.prisma.$queryRaw<Array<{ data: Array<{ key: string; lease: string }> }>>`SELECT tnm_private.tutor_video_processing_cleanup_claim() AS data`;
    const objects = claim?.data ?? [];
    if (!Array.isArray(objects) || objects.length > 2) throw this.unavailable();
    for (const object of objects) {
      if (!keyPattern.test(object.key)) throw this.unavailable();
      let stage = 'storage_delete';
      try {
        await this.deleteObjectAndVerify(object.key);
        stage = 'finalize';
        await this.prisma.$executeRaw`SELECT tnm_private.tutor_video_processing_cleanup_complete(${object.key}::text,${object.lease}::uuid)`;
      } catch (error) { this.logger.error(workerRetryDiagnostic('VIDEO_ORPHAN_CLEANUP_RETRY', stage, error)); }
    }
  }

  async metrics(): Promise<QueueMetrics> {
    const [row] = await this.prisma.$queryRaw<Array<{ data: QueueMetrics }>>`SELECT tnm_private.tutor_video_processing_metrics() AS data`;
    if (!row?.data) throw this.unavailable();
    return row.data;
  }

  private async cleanupTemporaryFiles() {
    const root = resolve(tmpdir()); let removed = 0;
    const entries = await readdir(root, { withFileTypes: true });
    for (const entry of entries) {
      if (removed >= 30) break;
      if (!entry.isDirectory() || !/^tnm-video-job-[a-f0-9-]{36}-[a-f0-9-]{36}-[A-Za-z0-9]{6}$/.test(entry.name)) continue;
      const path = resolve(root, entry.name);
      if (dirname(path) !== root) continue;
      const info = await lstat(path).catch(() => null);
      // Thirty minutes exceeds the five-minute lease and every bounded processor/network timeout.
      if (!info || info.isSymbolicLink() || Date.now() - info.mtimeMs < 30 * 60_000) continue;
      await rm(path, { recursive: true, force: true }).catch(() => this.logger.error('Stale video temporary file removal failed'));
      removed++;
    }
  }
}
