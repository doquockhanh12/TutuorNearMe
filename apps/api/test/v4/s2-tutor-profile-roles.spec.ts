import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { TutorsService } from '../../src/tutors/tutors.service.js';
import { createReadTestApp, OTHER_ID, READ_CONTEXT_HEADERS } from '../read-test-app.js';

const path = '/api/tutors/me/profile';

describe('Tutor profile HTTP read authorization', () => {
  let harness: Awaited<ReturnType<typeof createReadTestApp>>;
  beforeAll(async () => { harness = await createReadTestApp(); });
  afterAll(async () => { await harness?.app.close(); });

  it.each(['admin', 'super_admin'])('T-API-135-AUTH-RBAC refuses %s before reading a Tutor profile', async role => {
    harness.identity.role = role;
    const service = harness.app.get(TutorsService);
    const read = vi.spyOn(service, 'getOwnProfile');
    try {
      await request(harness.app.getHttpServer()).get(path).set(READ_CONTEXT_HEADERS).set('Cookie', 'tnm_access_dev=valid').expect(403);
      expect(read).not.toHaveBeenCalled();
    } finally { read.mockRestore(); }
  });

  it('T-API-135-AUTH-RBAC refuses an expired Tutor session', async () => {
    harness.identity.role = 'tutor';
    harness.db.sessions.findUnique.mockResolvedValue({ user_id: OTHER_ID, not_after: new Date('2020-01-01T00:00:00Z') });
    try {
      await request(harness.app.getHttpServer()).get(path).set(READ_CONTEXT_HEADERS).set('Cookie', 'tnm_access_dev=valid').expect(401);
    } finally {
      harness.db.sessions.findUnique.mockResolvedValue({ user_id: OTHER_ID, not_after: null });
    }
  });
});
