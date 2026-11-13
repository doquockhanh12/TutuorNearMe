import { NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { createReadTestApp, OTHER_ID , READ_CONTEXT_HEADERS} from '../../test/read-test-app.js';
import { CompletionService } from './completion.service.js';

// HTTP contracts use adapter doubles; authoritative ownership and evidence checks live in the DB RPC.
describe('Private attendance HTTP admission', () => {
  let h: Awaited<ReturnType<typeof createReadTestApp>>;
  let command: MockInstance<CompletionService['command']>;
  const body = () => ({ operationId: randomUUID(), captureId: randomUUID(), captureNonce: randomUUID() });
  const post = (input: object, path = `lessons/${OTHER_ID}/attendance`) =>
    request(h.app.getHttpServer()).post(`/api/${path}`).set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS).send(input);

  beforeAll(async () => {
    h = await createReadTestApp();
    command = vi.spyOn(h.app.get(CompletionService), 'command').mockRejectedValue(new NotFoundException('Lesson not found'));
  });
  afterAll(async () => { vi.restoreAllMocks(); await h?.app.close(); });
  beforeEach(() => {
    h.identity.role = 'tutor'; h.identity.status = 'active'; h.identity.identity_verification_status = 'verified';
    command.mockReset().mockRejectedValue(new NotFoundException('Lesson not found'));
  });

  it('requires authentication and tutor role before any business RPC', async () => {
    await request(h.app.getHttpServer()).post(`/api/lessons/${OTHER_ID}/attendance`).send(body()).expect(401);
    for (const role of ['learner', 'admin']) {
      h.identity.role = role;
      await post(body()).expect(403);
      await post({ operationId: randomUUID() }, `lessons/${OTHER_ID}/attendance/evidence/upload-intent`).expect(403);
    }
    expect(command).not.toHaveBeenCalled();
  });

  it('passes participant ownership to the authoritative RPC without exposing private lesson data', async () => {
    const input = body();
    const response = await post(input).expect(404);
    expect(command).toHaveBeenCalledWith(expect.objectContaining({ role: 'tutor' }), OTHER_ID, 'attendance', input);
    expect(JSON.stringify(response.body)).not.toContain(input.captureNonce);
  });

  it('rejects client verification and timestamps before the RPC', async () => {
    await post({ ...body(), verificationResult: 'verified' }).expect(400);
    await post({ ...body(), recordedAt: new Date().toISOString() }).expect(400);
    expect(command).not.toHaveBeenCalled();
  });

  it('returns the backend review-required result with no public storage key', async () => {
    command.mockResolvedValueOnce({ lessonId: OTHER_ID, attendanceId: randomUUID(), verificationResult: 'review_required', recordedAt: '2026-10-21T03:00:00.000Z' });
    const response = await post(body()).expect(200);
    expect(response.body).toMatchObject({ verificationResult: 'review_required', recordedAt: '2026-10-21T03:00:00.000Z' });
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(response.body).not.toHaveProperty('objectPath');
  });
});
