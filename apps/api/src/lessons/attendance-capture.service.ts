import { authRequestScope, lockScopedSession } from '../auth/auth-scope.js';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { databaseErrorCode } from '../common/database-error.js';
import { withMutationReceipt } from '../common/mutation-receipt.js';
import { PrivateUploadStorage } from '../common/private-upload-storage.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  attendanceImages,
  attendancePhoto,
  type AttendanceStamp,
} from './attendance-images.js';

interface Capture extends AttendanceStamp {
  captureId: string;
  evidenceId: string;
  captureNonce: string;
  expiresAt: string;
  state: string;
  attemptCount: number;
  gpsRequired: boolean;
  gpsReady: boolean;
  geofencePassed: boolean;
  originalKey: string;
  watermarkKey: string;
  originalSha256: string | null;
  pixelSha256: string | null;
  originalSize: number | null;
  originalEtag: string | null;
  processingLease: string | null;
  result: Record<string, unknown> | null;
  gpsAttempts: unknown[];
  anomalyFlags: string[];
}
interface CaptureInput {
  operationId: string;
  captureId?: string;
  captureNonce?: string;
  eventType?: string;
  groupRevision?: string;
  outcome?: string;
  latitude?: number;
  longitude?: number;
  accuracyM?: number;
}
const keyPattern = /^[a-f0-9-]{36}\/[a-f0-9-]{36}(?:\.watermark)?\.png$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

