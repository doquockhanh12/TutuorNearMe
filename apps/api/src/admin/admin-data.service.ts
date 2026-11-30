import { BadRequestException,ForbiddenException,HttpException,Injectable,NotFoundException,ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { lockActiveActor } from '../common/active-actor.js';
import { withMutationReceipt } from '../common/mutation-receipt.js';
import { PageQueryDto, pageResult } from '../common/read-api.js';
import { databaseErrorCode } from '../common/database-error.js';

@Injectable()
export class AdminDataService {
  constructor(private readonly prisma: PrismaService) {}
  async run<T>(actor: AuthPrincipal, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    if (actor.role !== 'admin') throw new ForbiddenException('Admin authorization required');
    try { return await this.prisma.$transaction(async tx => { await lockActiveActor(tx, actor); return work(tx); },
      { isolationLevel: 'RepeatableRead', maxWait: 2000, timeout: 10000 }); }
    catch(error){
      if(error instanceof HttpException)throw error;
      const code=databaseErrorCode(error);
      if(code==='22023')throw new BadRequestException({code:'INVALID_ADMIN_OPERATION',message:'Invalid administration operation'});
      if(code==='P0002')throw new NotFoundException('Record not found');
      if(code==='42501'||code==='42883')throw new ServiceUnavailableException({code:'ADMIN_DATABASE_CAPABILITY_UNAVAILABLE',
        message:'Reviewed Admin database capabilities are not available'}, {cause:error});
      throw error;
    }
  }
  mutate<T>(actor: AuthPrincipal, kind: string, id: string, input: { operationId: string; reason: string },
    work: (tx: Prisma.TransactionClient) => Promise<T>) {
    const payload={...input,id};
    return this.run(actor, tx => withMutationReceipt(tx, { userId: actor.userId, kind, input: payload },
      async () => {}, () => work(tx)));
  }
  history(actor: AuthPrincipal, entity: 'users' | 'tutor_profiles' | 'issues', id: string, query: PageQueryDto) {
    if(query.order!=='desc'||query.from||query.to)throw new BadRequestException('History supports descending order without date filters');
    return this.run(actor, async tx => pageResult(await tx.$queryRaw<Array<{
      id: string; action: string; created_at: Date; actor_user_id: string; reason: string | null;
    }>>`SELECT id,action,created_at,actor_user_id,reason FROM tnm_private.admin_audit_history(
      ${actor.userId}::uuid,${entity}::text,${id}::uuid,${query.limit+1}::int,${(query.page-1)*query.limit}::int)`, query));
  }
}
