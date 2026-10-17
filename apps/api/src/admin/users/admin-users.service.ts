import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AuthPrincipal } from '../../auth/supabase-auth.guard.js';
import { lockActiveActor } from '../../common/active-actor.js';
import { pagination, pageResult, dateRange } from '../../common/read-api.js';
import { AdminUsersQueryDto } from './dto/admin-users-query.dto.js';
import type { UpdateUserStatusDto } from './dto/update-user-status.dto.js';
import { withMutationReceipt } from '../../common/mutation-receipt.js';

@Injectable()
export class AdminUsersService {
  constructor(private readonly prisma: PrismaService) {}

  async getUsers(query: AdminUsersQueryDto) {
    const search = query.search?.trim();
    const where: Prisma.public_usersWhereInput = {
      // Admin management is a separate Super Admin responsibility.
      role: query.role ?? { in: ['learner', 'tutor'] },
      ...(query.status && { status: query.status }),
      created_at: dateRange(query),
      ...(search && {
        OR: [
          { full_name: { contains: search, mode: 'insensitive' } },
          { email: { contains: search, mode: 'insensitive' } },
          { username: { contains: search, mode: 'insensitive' } },
        ],
      }),
    };

    const [users, total] = await Promise.all([
      this.prisma.public_users.findMany({
        where,
        select: {
          id: true,
          username: true,
          full_name: true,
          role: true,
          status: true,
          identity_verification_status: true,
          created_at: true,
        },
        orderBy: [
          { created_at: query.order },
          { id: query.order },
        ],
        ...pagination(query),
      }),
      this.prisma.public_users.count({ where }),
    ]);

    const result = pageResult(users, query);
    return { ...result, meta: { ...result.meta, total } };
  }

  async getUserDetails(id: string) {
    const user = await this.prisma.public_users.findFirst({
      where: { id, role: { in: ['learner', 'tutor'] } },
      select: {
        id: true,
        username: true,
        full_name: true,
        display_name: true,
        role: true,
        status: true,
        identity_verification_status: true,
        created_at: true,
        updated_at: true,
      },
    });

    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async updateUserStatus(
    admin: AuthPrincipal,
    id: string,
    input: UpdateUserStatusDto,
  ) {
    if (admin.role !== 'admin') {
      throw new ForbiddenException('Admin permission required');
    }
    if (admin.userId === id) {
      throw new ForbiddenException('Cannot change your own account status');
    }

    const reason = typeof input?.reason === 'string' ? input.reason.trim() : '';
    if (reason.length < 10 || reason.length > 500) {
      throw new BadRequestException('Reason must contain 10-500 characters');
    }
    if (input?.status !== 'active' && input?.status !== 'suspended') {
      throw new BadRequestException('Status must be active or suspended');
    }

    return this.prisma.$transaction(async tx => {
      // Re-check actor under a row lock: the guard's earlier role/status check
      // cannot substitute for authorization at the moment of mutation.
      await lockActiveActor(tx, admin);
      const work=async()=>{
      const target = await tx.public_users.findUnique({
        where: { id },
        select: { role: true, status: true },
      });
      if (!target) throw new NotFoundException('User not found');
      if (target.role !== 'learner' && target.role !== 'tutor') {
        throw new ForbiddenException('Only Learner and Tutor accounts may be changed');
      }
      if (target.status === input.status) {
        throw new ConflictException('Account already has this status');
      }
      if (target.status !== 'active' && target.status !== 'suspended') {
        throw new ConflictException('Account cannot be changed from its current status');
      }

      // The restricted database function enforces the role and exact state
      // transition again, then inserts an immutable audit entry atomically.
      const changed = await tx.$queryRaw<Array<{
        updated_id: string;
        updated_status: string;
      }>>`
        SELECT updated_id, updated_status
        FROM tnm_private.admin_set_user_status(
          ${admin.userId}::uuid,
          ${id}::uuid,
          ${input.status}::text,
          ${reason}::text
        )
      `;

      if (changed[0]?.updated_id !== id || changed[0].updated_status !== input.status) {
        throw new ConflictException('Account status changed concurrently; refresh and retry');
      }
      return { id, status: input.status };
      };
      const payload={...input,id,operationId:input.operationId??''};
      return input.operationId ? withMutationReceipt(tx,{userId:admin.userId,kind:'admin.user.status',input:payload},async()=>{},work) : work();
    }, { isolationLevel: 'ReadCommitted', maxWait: 2000, timeout: 5000 });
  }
}
