import { lockScopedSession } from '../auth/auth-scope.js';
import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, NotFoundException, ServiceUnavailableException, HttpStatus } from '@nestjs/common';
import { databaseErrorCode } from '../common/database-error.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';

@Injectable()
export class EkycDbService {
  constructor(private readonly prisma: PrismaService) {}
  async run<T>(actorId: string, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    try {
      return await this.prisma.$transaction(async tx => {
        await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actorId},true)`;
        await lockScopedSession(tx, actorId);
        return work(tx);
      }, { maxWait: 3000, timeout: 15000 });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const code = databaseErrorCode(error);
      if (code === '22023') throw new BadRequestException({ code: 'KYC_INPUT_INVALID', message: 'Invalid verification input' });
      if (code === 'TF002') throw new ForbiddenException({ code: 'KYC_ACCESS_DENIED', message: 'Verification access denied' });
      if (code === 'TF003') throw new NotFoundException({ code: 'KYC_SESSION_NOT_FOUND', message: 'Verification session not found' });
      if (['TF004','23505','23514','40001','40P01'].includes(code ?? '')) throw new ConflictException({ code: 'KYC_STATE_CONFLICT', message: 'Verification state changed; reload before retrying' });
      if (code === 'TF009') throw new HttpException({ code: 'KYC_RETRY_LIMIT', message: 'Verification retry limit reached; try again later' }, HttpStatus.TOO_MANY_REQUESTS);
      throw new ServiceUnavailableException({ code: 'KYC_DATABASE_UNAVAILABLE', message: 'Verification is temporarily unavailable' }, { cause: error });
    }
  }
}
