import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import { describe, expect, it } from 'vitest';
import { accountAdmissionKey, AuthAdmissionGuard } from './auth-admission.guard.js';

class AuthController { login(this:void) {} }
const secret = Buffer.alloc(32, 7);

describe('Auth account admission', () => {
  it('normalizes email, separates operations and stores neither raw email nor password', () => {
    const first = accountAdmissionKey('Owner@Example.test', 'login', secret);
    expect(first).toBe(accountAdmissionKey('owner@example.test', 'login', secret));
    expect(first).not.toBe(accountAdmissionKey('owner@example.test', 'recovery', secret));
    expect(first).not.toContain('owner');
    expect(accountAdmissionKey('invalid', 'login', secret)).toBeUndefined();
    expect(accountAdmissionKey('x'.repeat(300), 'login', secret)).toBeUndefined();
  });
  it('keeps independent IP limits and blocks the same account across distinct IPs', async () => {
    const hits = new Map<string, number>();
    const storage = { increment: async (key: string, _ttl: number, limit: number) => {
      const totalHits = (hits.get(key) ?? 0) + 1; hits.set(key, totalHits);
      return { totalHits, timeToExpire: 60, isBlocked: totalHits > limit, timeToBlockExpire: 60 };
    } };
    const guard = new AuthAdmissionGuard([{ ttl: 60_000, limit: 120 }], storage,
      new Reflector(), new ConfigService({ CSRF_HMAC_KEY: secret.toString('base64url') }));
    await guard.onModuleInit();
    const attempt = (ip: string) => guard.canActivate(new ExecutionContextHost([
      { ip, body: { email: 'owner@example.test' }, headers: {} }, { header: () => undefined },
    ], AuthController, AuthController.prototype.login));
    for (let index = 0; index < 5; index++) expect(await attempt(`192.0.2.${index + 1}`)).toBe(true);
    await expect(attempt('192.0.2.6')).rejects.toMatchObject({ status: 429 });
    expect(hits.size).toBe(7);
    expect([...hits.keys()].some(key => key.includes('owner@example'))).toBe(false);
  });
});
