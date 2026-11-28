import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { assertScopedSession } from '../auth/auth-scope.js';
import { databaseErrorCode } from '../common/database-error.js';
import { PrivateUploadStorage } from '../common/private-upload-storage.js';
import { PrismaService } from '../prisma/prisma.service.js';

export const LESSON_MATERIAL_MAX_BYTES = 6 * 1024 * 1024;
export const LESSON_MATERIAL_KINDS = ['lesson_material', 'homework', 'reference'] as const;
type MaterialKind = typeof LESSON_MATERIAL_KINDS[number];
type MaterialUpload = { operationId: string; kind: MaterialKind; originalName: string };
type MaterialMetadata = { id: string; kind: MaterialKind; originalName: string; sizeBytes: number;
  readyAt: string | null; deadlineAt: string | null; onTime: boolean | null };
type ObjectReference = { id: string; objectKey: string; sizeBytes: number; sha256: string; originalName: string };
type UploadIntent = Pick<ObjectReference, 'id' | 'objectKey'> & { readyAt?: string | null };

function digest(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex');
}

function safeMetadata(row: MaterialMetadata): MaterialMetadata {
  const { id, kind, originalName, sizeBytes, readyAt, deadlineAt, onTime } = row;
  return { id, kind, originalName, sizeBytes, readyAt, deadlineAt, onTime };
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
export class LessonMaterialsService extends PrivateUploadStorage {
  constructor(config: ConfigService, private readonly prisma: PrismaService) {
    super(config, 'lesson-materials-private', 'DOCUMENT');
  }

  protected override unavailable() {
    return new ServiceUnavailableException({ code: 'LESSON_MATERIAL_STORAGE_UNAVAILABLE', message: 'Private lesson material storage is temporarily unavailable' });
  }

  private async command<T>(actor: AuthPrincipal, lessonId: string, action: 'intent' | 'complete' | 'list' | 'download', body: object) {
    try {
      return await this.prisma.$transaction(async tx => {
        await assertScopedSession(tx, actor.userId);
        await tx.$executeRaw`SELECT set_config('tnm.actor_user_id', ${actor.userId}, true)`;
        const [row] = await tx.$queryRaw<Array<{ data: T | null }>>`
          SELECT tnm_private.lesson_material_command(${actor.userId}::uuid,${actor.sessionId}::uuid,${lessonId}::uuid,${action},${JSON.stringify(body)}::jsonb) AS data`;
        if (!row?.data) throw new NotFoundException('Lesson material not found');
        return row.data;
      }, { maxWait: 5000, timeout: 15000 });
    } catch (error) {
      const code = databaseErrorCode(error);
      if (code === 'LM001' || code === 'TF001' || code === '22023') throw new BadRequestException('Invalid lesson material');
      if (code === 'LM002' || code === 'TF002' || code === '42501') throw new ForbiddenException('Lesson material access denied');
      if (code === 'LM004' || code === 'TF003') throw new NotFoundException('Lesson material not found');
      if (code && ['LM009', 'TF004', '23505', '40001', '40P01'].includes(code)) {
        throw new ConflictException({ code: 'LESSON_MATERIAL_CONFLICT', message: 'Lesson material state changed or the upload request was already used' });
      }
      if (code && ['TF006', '42883', '42P01'].includes(code)) throw this.unavailable();
      throw error;
    }
  }

  private objectUrl(key: string) {
    return `/storage/v1/object/${this.uploadBucket}/${this.storagePath(key)}`;
  }

  private async readVerified(key: string, sizeBytes: number, sha256: string) {
    if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > LESSON_MATERIAL_MAX_BYTES || !/^[0-9a-f]{64}$/u.test(sha256)) {
      throw this.unavailable();
    }
    const response = await this.request(this.objectUrl(key));
    if (!response.ok) { await response.body?.cancel(); throw this.unavailable(); }
    const bytes = await this.bounded(response, sizeBytes).catch(() => { throw this.unavailable(); });
    if (bytes.length !== sizeBytes || digest(bytes) !== sha256) throw this.unavailable();
    return bytes;
  }

  async list(actor: AuthPrincipal, lessonId: string) {
    const result = await this.command<{ items: MaterialMetadata[] }>(actor, lessonId, 'list', {});
    return { items: result.items.map(safeMetadata) };
  }

  async upload(actor: AuthPrincipal, lessonId: string, input: MaterialUpload, file: Buffer | undefined) {
    if (!Buffer.isBuffer(file) || file.length < 1 || file.length > LESSON_MATERIAL_MAX_BYTES) {
      throw new BadRequestException('A nonempty file of at most 6 MiB is required');
    }
    const originalName = input.originalName.trim();
    if (!originalName || /[\u0000-\u001f\u007f/\\]/u.test(originalName)) throw new BadRequestException('Invalid lesson material filename');
    const sizeBytes = file.length;
    const sha256 = digest(file);
    const { operationId, kind } = input;
    const intent = await this.command<UploadIntent>(actor, lessonId, 'intent', { operationId, kind, originalName, sizeBytes, sha256 });
    if (!intent.readyAt) {
      await this.boundedFileWork(async () => {
        await this.assertPrivateBucket();
        // An UNKNOWN or collision is recovered only by reading the immutable object and verifying every byte.
        try {
          const response = await this.request(this.objectUrl(intent.objectKey), {
            method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'x-upsert': 'false' }, body: new Uint8Array(file),
          });
          await response.body?.cancel();
        } catch (error) {
          if (!(error instanceof ServiceUnavailableException)) throw error;
        }
        await this.readVerified(intent.objectKey, sizeBytes, sha256);
      });
    }
    return safeMetadata(await this.command<MaterialMetadata>(actor, lessonId, 'complete', { operationId }));
  }

  async download(actor: AuthPrincipal, lessonId: string, materialId: string) {
    const reference = await this.command<ObjectReference>(actor, lessonId, 'download', { materialId });
    return this.boundedFileWork(async () => {
      await this.assertPrivateBucket();
      const bytes = await this.readVerified(reference.objectKey, reference.sizeBytes, reference.sha256);
      const current = await this.command<ObjectReference>(actor, lessonId, 'download', { materialId });
      if (current.id !== reference.id || current.objectKey !== reference.objectKey || current.sha256 !== reference.sha256
        || current.sizeBytes !== reference.sizeBytes) throw this.unavailable();
      return { bytes, disposition: materialAttachment(current.originalName) };
    });
  }
}
