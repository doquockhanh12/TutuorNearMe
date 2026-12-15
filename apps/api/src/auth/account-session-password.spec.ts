import { randomBytes, randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
import { hashAccountPassword } from './account-password.js';
import { AccountSessionService } from './account-session.service.js';

describe('UID password change', () => {
  it('checks the current secret first and never writes on reuse or failed authentication', async () => {
    const session = {
      authUserId: randomUUID(), accountId: randomUUID(), sessionId: randomUUID(),
      grantId: randomUUID(), loginMethod: 'email_password' as const,
      credentialRevision: '1', grantRevision: '1', context: randomUUID(),
    };
    const password = randomBytes(24).toString('hex');
    const query = vi.fn().mockResolvedValue([{
      account_id: session.accountId,
      password_record: await hashAccountPassword(password),
      credential_revision: '1',
    }]);
    const service = new AccountSessionService(
      { $queryRaw: query } as unknown as PrismaService,
      new ConfigService({ CSRF_HMAC_KEY: randomBytes(32).toString('base64url') }),
    );
    await expect(service.changePassword(session, 'wrong-secret', 'wrong-secret', randomUUID()))
      .rejects.toMatchObject({ status: 401 });
    await expect(service.changePassword(session, password, password, randomUUID()))
      .rejects.toMatchObject({ status: 400, response: { code: 'AUTH_INVALID_INPUT' } });
    expect(query).toHaveBeenCalledTimes(2);
    for (const [sql] of query.mock.calls) expect(sql.join('')).toContain('auth_v5_session_password(');
  });
});
