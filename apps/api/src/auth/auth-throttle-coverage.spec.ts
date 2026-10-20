import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import { describe, expect, it, vi } from 'vitest';
import { AuthAdmissionGuard } from './auth-admission.guard.js';
import { AuthController } from './auth.controller.js';
import { AuthLifecycleController } from './auth-lifecycle.controller.js';
import { ProvisioningController } from './provisioning/provisioning.controller.js';

const routes = [
  { route: 'login', controller: AuthController, handler: AuthController.prototype.login, limit: 5 },
  { route: 'forgot', controller: AuthLifecycleController, handler: AuthLifecycleController.prototype.forgot, limit: 5 },
  { route: 'reset', controller: AuthLifecycleController, handler: AuthLifecycleController.prototype.reset, limit: 5 },
  { route: 'change', controller: AuthLifecycleController, handler: AuthLifecycleController.prototype.change, limit: 5 },
  { route: 'register learner', controller: ProvisioningController, handler: ProvisioningController.prototype.registerLearner, limit: 10 },
  { route: 'register tutor', controller: ProvisioningController, handler: ProvisioningController.prototype.registerTutor, limit: 10 },
];

function fixture() {
  const hits = new Map<string, number>();
  const storage = { increment: vi.fn(async (key: string, _ttl: number, limit: number) => {
    const totalHits = (hits.get(key) ?? 0) + 1;
    hits.set(key, totalHits);
    return { totalHits, timeToExpire: 60, isBlocked: totalHits > limit, timeToBlockExpire: 60 };
  }) };
  const guard = new AuthAdmissionGuard([{ ttl: 60_000, limit: 120 }], storage,
    new Reflector(), new ConfigService({ CSRF_HMAC_KEY: Buffer.alloc(32, 7).toString('base64url') }));
  return { guard, storage };
}

describe('existing auth endpoint throttle coverage', () => {
  it.each(routes)('$route retains its existing @Throttle limit and cannot bypass it by forging X-Forwarded-For',
    async ({ controller, handler, limit }) => {
      const { guard, storage } = fixture();
      await guard.onModuleInit();
      const attempt = (index: number, ip = '198.51.100.7') => guard.canActivate(new ExecutionContextHost([{
        ip, ips: [`203.0.113.${index}`, ip], body: {},
        headers: { 'x-forwarded-for': `203.0.113.${index}` },
      }, { header: () => undefined }], controller, handler));
      for (let index = 0; index < limit; index++) expect(await attempt(index)).toBe(true);
      await expect(attempt(limit)).rejects.toMatchObject({ status: 429 });
      expect(storage.increment).toHaveBeenCalledWith(expect.any(String), 60_000, limit, 60_000, 'default');
      const keys = storage.increment.mock.calls.map(call => call[0]);
      expect(new Set(keys).size).toBe(1);
      // A separate resolved peer retains its own IP quota.
      expect(await attempt(99, '198.51.100.8')).toBe(true);
    });

  it('retains account-level recovery admission across distinct resolved peer IPs', async () => {
    const { guard } = fixture();
    await guard.onModuleInit();
    const attempt = (index: number) => guard.canActivate(new ExecutionContextHost([{
      ip: `198.51.100.${index}`, body: { email: 'owner@example.test' }, headers: {},
    }, { header: () => undefined }], AuthLifecycleController, AuthLifecycleController.prototype.forgot));
    for (let index = 1; index <= 5; index++) expect(await attempt(index)).toBe(true);
    await expect(attempt(6)).rejects.toMatchObject({ status: 429 });
  });
});
