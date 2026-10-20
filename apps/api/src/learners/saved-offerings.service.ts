import { BadRequestException, ForbiddenException, HttpException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { lockActiveActor } from '../common/active-actor.js';
import { databaseErrorCode } from '../common/database-error.js';
import { dateRange, pageResult } from '../common/read-api.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SavedOfferingsQueryDto } from './dto/saved-offerings-query.dto.js';

type SavedOffering = {
  offeringId: string; savedAt: string; tutorId: string; title: string; description: string | null;
  discipline: { id: string; name: string }; displayName: string;
  feePerSessionMinor: string; currency: string; sessionMinutes: number | null;
};

@Injectable()
export class SavedOfferingsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string, query: SavedOfferingsQueryDto) {
    dateRange(query);
    const rows = await this.command(userId, 'list', undefined, query);
    return pageResult(rows, query);
  }

  async save(userId: string, offeringId: string) {
    await this.command(userId, 'save', offeringId);
  }

  async remove(userId: string, offeringId: string) {
    await this.command(userId, 'remove', offeringId);
  }

  private async command(userId: string, action: 'list' | 'save' | 'remove', offeringId?: string, query = new SavedOfferingsQueryDto()) {
    try {
      return await this.prisma.$transaction(async tx => {
        await lockActiveActor(tx, { userId, role: 'learner' });
        const ids = query.offeringIds?.length
          ? Prisma.sql`ARRAY[${Prisma.join(query.offeringIds.map(id => Prisma.sql`${id}::uuid`))}]::uuid[]`
          : Prisma.sql`NULL::uuid[]`;
        const rows = await tx.$queryRaw<Array<{ result: SavedOffering[] }>>(Prisma.sql`
          SELECT tnm_private.offering_bookmarks(${userId}::uuid, ${action}::text, ${offeringId ?? null}::uuid,
            ${(query.page - 1) * query.limit}::integer, ${query.limit + 1}::integer, ${query.order}::text,
            ${query.from ? new Date(query.from) : null}::timestamptz, ${query.to ? new Date(query.to) : null}::timestamptz,
            ${ids}) AS result`);
        return rows[0]?.result ?? [];
      }, { maxWait: 5000, timeout: 10000 });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const code = databaseErrorCode(error);
      if (code === '42501') throw new ForbiddenException('Account is not active in this role');
      if (code === 'P0404') throw new NotFoundException('Offering not found');
      if (code === '22023') throw new BadRequestException('Invalid saved offering query');
      throw new ServiceUnavailableException('Saved offering operation unavailable');
    }
  }
}
