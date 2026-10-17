import { Injectable, NotFoundException } from '@nestjs/common';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { lockActiveActor } from '../common/active-actor.js';
import { dateRange, pagination, pageResult } from '../common/read-api.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificationsQueryDto } from './notifications-query.dto.js';

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async markRead(actor:AuthPrincipal,id:string) {
    return this.prisma.$transaction(async tx=>{
      await lockActiveActor(tx,actor);
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor.userId},true)`;
      await tx.notifications.updateMany({where:{id,recipient_id:actor.userId,read_at:null},data:{read_at:new Date()}});
      const row=await tx.notifications.findFirst({where:{id,recipient_id:actor.userId},select:{id:true,read_at:true}});
      if(!row) throw new NotFoundException('Notification not found');
      return row;
    });
  }

  async listOwn(userId: string, query: NotificationsQueryDto) {
    const rows = await this.prisma.notifications.findMany({
      where: { recipient_id: userId, created_at: dateRange(query),
        ...(query.status === 'unread' ? { read_at: null } : query.status === 'read' ? { read_at: { not: null } } : {}),
      },
      select: { id: true, type: true, title: true, body: true, action_url: true, read_at: true, created_at: true },
      orderBy: [{ created_at: query.order }, { id: query.order }], ...pagination(query),
    });
    return pageResult(rows, query);
  }
}
