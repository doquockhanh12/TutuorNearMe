import { Controller, ForbiddenException, Header, Query, Sse, type MessageEvent } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { EMPTY, catchError, distinctUntilChanged, exhaustMap, map, takeUntil, timer, type Observable } from 'rxjs';
import { CurrentUser, NoQueryDto } from '../common/read-api.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { assertTransactionSession } from './auth-scope.js';
import { Roles } from './roles.decorator.js';
import type { AuthPrincipal } from './supabase-auth.guard.js';

@Controller('auth')
@Roles('learner', 'tutor', 'admin')
export class AuthRealtimeController {
  constructor(private readonly prisma: PrismaService) {}

  @Sse('realtime')
  @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  stream(@CurrentUser() actor: AuthPrincipal, @Query() _query: NoQueryDto): Observable<MessageEvent> {
    if (actor.accessScope !== 'business') throw new ForbiddenException('Business session required');
    return timer(0, 5_000).pipe(
      exhaustMap(() => this.notificationHead(actor)),
      distinctUntilChanged(),
      map((_, index) => ({ type: index === 0 ? 'ready' : 'notifications.changed', data: {} })),
      takeUntil(timer(5 * 60_000)),
      catchError(() => EMPTY),
    );
  }

  private notificationHead(actor: AuthPrincipal) {
    return this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM public.users WHERE id=${actor.userId}::uuid FOR SHARE`;
      await assertTransactionSession(tx, actor);
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor.userId},true)`;
      const head = await tx.notifications.findFirst({
        where: { recipient_id: actor.userId },
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        select: { id: true },
      });
      return head?.id ?? null;
    });
  }
}
