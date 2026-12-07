import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { IdentityService } from '../../src/identity/identity.service.js';
import { createReadTestApp, READ_CONTEXT_HEADERS, USER_ID } from '../read-test-app.js';

const identityRoutes = [
  ['T-API-082-SCOPE-DOC', 'get', 'challenge'],
  ['T-API-234-SCOPE-DOC', 'post', 'document/complete'],
  ['T-API-235-SCOPE-DOC', 'post', 'document/start'],
  ['T-API-236-SCOPE-DOC', 'post', 'document/transport-grant'],
  ['T-API-237-SCOPE-DOC', 'post', 'face/complete'],
  ['T-API-238-SCOPE-DOC', 'post', 'face/start'],
  ['T-API-239-SCOPE-DOC', 'post', 'nfc/complete'],
  ['T-API-240-SCOPE-DOC', 'post', 'nfc/start'],
  ['T-API-241-SCOPE-DOC', 'post', 'start'],
  ['T-API-242-SCOPE-DOC', 'post', 'submit'],
  ['T-API-243-SCOPE-DOC', 'post', 'submit-provider'],
] as const;

describe('S1 identity HTTP boundaries with synthetic provider and database dependencies', () => {
  let harness: Awaited<ReturnType<typeof createReadTestApp>>;
  beforeAll(async () => {
    harness = await createReadTestApp({ identityProxySecret: randomBytes(32).toString('base64') });
  });
  afterAll(async () => { await harness?.app.close(); });

  it.each(identityRoutes)('%s preserves role and session checks on %s %s', async (_id, method, suffix) => {
    const path = '/api/identity/verification/' + suffix;
    const guest = await request(harness.app.getHttpServer())[method](path).expect(401);
    expect(guest.body).not.toHaveProperty('authorizationUrl');
    harness.identity.role = 'admin';
    try {
      const wrongRole = await request(harness.app.getHttpServer())[method](path)
        .set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS).expect(403);
      expect(JSON.stringify(wrongRole.body)).not.toMatch(/uploadGrant|authorizationUrl|serviceUrl/);
    } finally { harness.identity.role = 'learner'; }
  });

  it.each([
    ['T-API-084-SCOPE-DOC', '/api/internal/ekyc/upload/authorize'],
    ['T-API-085-SCOPE-DOC', '/api/internal/ekyc/upload/face/authorize'],
  ])('%s requires proxy authorization independently of the browser session', async (_id, path) => {
    const response = await request(harness.app.getHttpServer()).get(path)
      .set('Cookie', 'tnm_access_dev=valid').set(READ_CONTEXT_HEADERS).expect(401);
    expect(JSON.stringify(response.body)).not.toMatch(/uploadGrant|authorizationUrl|serviceUrl/);
  });

  it.each([
    ['T-API-304-SCOPE-DOC', '/api/v2/transaction/' + randomUUID()],
    ['T-API-305-SCOPE-DOC', '/api/v2/transaction/start'],
  ])('%s is outside the Website API transport', async (_id, path) => {
    await request(harness.app.getHttpServer()).post(path)
      .set('Cookie', 'tnm_access_dev=valid').set(READ_CONTEXT_HEADERS).expect(404);
  });

  it('T-API-083-CONTRACT T-API-083-AUTH-RBAC reads only the selected account identity status', async () => {
    const read = vi.spyOn(harness.app.get(IdentityService), 'getVerificationStatus')
      .mockResolvedValue({ status: 'unverified', verifiedAt: null, session: null } as never);
    const path = '/api/identity/verification/status';
    await request(harness.app.getHttpServer()).get(path).expect(401);
    const response = await request(harness.app.getHttpServer()).get(path)
      .set('Cookie', 'tnm_access_dev=valid').set(READ_CONTEXT_HEADERS).expect(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toEqual({ status: 'unverified', verifiedAt: null, session: null });
    expect(read.mock.calls).toEqual([[USER_ID]]);
    read.mockRestore();
  });
});
