import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { RequestsService } from '../../src/requests/requests.service.js';
import { createReadTestApp, READ_CONTEXT_HEADERS, TUTOR_ID } from '../read-test-app.js';

describe('S2 request list and detail role scope', () => {
  let harness: Awaited<ReturnType<typeof createReadTestApp>>;
  beforeAll(async () => { harness = await createReadTestApp(); });
  afterAll(async () => { await harness?.app.close(); });

  it.each(['admin', 'super_admin'])('T-API-109-AUTH-RBAC T-API-110-AUTH-RBAC deny %s before reading request data', async role => {
    harness.identity.role = role;
    harness.identity.status = 'active';
    harness.identity.identity_verification_status = 'verified';
    const service = harness.app.get(RequestsService);
    const list = vi.spyOn(service, 'list');
    const detail = vi.spyOn(service, 'detail');
    try {
      for (const path of ['/api/requests', '/api/requests/' + TUTOR_ID]) {
        await request(harness.app.getHttpServer()).get(path)
          .set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS).expect(403);
      }
      expect(list).not.toHaveBeenCalled();
      expect(detail).not.toHaveBeenCalled();
    } finally {
      list.mockRestore();
      detail.mockRestore();
    }
  });
});
