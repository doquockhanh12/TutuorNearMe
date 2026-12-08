import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ClassesReadService } from '../../src/classes/classes-read.service.js';
import { createReadTestApp, OTHER_ID, READ_CONTEXT_HEADERS } from '../read-test-app.js';

describe('S2 class post reads and the staff boundary', () => {
  let fixture: Awaited<ReturnType<typeof createReadTestApp>>;
  const list = vi.fn().mockResolvedValue({ data: [], meta: { page: 1, limit: 20, hasMore: false } });
  const detail = vi.fn();

  beforeAll(async () => {
    fixture = await createReadTestApp();
    const classes = fixture.app.get(ClassesReadService);
    vi.spyOn(classes, 'list').mockImplementation(list);
    vi.spyOn(classes, 'detail').mockImplementation(detail);
  });
  afterAll(async () => { await fixture?.app.close(); });

  it.each(['admin', 'super_admin'])('T-API-075-AUTH-RBAC T-API-076-AUTH-RBAC denies the %s role', async role => {
    fixture.identity.role = role;
    for (const endpoint of ['/api/classes', '/api/classes/' + OTHER_ID]) {
      const response = await request(fixture.app.getHttpServer()).get(endpoint)
        .set(READ_CONTEXT_HEADERS).set('Authorization', 'Bearer valid');
      expect(response.status).toBe(403);
    }
    expect(list).not.toHaveBeenCalled();
    expect(detail).not.toHaveBeenCalled();
  });

  it('T-API-075-AUTH-RBAC T-API-076-AUTH-RBAC denies an expired session before reading any rows', async () => {
    fixture.identity.role = 'learner';
    for (const endpoint of ['/api/classes', '/api/classes/' + OTHER_ID]) {
      fixture.db.sessions.findUnique.mockResolvedValueOnce({ user_id: OTHER_ID, not_after: new Date(0) });
      const response = await request(fixture.app.getHttpServer()).get(endpoint)
        .set(READ_CONTEXT_HEADERS).set('Authorization', 'Bearer valid');
      expect(response.status).toBe(401);
    }
    expect(list).not.toHaveBeenCalled();
    expect(detail).not.toHaveBeenCalled();
  });
});
