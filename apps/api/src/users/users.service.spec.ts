import { describe, expect, it, vi } from 'vitest';
import { UsersService } from './users.service.js';

describe('UsersService explicit account/identity lookup', () => {
  it('pins the business Account ID as well as the shared Auth UID', async () => {
    const findFirst = vi.fn().mockResolvedValue(null);
    const service = new UsersService({ public_users: { findFirst } } as never);
    await service.findAccountByAuthUserId('tutor-account', 'common-auth-uid');
    expect(findFirst).toHaveBeenCalledWith({
      where: { id: 'tutor-account', auth_user_id: 'common-auth-uid' },
      select: { id: true, role: true, status: true },
    });
  });
});
