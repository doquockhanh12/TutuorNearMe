import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { lockActiveActor } from '../common/active-actor.js';
import { databaseErrorCode } from '../common/database-error.js';
import { dateRange, pageResult } from '../common/read-api.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { SuperAdminAuditQueryDto, UpdateSystemSettingsDto } from './dto/super-admin-system.dto.js';

type SystemSettings = {
  platformFeeBps: number;
  revision: string;
  updatedAt: string;
  accountSafety: { editable: false };
};

@Injectable()
export class SuperAdminSystemService {
  constructor(private readonly prisma: PrismaService) {}

  settings(actor: AuthPrincipal) {
    return this.run(actor, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: SystemSettings }>>`
        SELECT tnm_private.super_admin_get_settings(${actor.userId}::uuid, ${actor.sessionId}::uuid) AS data`;
      return row.data;
    });
  }

  updateSettings(actor: AuthPrincipal, input: UpdateSystemSettingsDto) {
    return this.run(actor, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: SystemSettings }>>`
        SELECT tnm_private.super_admin_update_settings(${actor.userId}::uuid, ${actor.sessionId}::uuid,
          ${input.platformFeeBps}::integer, ${input.revision}::text, ${input.reason}::text) AS data`;
      return row.data;
    });
  }

  audit(actor: AuthPrincipal, query: SuperAdminAuditQueryDto) {
    const page = { ...query, order: 'desc' as const };
    const range = dateRange(page);
    return this.run(actor, async tx => {
      const rows = await tx.$queryRaw<Array<{ data: Record<string, unknown> }>>`
        SELECT data FROM tnm_private.super_admin_list_audit(${actor.userId}::uuid, ${actor.sessionId}::uuid,
          ${query.actorId ?? null}::uuid, ${query.actorRole ?? null}::text, ${query.action ?? null}::text,
          ${query.entityType ?? null}::text, ${query.entityId ?? null}::uuid,
          ${range?.gte ?? null}::timestamptz, ${range?.lte ?? null}::timestamptz,
          ${query.limit + 1}::integer, ${(query.page - 1) * query.limit}::integer) AS data`;
      const result = pageResult(rows.map(row => row.data), page);
      return { items: result.data, meta: { page: query.page, limit: query.limit, hasNext: result.meta.hasMore } };
    });
  }

  private async run<T>(actor: AuthPrincipal, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    if (actor.role !== 'super_admin') throw new ForbiddenException('Super Admin authorization required');
    try {
      return await this.prisma.$transaction(async tx => {
        await lockActiveActor(tx, actor);
        return work(tx);
      }, { isolationLevel: 'ReadCommitted', maxWait: 2000, timeout: 5000 });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      switch (databaseErrorCode(error)) {
        case '42501': throw new ForbiddenException('Super Admin authorization required');
        case '22023': throw new BadRequestException('Invalid system administration request');
        case 'PT409': throw new ConflictException({ code: 'SYSTEM_SETTINGS_STALE_REVISION', message: 'System settings changed. Refresh before saving.' });
        case '42883':
        case 'TF006':
        case 'P0002': throw new ServiceUnavailableException('System settings database capability is unavailable');
        default: throw error;
      }
    }
  }
}
