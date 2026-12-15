import { scheduleBackgroundWorker } from '../prisma/background-worker.js';
import { lockScopedSession } from '../auth/auth-scope.js';
import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException, ServiceUnavailableException, UnprocessableEntityException, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { databaseErrorCode } from '../common/database-error.js';
import { PrivateUploadStorage } from '../common/private-upload-storage.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { credentialContent } from '../tutors/credential-content.js';
import type { AvatarUploadIntentDto } from './dto/avatar.dto.js';

export interface AvatarRecord {
  id: string; status: 'pending_upload' | 'active' | 'deletion_requested' | 'purging' | 'deleted';
  mimeType: string; sizeBytes: number; createdAt: string;
}
export interface AvatarDeletion { id: string | null; status: 'deletion_requested' | 'purging' | 'deleted'; retryAfter?: number; retryRequired?: boolean }
interface AvatarReference { avatar: AvatarRecord; storageKey: string; expiresAt: string; sha256?: string }
interface AvatarClaim { id: string; storageKey: string; lease: string }

@Injectable()
export class AvatarsService extends PrivateUploadStorage implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AvatarsService.name);
  private timer?: () => void;
  private cleaning = false;
  constructor(private readonly prisma: PrismaService, config: ConfigService) { super(config, 'user-avatars-private', 'AVATAR'); }

  onModuleInit() {
    this.timer = scheduleBackgroundWorker(() => { void this.cleanup().catch(() => this.logger.error('Avatar cleanup requires retry')); }, 60_000, 50_000);
  }
  onModuleDestroy() { this.timer?.(); }

  private async run<T>(actor: string, work: (tx: Prisma.TransactionClient) => Promise<T>) {
    try {
      return await this.prisma.$transaction(async tx => {
        await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor},true)`;
        await lockScopedSession(tx, actor);
        return work(tx);
      }, { maxWait: 5000, timeout: 15000 });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const code = databaseErrorCode(error);
      if (code === 'TC002') throw new ForbiddenException({ code: 'AVATAR_ACCESS_DENIED', message: 'Avatar access denied' });
      if (code === 'TC003') throw new NotFoundException({ code: 'AVATAR_NOT_FOUND', message: 'Avatar not found' });
      if (code === '22023') throw new BadRequestException({ code: 'AVATAR_INVALID_INPUT', message: 'Invalid avatar input' });
      if (['TC004', '23505', '23514', '40001', '40P01'].includes(code ?? '')) throw new ConflictException({ code: 'AVATAR_STATE_CONFLICT', message: 'Avatar changed; refresh before retrying' });
      throw new ServiceUnavailableException({ code: 'AVATAR_DATABASE_UNAVAILABLE', message: 'Avatars are temporarily unavailable' });
    }
  }
  private command<T>(actor: string, action: string, id: string | null, operation: string | null, data: unknown) {
    return this.run(actor, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: T }>>`SELECT tnm_private.user_avatar_command(${action}::text,${id}::uuid,${operation}::uuid,${JSON.stringify(data)}::jsonb) AS data`;
      if (!row?.data) throw this.unavailable();
      return row.data;
    });
  }
  private key(reference: AvatarReference) {
    if (!/^[a-f0-9-]{36}\/[a-f0-9-]{36}$/.test(reference.storageKey)) throw this.unavailable();
    return reference.storageKey;
  }

  async intent(actor: string, body: AvatarUploadIntentDto) {
    await this.assertPrivateBucket();
    const { operationId, ...metadata } = body;
    const reference = await this.command<AvatarReference>(actor, 'intent', null, operationId, metadata);
    return { id: reference.avatar.id, status: 'pending_upload' as const, upload: await this.uploadGrant(this.key(reference), reference.expiresAt) };
  }
  async confirm(actor: string, id: string, operation: string) {
    const reference = await this.command<AvatarReference>(actor, 'inspect', id, null, {});
    if (reference.avatar.status === 'active') return this.command<AvatarRecord>(actor, 'confirm', id, operation, {});
    if (reference.avatar.status !== 'pending_upload') throw new ConflictException({ code: 'AVATAR_STATE_CONFLICT', message: 'Avatar upload is closed' });
    return this.boundedFileWork(async () => {
      await this.assertPrivateBucket();
      const response = await this.request(`/storage/v1/object/${this.uploadBucket}/${this.key(reference)}`);
      if (!response.ok) {
        if (await this.objectMissing(response)) throw new ConflictException({ code: 'AVATAR_OBJECT_MISSING', message: 'Avatar upload has not arrived; retry upload' });
        throw this.unavailable();
      }
      const bytes = await this.bounded(response);
      if (!['image/png', 'image/jpeg'].includes(reference.avatar.mimeType)) throw new UnprocessableEntityException({ code: 'AVATAR_INVALID_CONTENT', message: 'Use a valid PNG or JPEG image' });
      let actual;
      try { actual = await credentialContent(bytes, reference.avatar.mimeType, reference.avatar.sizeBytes); }
      catch (error) {
        if (error instanceof ServiceUnavailableException) throw new ServiceUnavailableException({ code: 'AVATAR_VALIDATION_BUSY', message: 'Avatar validation is busy; retry shortly' });
        throw new UnprocessableEntityException({ code: 'AVATAR_INVALID_CONTENT', message: 'Use a valid PNG or JPEG image' });
      }
      return this.command<AvatarRecord>(actor, 'confirm', id, operation, actual);
    });
  }
  async read(actor: string, user: string) {
    const reference = await this.lookup(actor, user);
    if (!reference) return { userId: user, avatar: null };
    return { userId: user, avatar: { ...reference.avatar, url: `/api/users/${user}/avatar/content`, expiresIn: 60 as const } };
  }
  private lookup(actor: string, user: string) {
    return this.run(actor, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: AvatarReference | null }>>`SELECT tnm_private.user_avatar_read(${user}::uuid) AS data`;
      return row?.data ?? null;
    });
  }
  async content(actor: string, user: string, signal?: AbortSignal) {
    const reference = await this.lookup(actor, user);
    if (!reference) throw new NotFoundException({ code: 'AVATAR_NOT_FOUND', message: 'Avatar not found' });
    if (!['image/png', 'image/jpeg'].includes(reference.avatar.mimeType)) throw this.unavailable();
    return this.verifiedContent(this.key(reference), reference.avatar.mimeType, reference.avatar.sizeBytes, reference.sha256 ?? '', async () => {
      const current = await this.lookup(actor, user);
      if (!current || current.avatar.id !== reference.avatar.id || current.storageKey !== reference.storageKey
        || current.sha256 !== reference.sha256) throw new ConflictException({ code: 'AVATAR_STATE_CONFLICT', message: 'Avatar changed; refresh before retrying' });
    }, signal);
  }
  async remove(actor: string, operation: string) {
    const state = await this.command<AvatarDeletion>(actor, 'remove', null, operation, {});
    if (state.status === 'deleted') return state;
    try { await this.cleanup(actor); } catch { this.logger.error('Avatar deletion requires retry'); }
    return this.command<AvatarDeletion>(actor, 'remove', null, operation, {});
  }
  async cleanup(user: string | null = null) {
    if (this.cleaning) return;
    this.cleaning = true;
    try {
      const claims = await this.run('', async tx => {
        const [row] = await tx.$queryRaw<Array<{ data: AvatarClaim[] }>>`SELECT tnm_private.user_avatar_cleanup_claim(${user}::uuid) AS data`;
        return row?.data ?? [];
      });
      if (!Array.isArray(claims) || claims.length > 10) throw this.unavailable();
      for (const claim of claims) {
        if (!/^[a-f0-9-]{36}$/.test(claim.id) || !/^[a-f0-9-]{36}$/.test(claim.lease)) throw this.unavailable();
        try {
          await this.deleteObjectAndVerify(claim.storageKey);
          await this.run('', tx => tx.$executeRaw`SELECT tnm_private.user_avatar_cleanup_complete(${claim.id}::uuid,${claim.lease}::uuid)`);
        } catch {
          await this.run('', tx => tx.$executeRaw`SELECT tnm_private.user_avatar_cleanup_failed(${claim.id}::uuid,${claim.lease}::uuid)`)
            .catch(() => this.logger.error('Avatar lease will retry after expiry'));
        }
      }
    } finally { this.cleaning = false; }
  }
}
