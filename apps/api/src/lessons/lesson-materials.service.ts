import { scheduleBackgroundWorker } from '../prisma/background-worker.js';
import { retryLessonRead } from './retry-lesson-read.js';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { assertScopedSession } from '../auth/auth-scope.js';
import { databaseErrorCode } from '../common/database-error.js';
import { PrivateUploadStorage } from '../common/private-upload-storage.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { learningFileProtocolRevision, SecurityScanGateService, type LearningScanInput } from '../security/security-scan-gate.service.js';

export const LESSON_MATERIAL_MAX_BYTES = 6 * 1024 * 1024;
export const LESSON_MATERIAL_KINDS = ['lesson_material', 'homework', 'reference'] as const;
type MaterialKind = typeof LESSON_MATERIAL_KINDS[number];
type MaterialUpload = { operationId: string; kind: MaterialKind; originalName: string; submissionDeadlineAt?: string };
type MaterialMetadata = { id: string; kind: MaterialKind; originalName: string; sizeBytes: number;
  readyAt: string | null; deadlineAt: string | null; onTime: boolean | null; submissionDeadlineAt: string | null };
type ObjectReference = { id: string; objectKey: string; sizeBytes: number; sha256: string; originalName: string;
  storageObjectId?: string | null; storageVersion?: string | null };
type UploadIntent = Pick<ObjectReference, 'id' | 'objectKey'> & {
  readyAt?: string | null; storageObjectId?: string | null; storageVersion?: string | null;
  allowUpload?: boolean;
};
type HomeworkRejection = { rejected: true; reason: 'deadline' | 'conflict' | 'verification'; intentId: string };
type HomeworkUpload = Pick<MaterialUpload, 'operationId' | 'originalName'>;
type HomeworkMutation = { operationId: string; expectedRevision: number };
type HomeworkAttempt = 'initial' | 'resubmission';
type HomeworkSubmissionState = { canSubmit: boolean; kind: HomeworkAttempt | null; awaitingGrade: boolean };
type HomeworkSubmission = { id: string; originalName: string; sizeBytes: number; submittedAt: string; readyAt: string;
  attemptKind: HomeworkAttempt; attemptNumber: number; contentRevision: number; tutorDownloadRequestedAt: string | null;
  grade: HomeworkGrade | null; canEdit: boolean; canDelete: boolean; canGrade: boolean };
type HomeworkReference = ObjectReference & { contentRevision: number; storageObjectId: string | null; storageVersion: string | null };
type HomeworkGrade = { score: number; feedback: string; gradedAt: string; revision: number };
type HomeworkGradeInput = Pick<HomeworkGrade, 'score' | 'feedback'> & { operationId: string; expectedRevision: number };
type MaterialAction = 'intent' | 'complete' | 'list' | 'download' | 'grade' | 'replace-intent' | 'delete' | 'download-check' | 'discard';
type CleanupTarget = { intentId: string } | { materialId: string };
type CleanupJob = { id: string; object_key: string };

function digest(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex');
}

function safeMetadata(row: MaterialMetadata): MaterialMetadata {
  const { id, kind, originalName, sizeBytes, readyAt, deadlineAt, onTime, submissionDeadlineAt } = row;
  return { id, kind, originalName, sizeBytes, readyAt, deadlineAt, onTime, submissionDeadlineAt };
}

