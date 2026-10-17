import { createHash } from 'node:crypto';
import { ServiceUnavailableException } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';
import { PrismaService } from '../prisma/prisma.service.js';

export class PostgresThrottlerStorage implements ThrottlerStorage {
  constructor(private readonly prisma: PrismaService) {}

  async increment(key: string, ttl: number, limit: number, blockDuration: number, name: string): ReturnType<ThrottlerStorage['increment']> {
    const bucket = createHash('sha256').update(`${name}:${key}`).digest('hex');
    try {
      const rows = await this.prisma.$queryRaw<Array<{
        total_hits: number; time_to_expire: number; is_blocked: boolean; time_to_block_expire: number;
      }>>`SELECT * FROM tnm_private.api_rate_limit_increment(${bucket},${ttl}::integer,${limit}::integer,${blockDuration}::integer)`;
      const row = rows[0];
      if (!row || !Number.isSafeInteger(row.total_hits) || row.total_hits < 1
        || !Number.isSafeInteger(row.time_to_expire) || !Number.isSafeInteger(row.time_to_block_expire)
        || typeof row.is_blocked !== 'boolean') throw new Error('Invalid rate-limit record');
      return { totalHits: row.total_hits, timeToExpire: row.time_to_expire,
        isBlocked: row.is_blocked, timeToBlockExpire: row.time_to_block_expire };
    } catch {
      throw new ServiceUnavailableException('Request admission unavailable');
    }
  }
}
