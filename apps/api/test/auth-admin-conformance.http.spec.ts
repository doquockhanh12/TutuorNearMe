import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, MODULE_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { getStorageToken, ThrottlerStorageService } from '@nestjs/throttler';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module.js';

// Keep the spy's query history scoped to the HTTP request. A delayed periodic
// cleanup on a busy runner must not look like a query from an anonymous caller.
vi.mock(import('../src/prisma/background-worker.js'), async importOriginal => ({
  ...await importOriginal(),
  scheduleBackgroundWorker: () => () => {},
}));
import { IS_PUBLIC_KEY } from '../src/auth/public.decorator.js';
import { IS_PROVISIONING_KEY } from '../src/auth/provisioning/provisioning.decorator.js';
import { ROLES_KEY } from '../src/auth/roles.decorator.js';
import { createReadTestApp, OTHER_ID , READ_CONTEXT_HEADERS} from './read-test-app.js';

// Discover mounted controllers, including nested modules; no generated-report dependency.
const modules = new Set<Function>();
const controllers = new Set<Function>();
async function collect(rawModule: unknown): Promise<void> {
  const resolved = await rawModule;
  const module = typeof resolved === 'function' ? resolved
    : resolved && typeof resolved === 'object' && 'module' in resolved ? resolved.module : undefined;
  if (typeof module !== 'function' || modules.has(module)) return;
  modules.add(module);
  for (const controller of Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, module) ?? []) controllers.add(controller);
  await Promise.all((Reflect.getMetadata(MODULE_METADATA.IMPORTS, module) ?? []).map(collect));
}
await collect(AppModule);
const routes = [...controllers].flatMap(controller => Object.getOwnPropertyNames(controller.prototype).flatMap(name => {
  const handler = controller.prototype[name];
  const method = Reflect.getMetadata(METHOD_METADATA, handler);
  if (method === undefined || (Reflect.getMetadata(IS_PUBLIC_KEY, handler) ?? Reflect.getMetadata(IS_PUBLIC_KEY, controller))
    || (Reflect.getMetadata(IS_PROVISIONING_KEY, handler) ?? Reflect.getMetadata(IS_PROVISIONING_KEY, controller))) return [];
  const path = `/api/${Reflect.getMetadata(PATH_METADATA, controller)}/${Reflect.getMetadata(PATH_METADATA, handler)}`
    .replace(/\/+/g, '/').replace(/\/$/, '').replace(/:[^/]+/g, OTHER_ID);
  if (/^\/api\/(?:identity(?:\/|$)|admin\/identity(?:\/|$))/.test(path)) return [];
  const roles: string[] | undefined = Reflect.getMetadata(ROLES_KEY, handler) ?? Reflect.getMetadata(ROLES_KEY, controller);
  return [{ method: RequestMethod[method].toLowerCase() as 'get' | 'post' | 'patch' | 'put' | 'delete', path, roles }];
}));

describe('Mounted non-identity endpoint authentication boundaries (real guards, mocked adapters)', () => {
  let h: Awaited<ReturnType<typeof createReadTestApp>>;
  beforeEach(async () => { h = await createReadTestApp(); });
  afterEach(async () => { await h?.app.close(); });

  for (const route of routes) it(`${route.method} ${route.path} denies anonymous, invalid/revoked/foreign session, suspended and wrong-role access`, async () => {
    const call = () => {
      // Each request is an isolated authorization probe; rate-limit behavior has its own suites.
      h.app.get<ThrottlerStorageService>(getStorageToken()).onApplicationShutdown();
      return request(h.app.getHttpServer())[route.method](route.path);
    };
    await call().expect(401);
    await call().set('Authorization', 'Bearer invalid').set(READ_CONTEXT_HEADERS).expect(401);
    h.db.sessions.findUnique.mockResolvedValueOnce(null);
    await call().set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS).expect(401);
    h.db.sessions.findUnique.mockResolvedValueOnce({ user_id: OTHER_ID, not_after: new Date(0) });
    await call().set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS).expect(401);
    h.db.sessions.findUnique.mockResolvedValueOnce({ user_id: '44444444-4444-4444-8444-444444444444', not_after: null });
    await call().set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS).expect(401);
    h.identity.status = 'suspended';
    await call().set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS).expect(401);
    h.identity.status = 'active';
    if (route.roles) {
      for (const role of ['learner', 'tutor', 'admin', 'super_admin'].filter(role => !route.roles!.includes(role))) {
        h.identity.role = role;
        await call().set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS).expect(403);
      }
    }
    if (route.method !== 'get') {
      h.identity.role = route.roles?.[0] ?? 'learner';
      await call().set('Cookie', 'tnm_access_dev=valid').set(READ_CONTEXT_HEADERS).set('Origin', 'http://localhost:5173').send({}).expect(403);
    }
    expect(h.db.$queryRaw).not.toHaveBeenCalled();
    expect(h.db.$executeRaw).not.toHaveBeenCalled();
  });
});