@Injectable()
export class AttendanceCaptureService
  extends PrivateUploadStorage
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(AttendanceCaptureService.name);
  private timer?: ReturnType<typeof setInterval>;
  private activeCleanup?: Promise<void>;
  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
  ) {
    super(config, 'lesson-evidence-private', 'DOCUMENT');
  }
  onModuleInit() {
    if (this.config.get('ATTENDANCE_CLEANUP_ENABLED') === 'false') return;
    this.timer = setInterval(() => {
      if (!this.activeCleanup)
        this.activeCleanup = this.cleanup()
          .then(() => undefined)
          .catch(() => {
            this.logger.error('Attendance capture cleanup requires retry');
          })
          .finally(() => {
            this.activeCleanup = undefined;
          });
    }, 60000);
    this.timer.unref();
  }
  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    await this.activeCleanup;
  }
  protected override unavailable() {
    return new ServiceUnavailableException({
      code: 'ATTENDANCE_STORAGE_UNAVAILABLE',
      message:
        'Private attendance storage is temporarily unavailable; retry the same capture',
    });
  }
  private async run<T>(
    actor: string,
    work: (tx: Prisma.TransactionClient) => Promise<T>,
    lesson?: string,
  ) {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor},true)`;
          if (lesson && authRequestScope.getStore()) {
            // Attendance SQL locks Tutor and Learner in UUID order before the lesson row.
            await tx.$queryRaw`SELECT u.id FROM public.users u WHERE u.id=${actor}::uuid OR u.id IN (
              SELECT l.learner_id FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
              WHERE l.id=${lesson}::uuid AND t.user_id=${actor}::uuid
            ) ORDER BY u.id FOR UPDATE OF u`;
          }
          await lockScopedSession(tx, actor);
          return work(tx);
        },
        { maxWait: 5000, timeout: 15000 },
      );
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const code = databaseErrorCode(error);
      if (code === 'AT001' || code === '22P02')
        throw new BadRequestException({
          code: 'INVALID_ATTENDANCE_INPUT',
          message: 'Invalid attendance capture input',
        });
      if (code === 'AT002')
        throw new ForbiddenException({
          code: 'ATTENDANCE_ACCESS_DENIED',
          message: 'Attendance capture access denied',
        });
      if (code === 'AT007')
        throw new ForbiddenException({
          code: 'LOCATION_PERMISSION_REQUIRED',
          message: 'Enable location permission before continuing',
        });
      if (code === 'AT005' || code === 'TF003')
        throw new NotFoundException({
          code: 'ATTENDANCE_NOT_FOUND',
          message: 'Attendance capture not found',
        });
      const conflicts: Record<string, [string, string]> = {
        AT003: [
          'LESSON_LOCATION_REQUIRED',
          'The lesson requires a saved location',
        ],
        AT004: [
          'ATTENDANCE_STATE_CONFLICT',
          'Attendance state changed; refresh before retrying',
        ],
        AT006: [
          'ATTENDANCE_CAPTURE_EXPIRED',
          'The capture session expired; start a new capture',
        ],
        AT008: [
          'ATTENDANCE_NEW_PHOTO_REQUIRED',
          'Capture a new image for this attendance event',
        ],
        AT009: [
          'ATTENDANCE_EVIDENCE_INCOMPLETE',
          'Upload the attendance image and complete the required checks first',
        ],
        AT010: [
          'ATTENDANCE_PROCESSING',
          'The same attendance submission is processing; retry the same operation',
        ],
        AT011: [
          'ATTENDANCE_CHECKOUT_TOO_EARLY',
          'Check-out is available only from the scheduled lesson end',
        ],
        AT012: ['ATTENDANCE_GPS_NOT_REQUIRED', 'Online lessons do not collect GPS'],
        AT013: ['ATTENDANCE_GROUP_CHANGED', 'Use the current attendance group boundary and start a new capture'],
        AT014: [
          'ATTENDANCE_PRIOR_CHECKOUT_REQUIRED',
          'An earlier lesson still has a check-out obligation',
        ],
        AT015: ['CLASS_LEGALLY_TERMINATED', 'The class has ended under a verified legal decision'],
        AT020: [
          'ATTENDANCE_CAPTURE_REQUIRED',
          'Create a camera capture session first',
        ],
        TF011: ['LESSON_FUNDING_REQUIRED', 'Valid held tuition is required'],
        TF015: ['ATTENDANCE_REQUIRED', 'A preceding check-in is required'],
      };
      if (code && conflicts[code]) {
        const [publicCode, message] = conflicts[code];
        throw new ConflictException({ code: publicCode, message });
      }
      if (['TF002', '42501'].includes(code ?? ''))
        throw new ForbiddenException({
          code: 'ATTENDANCE_ACCESS_DENIED',
          message: 'Attendance is not permitted for this account',
        });
      if (['23505', '40001', '40P01', 'P2034'].includes(code ?? ''))
        throw new ConflictException({
          code: 'ATTENDANCE_STATE_CONFLICT',
          message: 'Attendance state changed; retry the same operation',
        });
      throw new ServiceUnavailableException(
        {
          code: 'ATTENDANCE_DATABASE_UNAVAILABLE',
          message:
            'Attendance outcome is not confirmed; refresh or retry the same operation',
        },
        { cause: error },
      );
    }
  }
  private async rpc(
    tx: Prisma.TransactionClient,
    actor: string,
    lesson: string,
    action: string,
    id: string | null,
    nonce: string | null,
    operation: string | null,
    body: unknown,
  ): Promise<Capture> {
    const [row] = await tx.$queryRaw<
      Array<{ data: Capture }>
    >`SELECT tnm_private.attendance_capture_command(${actor}::uuid,${lesson}::uuid,${action},${id}::uuid,${nonce}::uuid,${operation}::uuid,${JSON.stringify(body)}::jsonb) AS data`;
    if (!row?.data) throw this.unavailable();
    return row.data;
  }
  private call(
    actor: string,
    lesson: string,
    action: string,
    id: string | null,
    nonce: string | null,
    operation: string | null,
    body: unknown = {},
  ) {
    return this.run(actor, (tx) =>
      this.rpc(tx, actor, lesson, action, id, nonce, operation, body),
      lesson,
    );
  }
  private async authorize(
    tx: Prisma.TransactionClient,
    actor: AuthPrincipal,
    lesson: string,
  ) {
    if (actor.role !== 'tutor') throw new ForbiddenException('Tutor required');
    const [row] = await tx.$queryRaw<
      Array<{ allowed: boolean }>
    >`SELECT tnm_private.lesson_workflow_access(${actor.userId}::uuid,${lesson}::uuid) AS allowed`;
    if (!row?.allowed) throw new NotFoundException('Lesson not found');
  }
  private publicCapture(c: Capture, includeNonce = false) {
    return {
      captureId: c.captureId,
      lessonId: c.lessonId,
      evidenceId: c.evidenceId,
      eventType: c.eventType,
      expiresAt: c.expiresAt,
      state:
        c.state !== 'completed' && Date.parse(c.expiresAt) <= Date.now()
          ? 'expired'
          : c.state,
      attemptCount: c.attemptCount,
      gpsRequired: c.gpsRequired ?? true,
      gpsReady: c.gpsReady,
      geofencePassed: c.geofencePassed,
      gpsAttempts: c.gpsAttempts,
      ...(includeNonce ? { captureNonce: c.captureNonce } : {}),
      ...(c.result ? { result: c.result } : {}),
    };
  }
  async intent(actor: AuthPrincipal, lesson: string, input: CaptureInput) {
    await this.assertPrivateBucket();
    const receiptInput = {
      ...input,
      lessonId: lesson,
      action: 'attendance.capture.intent',
    };
    return this.run(actor.userId, (tx) =>
      withMutationReceipt(
        tx,
        { userId: actor.userId, kind: 'lesson.workflow', input: receiptInput },
        () => this.authorize(tx, actor, lesson),
        async () =>
          this.publicCapture(
            await this.rpc(
              tx,
              actor.userId,
              lesson,
              'intent',
              null,
              null,
              input.operationId,
              { eventType: input.eventType, groupRevision: input.groupRevision },
            ),
            true,
          ),
      ),
      lesson,
    );
  }
  async gps(actor: AuthPrincipal, lesson: string, input: CaptureInput) {
    const { captureId, captureNonce, operationId, ...body } = input;
    const receiptInput = {
      ...input,
      lessonId: lesson,
      action: 'attendance.capture.gps',
    };
    return this.run(actor.userId, (tx) =>
      withMutationReceipt(
        tx,
        { userId: actor.userId, kind: 'lesson.workflow', input: receiptInput },
        () => this.authorize(tx, actor, lesson),
        async () =>
          this.publicCapture(
            await this.rpc(
              tx,
              actor.userId,
              lesson,
              'gps',
              captureId ?? null,
              captureNonce ?? null,
              operationId,
              body,
            ),
          ),
      ),
      lesson,
    );
  }
  async status(
    actor: AuthPrincipal,
    lesson: string,
    id: string,
    nonce: string,
  ) {
    if (!nonce || !uuid.test(nonce))
      throw new BadRequestException({
        code: 'ATTENDANCE_CAPTURE_REQUIRED',
        message: 'A valid X-Capture-Nonce header is required',
      });
    return this.publicCapture(
      await this.call(actor.userId, lesson, 'status', id, nonce, null),
    );
  }
  private reference(c: Capture, key: 'originalKey' | 'watermarkKey') {
    if (!keyPattern.test(c[key])) throw this.unavailable();
    return c[key];
  }
  private async getImage(
    key: string,
    sha256: string,
    size: number,
    etag?: string | null,
  ) {
    if (
      !/^[a-f0-9]{64}$/.test(sha256) ||
      !Number.isSafeInteger(size) ||
      size < 1 ||
      size > 5242880
    )
      throw this.unavailable();
    await this.assertPrivateBucket();
    const response = await this.request(
      `/storage/v1/object/${this.uploadBucket}/${key}`,
      { headers: etag ? { 'If-Match': etag } : {} },
    );
    if (!response.ok) {
      await response.body?.cancel();
      throw this.unavailable();
    }
    const bytes = await this.bounded(response, 5242880).catch(() => {
      throw this.unavailable();
    });
    if (
      bytes.length !== size ||
      createHash('sha256').update(bytes).digest('hex') !== sha256 ||
      (etag && response.headers.get('etag') !== etag)
    )
      throw this.unavailable();
    return bytes;
  }
  private async putImage(key: string, bytes: Buffer, sha256: string) {
    await this.assertPrivateBucket();
    const response = await this.request(
      `/storage/v1/object/${this.uploadBucket}/${key}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'image/png', 'x-upsert': 'false' },
        body: new Uint8Array(bytes),
      },
    );
    await response.body?.cancel();
    // A lost upload response may still have committed. Read back exact bytes before acknowledging.
    await this.getImage(key, sha256, bytes.length);
    const head = await this.request(
      `/storage/v1/object/${this.uploadBucket}/${key}`,
      { method: 'HEAD' },
    );
    await head.body?.cancel();
    const etag = head.headers.get('etag');
    if (
      !head.ok ||
      !etag ||
      /[\r\n]/.test(etag) ||
      Number(head.headers.get('content-length')) !== bytes.length
    )
      throw this.unavailable();
    return etag;
  }
  async upload(
    actor: AuthPrincipal,
    lesson: string,
    evidence: string,
    file: { buffer: Buffer; mimetype: string } | undefined,
    nonce?: string,
  ) {
    if (!nonce || !uuid.test(nonce))
      throw new BadRequestException({
        code: 'ATTENDANCE_CAPTURE_REQUIRED',
        message: 'A valid X-Capture-Nonce header is required',
      });
    if (!file || file.mimetype !== 'image/png')
      throw new BadRequestException('A PNG camera photo is required');
    const inspected = await this.call(
      actor.userId,
      lesson,
      'inspect-evidence',
      evidence,
      nonce,
      null,
    );
    return this.boundedFileWork(async () => {
      const original = await attendancePhoto(file.buffer);
      const c = await this.call(
        actor.userId,
        lesson,
        'photo',
        inspected.captureId,
        nonce,
        null,
        {
          sha256: original.sha256,
          pixelSha256: original.pixelSha256,
          size: original.size,
        },
      );
      const etag = await this.putImage(
        this.reference(c, 'originalKey'),
        original.buffer,
        original.sha256,
      );
      await this.call(
        actor.userId,
        lesson,
        'photo-stored',
        c.captureId,
        nonce,
        null,
        { etag },
      );
      return {
        lessonId: lesson,
        captureId: c.captureId,
        evidenceId: evidence,
        evidenceStatus: 'pending',
        processingStatus: 'original_uploaded',
      };
    });
  }
  async submit(actor: AuthPrincipal, lesson: string, input: CaptureInput) {
    const { captureId, captureNonce, operationId } = input;
    const c = await this.call(
      actor.userId,
      lesson,
      'prepare',
      captureId ?? null,
      captureNonce ?? null,
      operationId,
    );
    if (c.state === 'completed' && c.result) return c.result;
    try {
      return await this.boundedFileWork(async () => {
        const original = await this.getImage(
          this.reference(c, 'originalKey'),
          c.originalSha256 ?? '',
          c.originalSize ?? 0,
          c.originalEtag,
        );
        const images = await attendanceImages(original, {
          lessonId: c.lessonId,
          eventType: c.eventType,
          recordedAt: c.recordedAt,
          gpsRequired: c.gpsRequired,
          latitude: c.latitude === null ? null : Number(c.latitude),
          longitude: c.longitude === null ? null : Number(c.longitude),
          accuracyM: c.accuracyM === null ? null : Number(c.accuracyM),
          distanceM: c.distanceM === null ? null : Number(c.distanceM),
        });
        if (
          images.original.sha256 !== c.originalSha256 ||
          images.original.pixelSha256 !== c.pixelSha256
        )
          throw this.unavailable();
        const etag = await this.putImage(
          this.reference(c, 'watermarkKey'),
          images.watermark.buffer,
          images.watermark.sha256,
        );
        const receiptInput = {
          ...input,
          lessonId: lesson,
          action: 'attendance.capture.submit',
        };
        return this.run(actor.userId, (tx) =>
          withMutationReceipt(
            tx,
            {
              userId: actor.userId,
              kind: 'lesson.workflow',
              input: receiptInput,
            },
            () => this.authorize(tx, actor, lesson),
            async () => {
              const completed = await this.rpc(
                tx,
                actor.userId,
                lesson,
                'complete',
                c.captureId,
                c.captureNonce,
                operationId,
                {
                  processingLease: c.processingLease,
                  sha256: images.watermark.sha256,
                  size: images.watermark.size,
                  etag,
                },
              );
              if (!completed.result) throw this.unavailable();
              return completed.result;
            },
          ),
          lesson,
        );
      });
    } catch (error) {
      await this.call(
        actor.userId,
        lesson,
        'failed',
        c.captureId,
        c.captureNonce,
        operationId,
        { processingLease: c.processingLease },
      ).catch(() =>
        this.logger.warn(
          'Attendance capture remains recoverable after its processing lease',
        ),
      );
      throw error;
    }
  }
  async cleanup() {
    const rows = await this.run('', async (tx) => {
      const [r] = await tx.$queryRaw<
        Array<{
          data: Array<{
            captureId: string;
            lease: string;
            originalKey: string;
            watermarkKey: string;
          }>;
        }>
      >`SELECT tnm_private.attendance_capture_cleanup('claim') AS data`;
      return r?.data ?? [];
    });
    if (!Array.isArray(rows) || rows.length > 10) throw this.unavailable();
    const outcome = { claimed: rows.length, completed: 0, retryRequired: 0 };
    for (const item of rows) {
      if (
        !uuid.test(item.captureId) ||
        !uuid.test(item.lease) ||
        !keyPattern.test(item.originalKey) ||
        !keyPattern.test(item.watermarkKey)
      )
        throw this.unavailable();
      let stage = 'original_delete';
      try {
        await this.deleteObjectAndVerify(item.originalKey);
        stage = 'watermark_delete';
        await this.deleteObjectAndVerify(item.watermarkKey);
        stage = 'finalize';
        await this.run(
          '',
          (tx) =>
            tx.$queryRaw`SELECT tnm_private.attendance_capture_cleanup('complete',${item.captureId}::uuid,${item.lease}::uuid)`,
        );
        outcome.completed++;
      } catch (error) {
        outcome.retryRequired++;
        await this.run(
          '',
          (tx) =>
            tx.$queryRaw`SELECT tnm_private.attendance_capture_cleanup('failed',${item.captureId}::uuid,${item.lease}::uuid)`,
        );
        const response =
          error instanceof HttpException ? error.getResponse() : null;
        const code =
          response && typeof response === 'object' && 'code' in response
            ? response.code
            : (databaseErrorCode(error) ?? 'UNCONFIRMED');
        this.logger.error(
          JSON.stringify({
            diagnostic: 'ATTENDANCE_CLEANUP_RETRY',
            stage,
            code,
          }),
        );
      }
    }
    return outcome;
  }
}