export function materialAttachment(name: string) {
  // The header has an inert ASCII fallback and a UTF-8 filename parameter. Neither can carry control bytes or a path.
  const safe = Buffer.from(name, 'utf8').toString('utf8').replace(/[\u0000-\u001f\u007f/\\]/gu, '_').trim();
  const clean = !safe || safe === '.' || safe === '..' ? 'learning-material' : Array.from(safe).slice(0, 255).join('');
  const fallback = clean.replace(/[^A-Za-z0-9._ -]/gu, '_').replace(/^\.+/u, '') || 'learning-material';
  const utf8 = encodeURIComponent(clean).replace(/['()*]/gu, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${fallback}"; filename*=UTF-8''${utf8}`;
}

@Injectable()
export class LessonMaterialsService extends PrivateUploadStorage implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LessonMaterialsService.name);
  private cleanupTimer?: () => void;
  private cleanupRun?: Promise<void>;

  constructor(config: ConfigService, private readonly prisma: PrismaService, private readonly gate?: SecurityScanGateService) {
    super(config, 'lesson-materials-private', 'DOCUMENT');
  }

  onModuleInit() {
    if (this.config.get('HOMEWORK_STORAGE_SWEEP_ENABLED') === 'false') return;
    this.cleanupTimer = scheduleBackgroundWorker(() => this.scheduleCleanup(undefined, true), 60_000, 58_000);
  }

  async onModuleDestroy() {
    this.cleanupTimer?.();
    await this.cleanupRun;
  }

  private scheduleCleanup(target?: CleanupTarget, checkBacklog = false) {
    this.cleanupRun ??= this.cleanupHomework(target)
      .catch(() => this.logger.warn('Homework Storage cleanup will retry'))
      .then(async () => {
        if (!checkBacklog) return;
        const [status] = await this.prisma.$queryRaw<Array<{ overdue: boolean }>>`
          SELECT tnm_private.homework_storage_cleanup_overdue() AS overdue`;
        if (status?.overdue) this.logger.warn('Homework Storage cleanup has unresolved files older than six minutes');
      })
      .catch(() => this.logger.warn('Homework Storage cleanup status is temporarily unavailable'))
      .finally(() => { this.cleanupRun = undefined; });
  }

  private async cleanupHomework(target?: CleanupTarget) {
    const items = target && 'materialId' in target
      ? await this.prisma.$queryRaw<CleanupJob[]>`
        SELECT id, object_key FROM tnm_private.learning_material_cleanup_claim(${target.materialId}::uuid)`
      : await this.prisma.$queryRaw<CleanupJob[]>`
        SELECT id, object_key FROM tnm_private.homework_storage_cleanup_claim(${target?.intentId ?? null}::uuid)`;
    const removed = await Promise.allSettled(items.map(({ id, object_key }) => this.boundedFileWork(async () => {
      await this.deleteObjectAndVerify(object_key);
      const [row] = await this.prisma.$queryRaw<Array<{ acknowledged: boolean }>>`
        SELECT tnm_private.homework_storage_cleanup_ack(${id}::uuid,${object_key}::text) AS acknowledged`;
      if (!row?.acknowledged) throw this.unavailable();
    })));
    if (removed.some(result => result.status === 'rejected')) throw this.unavailable();
  }

  protected override unavailable() {
    return new ServiceUnavailableException({ code: 'LESSON_MATERIAL_STORAGE_UNAVAILABLE', message: 'Private lesson material storage is temporarily unavailable' });
  }

  private async command<T>(actor: AuthPrincipal, lessonId: string, action: MaterialAction,
    body: object, assignmentId?: string, gated = false, checkBlock?: LearningScanInput['object'], signal?: AbortSignal) {
    try {
      const result = await this.prisma.$transaction(async tx => {
        await assertScopedSession(tx, actor.userId);
        await tx.$executeRaw`SELECT set_config('tnm.actor_user_id', ${actor.userId}, true)`;
        if (gated) await tx.$executeRaw`SELECT set_config('tnm.learning_file_protocol_lesson', ${lessonId}, true),
          set_config('tnm.learning_file_protocol_revision', ${learningFileProtocolRevision}, true)`;
        if (checkBlock) {
          const [fence] = await tx.$queryRaw<Array<{ blocked: boolean }>>`
            SELECT tnm_private.learning_file_is_blocked(${checkBlock.fileId}::uuid,
              ${checkBlock.storageKey}::text,${checkBlock.objectVersion}::text) AS blocked`;
          if (fence?.blocked !== false) throw this.unavailable();
        }
        if (signal?.aborted) throw this.unavailable();
        const [row] = assignmentId
          ? await tx.$queryRaw<Array<{ data: T | HomeworkRejection | null }>>`
          SELECT tnm_private.homework_submission_command(${actor.userId}::uuid,${actor.sessionId}::uuid,${lessonId}::uuid,
            ${assignmentId}::uuid,${action},${JSON.stringify({ ...body, storageProtocol: 2 })}::jsonb) AS data`
          : gated ? await tx.$queryRaw<Array<{ data: T | null }>>`
          SELECT tnm_private.security_lesson_material_command(${actor.userId}::uuid,${actor.sessionId}::uuid,${lessonId}::uuid,${action},${JSON.stringify(body)}::jsonb) AS data`
          : await tx.$queryRaw<Array<{ data: T | null }>>`
          SELECT tnm_private.lesson_material_command(${actor.userId}::uuid,${actor.sessionId}::uuid,${lessonId}::uuid,${action},${JSON.stringify(body)}::jsonb) AS data`;
        if (!row?.data) throw new NotFoundException('Lesson material not found');
        return row.data;
      }, { maxWait: 5000, timeout: 15000 });
      // Commit the rejection and its cleanup record before returning the HTTP error.
      if (result && typeof result === 'object' && 'rejected' in result && result.rejected === true
        && 'reason' in result && 'intentId' in result && typeof result.intentId === 'string') {
        this.scheduleCleanup({ intentId: result.intentId });
        if (result.reason === 'deadline') throw this.homeworkClosed();
        if (result.reason === 'verification') throw new ConflictException({
          code: 'HOMEWORK_UPLOAD_VERIFICATION_FAILED', message: 'The saved file could not be verified. Select the file again.',
        });
        throw this.homeworkConflict();
      }
      return result as T;
    } catch (error) {
      const code = databaseErrorCode(error);
      if (code === 'LM011') throw new BadRequestException({
        code: 'HOMEWORK_DEADLINE_REQUIRED', message: 'Homework requires a future submissionDeadlineAt',
      });
      if (code === 'LM010') throw this.homeworkClosed();
      if (code === 'LM012') throw this.homeworkConflict(action === 'grade');
      if (code === 'LM013') throw new ConflictException({
        code: 'HOMEWORK_DOWNLOAD_REQUIRED', message: 'Download the current submission before grading it.',
      });
      if (code && ['LM001','TF001','22023','22007','22008'].includes(code)) throw new BadRequestException('Invalid lesson material');
      if (code === 'LM002' || code === 'TF002' || code === '42501') throw new ForbiddenException('Lesson material access denied');
      if (code === 'LM004' || code === 'TF003') throw new NotFoundException('Lesson material not found');
      if (code && ['LM009', 'TF004', '23505', '40001', '40P01'].includes(code)) {
        throw new ConflictException({ code: 'LESSON_MATERIAL_CONFLICT', message: 'Lesson material state changed or the upload request was already used' });
      }
      if (code && ['TF006', '42883', '42P01'].includes(code)) throw this.unavailable();
      throw error;
    }
  }

  private homeworkClosed() {
    return new ConflictException({ code: 'HOMEWORK_SUBMISSION_CLOSED', message: 'The homework submission deadline has passed' });
  }

  private homeworkConflict(grade = false) {
    return new ConflictException({ code: grade ? 'HOMEWORK_GRADE_CONFLICT' : 'HOMEWORK_SUBMISSION_CONFLICT',
      message: grade ? 'The grade changed. Reload the submission before saving.' : 'The submission changed. Reload the homework before retrying.' });
  }

  private objectUrl(key: string) {
    return `/storage/v1/object/${this.uploadBucket}/${this.storagePath(key)}`;
  }

  private async readVerified(key: string, sizeBytes: number, sha256: string, onMismatch?: () => Promise<unknown>, signal?: AbortSignal) {
    if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > LESSON_MATERIAL_MAX_BYTES || !/^[0-9a-f]{64}$/u.test(sha256)) {
      throw this.unavailable();
    }
    const response = await this.request(this.objectUrl(key), { signal });
    if (!response.ok) { await response.body?.cancel(); throw this.unavailable(); }
    const bytes = await this.bounded(response, sizeBytes).catch(async error => {
      if (error instanceof BadRequestException) await onMismatch?.();
      throw this.unavailable();
    });
    if (bytes.length !== sizeBytes || digest(bytes) !== sha256) {
      await onMismatch?.();
      throw this.unavailable();
    }
    return bytes;
  }

  async list(actor: AuthPrincipal, lessonId: string) {
    const result = await retryLessonRead(() =>
      this.command<{ items: MaterialMetadata[] }>(actor, lessonId, 'list', {}));
    return { items: result.items.map(safeMetadata) };
  }

  async upload(actor: AuthPrincipal, lessonId: string, input: MaterialUpload, file: Buffer | undefined, signal?: AbortSignal) {
    return safeMetadata(await this.saveFile<MaterialMetadata>(actor, lessonId, input, file, signal));
  }

  submitHomework(actor: AuthPrincipal, lessonId: string, assignmentId: string, input: HomeworkUpload,
    file: Buffer | undefined, signal?: AbortSignal) {
    return this.saveFile<HomeworkSubmission>(actor, lessonId, input, file, signal, assignmentId);
  }

  async replaceHomework(actor: AuthPrincipal, lessonId: string, assignmentId: string, submissionId: string,
    input: HomeworkUpload & HomeworkMutation, file: Buffer | undefined, signal?: AbortSignal) {
    const receipt = await this.saveFile<HomeworkSubmission>(actor, lessonId, input, file, signal, assignmentId, submissionId);
    this.scheduleCleanup();
    return receipt;
  }

  async deleteHomework(actor: AuthPrincipal, lessonId: string, assignmentId: string, submissionId: string, input: HomeworkMutation) {
    const receipt = await this.command<{ id: string; deletedAt: string }>(actor, lessonId, 'delete', { ...input, submissionId }, assignmentId);
    this.scheduleCleanup();
    return receipt;
  }

  async listHomework(actor: AuthPrincipal, lessonId: string, assignmentId: string, page: number, limit: number) {
    const { items, submissionState } = await this.command<{ items: HomeworkSubmission[]; submissionState: HomeworkSubmissionState }>(actor, lessonId, 'list',
      { limit: limit + 1, offset: (page - 1) * limit }, assignmentId);
    return { items: items.slice(0, limit), page, limit, hasMore: items.length > limit, submissionState };
  }

  saveHomeworkGrade(actor: AuthPrincipal, lessonId: string, assignmentId: string, submissionId: string, input: HomeworkGradeInput) {
    return this.command<HomeworkGrade>(actor, lessonId, 'grade', { ...input, submissionId, feedback: input.feedback.trim() }, assignmentId);
  }

  private async saveFile<T>(actor: AuthPrincipal, lessonId: string, input: MaterialUpload | HomeworkUpload | (HomeworkUpload & HomeworkMutation),
    file: Buffer | undefined, signal?: AbortSignal, assignmentId?: string, submissionId?: string) {
    if (!Buffer.isBuffer(file) || file.length < 1 || file.length > LESSON_MATERIAL_MAX_BYTES) {
      throw new BadRequestException('A nonempty file of at most 6 MiB is required');
    }
    const originalName = input.originalName.trim();
    if (!originalName || /[\u0000-\u001f\u007f/\\]/u.test(originalName)) throw new BadRequestException('Invalid lesson material filename');
    const sizeBytes = file.length;
    const sha256 = digest(file);
    const { operationId } = input;
    const payload = { ...input, originalName, sizeBytes, sha256, ...(submissionId && { submissionId }) };
    const intentAction = submissionId ? 'replace-intent' : 'intent';
    const gated = await this.gate?.scope(lessonId, actor.userId, 'upload') === true;
    if (signal?.aborted) throw this.unavailable();
    const secureMaterial = gated && !assignmentId;
    const intentFor = (outcome?: boolean) => this.command<UploadIntent>(actor, lessonId, intentAction,
      assignmentId && outcome !== undefined ? { ...payload, uploadOutcomeUnknown: outcome } : payload, assignmentId, gated);
    let intent = await intentFor();
    let guard: LearningScanInput | undefined;
    if (!intent.readyAt) {
      await this.boundedFileWork(async () => {
        if (assignmentId && !intent.storageObjectId && intent.allowUpload !== true) throw this.unavailable();
        await this.assertPrivateBucket(signal);
        if (!intent.storageObjectId) {
          let uploadOutcomeUnknown = true;
          // A retry cannot overwrite a saved object. Look up the actual object after an uncertain response.
          try {
            const response = await this.request(this.objectUrl(intent.objectKey), {
              method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'x-upsert': 'false' }, body: new Uint8Array(file!), signal,
            });
            uploadOutcomeUnknown = !response.ok;
            await response.body?.cancel();
          } catch (error) {
            if (!(error instanceof ServiceUnavailableException)) throw error;
          }
          if (assignmentId || gated) {
            intent = await intentFor(uploadOutcomeUnknown);
            if (!intent.readyAt && !intent.storageObjectId) throw this.unavailable();
          }
        }
        if (!intent.readyAt) {
          const onMismatch = assignmentId ? () => this.command<never>(actor, lessonId, 'discard', {
            operationId, storageObjectId: intent.storageObjectId, storageVersion: intent.storageVersion,
          }, assignmentId, gated) : undefined;
          if (gated) {
            const ref = { ...intent, id: submissionId ?? intent.id, sizeBytes, sha256, originalName };
            guard = this.scanInput(actor, lessonId, ref, async () => {
              const current = await intentFor();
              return !current.readyAt && current.id === intent.id && current.objectKey === intent.objectKey
                && current.storageObjectId === ref.storageObjectId && current.storageVersion === ref.storageVersion;
            }, signal, onMismatch);
          } else await this.readVerified(intent.objectKey, sizeBytes, sha256, onMismatch, signal);
        }
      }, signal);
    }
    // Stop retaining the multipart body once immutable Storage owns the bytes.
    file = undefined;
    if (guard) {
      try {
        const receipt = await this.gate!.upload(guard);
        await receipt.check();
      } catch (error) {
        const response = error instanceof BadRequestException ? error.getResponse() : undefined;
        const code = response && typeof response === 'object' ? Reflect.get(response, 'code') : undefined;
        if (code === 'FILE_SCAN_INFECTED' || code === 'FILE_SCAN_UNSCANNABLE' || code === 'FILE_SCAN_LIMIT_EXCEEDED') {
          const proof = { storageObjectId: intent.storageObjectId, storageVersion: intent.storageVersion };
          try {
            await this.command(actor, lessonId, 'discard', assignmentId ? { operationId, ...proof } : { ...payload, ...proof },
              assignmentId, gated);
            if (!assignmentId) this.scheduleCleanup({ materialId: intent.id });
          } catch (cleanupError) {
            // Homework commits its terminal rejection and schedules exact-object cleanup before mapping to HTTP 409.
            const detail = cleanupError instanceof ConflictException && cleanupError.getResponse();
            if (!detail || typeof detail !== 'object' || Reflect.get(detail, 'code') !== 'HOMEWORK_UPLOAD_VERIFICATION_FAILED') throw cleanupError;
          }
        }
        throw error;
      }
    }
    if (signal?.aborted) throw this.unavailable();
    return this.command<T>(actor, lessonId, 'complete', assignmentId || secureMaterial
      ? { operationId, storageObjectId: intent.storageObjectId, storageVersion: intent.storageVersion }
      : { operationId }, assignmentId, gated, guard?.object, signal);
  }

  async download(actor: AuthPrincipal, lessonId: string, materialId: string, signal?: AbortSignal) {
    const gated = await this.gate?.scope(lessonId, actor.userId) === true;
    const authorize = () => this.command<ObjectReference>(actor, lessonId, 'download', { materialId }, undefined, gated);
    return this.deliverFile(actor, lessonId, await authorize(), authorize, gated, signal);
  }

  async downloadHomework(actor: AuthPrincipal, lessonId: string, assignmentId: string, submissionId: string, signal?: AbortSignal) {
    const gated = await this.gate?.scope(lessonId, actor.userId) === true;
    const reference = await this.command<HomeworkReference>(actor, lessonId, 'download', { materialId: submissionId }, assignmentId, gated);
    return this.deliverFile(actor, lessonId, reference, async () => {
      const current = await this.command<HomeworkReference>(actor, lessonId, 'download-check',
        { submissionId, contentRevision: reference.contentRevision }, assignmentId, gated);
      if (current.contentRevision !== reference.contentRevision || current.storageObjectId !== reference.storageObjectId
        || current.storageVersion !== reference.storageVersion) throw this.homeworkConflict();
      return current;
    }, gated, signal);
  }

  private scanInput(actor: AuthPrincipal, lessonId: string, ref: ObjectReference, verify: () => Promise<boolean>,
    signal?: AbortSignal, onMismatch?: () => Promise<unknown>): LearningScanInput {
    if (!ref.storageObjectId || !ref.storageVersion) throw this.unavailable();
    return { lessonId, actorAccountId: actor.userId, signal, object: { fileId: ref.id, storageKey: ref.objectKey,
      objectVersion: JSON.stringify([ref.storageObjectId, ref.storageVersion]), sha256: ref.sha256, sizeBytes: ref.sizeBytes },
    read: signal => this.boundedFileWork(async () => {
      await this.assertPrivateBucket(signal);
      return this.readVerified(ref.objectKey, ref.sizeBytes, ref.sha256, onMismatch, signal);
    }, signal),
    verify: async signal => {
      signal.throwIfAborted();
      const valid = await verify();
      signal.throwIfAborted();
      return valid;
    } };
  }

  private async deliverFile(actor: AuthPrincipal, lessonId: string, reference: ObjectReference,
    authorize: () => Promise<ObjectReference>, gated: boolean, signal?: AbortSignal) {
    const recheck = async () => {
      const current = await authorize();
      if (current.id !== reference.id || current.objectKey !== reference.objectKey || current.sha256 !== reference.sha256
        || current.sizeBytes !== reference.sizeBytes || current.storageObjectId !== reference.storageObjectId
        || current.storageVersion !== reference.storageVersion) throw this.unavailable();
      return current;
    };
    let authorized = reference;
    const receipt = gated ? await this.gate!.download(this.scanInput(actor, lessonId, reference, async () => {
      authorized = await recheck();
      return true;
    }, signal)) : undefined;
    if (receipt) {
      // Cold scans already read and validated the exact immutable bytes. A
      // cache hit contains metadata only and still requires a private read.
      const bytes = receipt.bytes ?? await this.boundedFileWork(async () => {
        await this.assertPrivateBucket(receipt.signal);
        return this.readVerified(reference.objectKey, reference.sizeBytes, reference.sha256, undefined, receipt.signal);
      }, receipt.signal).catch(error => {
        receipt.reportReadFailure?.();
        throw error;
      });
      await receipt.check();
      if (signal?.aborted) throw this.unavailable();
      return { bytes, disposition: materialAttachment(authorized.originalName) };
    }
    return this.boundedFileWork(async () => {
      await this.assertPrivateBucket(signal);
      const bytes = await this.readVerified(reference.objectKey, reference.sizeBytes, reference.sha256, undefined, signal);
      const current = await recheck();
      if (signal?.aborted) throw this.unavailable();
      return { bytes, disposition: materialAttachment(current.originalName) };
    }, signal);
  }
}
