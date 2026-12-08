import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ReviewsService } from '../../src/reviews/reviews.service.js';
import { createReadTestApp, READ_CONTEXT_HEADERS, TUTOR_ID } from '../read-test-app.js';

describe('S2 role boundary for reading approved lesson reviews', () => {
  let harness: Awaited<ReturnType<typeof createReadTestApp>>;
  beforeAll(async () => { harness = await createReadTestApp(); });
  afterAll(async () => { await harness?.app.close(); });

  const paths = [`/api/tutors/${TUTOR_ID}/reviews`, '/api/tutors/me/reviews'];
  const read = (path: string) => request(harness.app.getHttpServer()).get(path)
    .set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS);

  it.each(['admin', 'super_admin'])('T-API-125-AUTH-RBAC and T-API-136-AUTH-RBAC deny %s before reading a review', async role => {
    harness.identity.role = role;
    harness.identity.status = 'active';
    harness.identity.identity_verification_status = 'verified';
    const service = vi.spyOn(harness.app.get(ReviewsService), 'list');
    try {
      for (const path of paths) await read(path).expect(403);
      expect(service).not.toHaveBeenCalled();
    } finally { service.mockRestore(); }
  });

  it.each(['unverified', 'pending', 'rejected'])('T-API-125-AUTH-RBAC denies Learner with identity state %s', async status => {
    harness.identity.role = 'learner';
    harness.identity.status = 'active';
    harness.identity.identity_verification_status = status;
    const response = await read(paths[0]).expect(403);
    expect(response.body.code).toBe('IDENTITY_VERIFICATION_REQUIRED');
  });
});
