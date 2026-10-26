import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { NotificationsService } from './notifications.service.js';

const actor = { userId: '11111111-1111-4111-8111-111111111111', role: 'learner' } as AuthPrincipal;
function fixture() {
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([{ role: 'learner', status: 'active' }]),
    $executeRaw: vi.fn().mockResolvedValue(1),
    notifications: { updateMany: vi.fn().mockResolvedValue({ count: 0 }), findFirst: vi.fn().mockResolvedValue(null) },
  };
  const service = new NotificationsService({ $transaction: async (work: (client: typeof tx) => unknown) => work(tx) } as never);
  return { service, tx };
}
describe('Notification ownership and acknowledgment', () => {
  it('never reads or marks another recipient notification', async () => {
    const h = fixture();
    await expect(h.service.markRead(actor, 'foreign-id')).rejects.toBeInstanceOf(NotFoundException);
    expect(h.tx.notifications.updateMany).toHaveBeenCalledWith({ where: { id: 'foreign-id', recipient_id: actor.userId, read_at: null }, data: { read_at: expect.any(Date) } });
    expect(h.tx.notifications.findFirst).toHaveBeenCalledWith({ where: { id: 'foreign-id', recipient_id: actor.userId }, select: { id: true, read_at: true } });
  });
  it('returns the original read timestamp on retry and only updates unread notifications', async () => {
    const h = fixture();
    const row = { id: 'owned-id', read_at: new Date('2026-10-01T00:00:00Z') };
    h.tx.notifications.findFirst.mockResolvedValue(row);
    await expect(h.service.markRead(actor, row.id)).resolves.toEqual(row);
    expect(h.tx.notifications.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: row.id, recipient_id: actor.userId, read_at: null } }));
  });
});
