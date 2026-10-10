import { Injectable } from '@nestjs/common';
import { dateRange, pagination, pageResult } from '../common/read-api.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificationsQueryDto } from './notifications-query.dto.js';

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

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
