import { NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { SavedTutorsService } from '../src/learners/saved-tutors.service.js';
import { MessagingService } from '../src/messaging/messaging.service.js';
import { ReviewsService } from '../src/reviews/reviews.service.js';
import { NotificationsService } from '../src/notifications/notifications.service.js';
import { createReadTestApp, OTHER_ID, TUTOR_ID , READ_CONTEXT_HEADERS} from './read-test-app.js';

// Unit HTTP contract only: JWT/Prisma adapters are test doubles. Real DB coverage is separate.
describe('shared lifecycle HTTP validation, RBAC and KYC contracts (unit)', () => {
  let h: Awaited<ReturnType<typeof createReadTestApp>>;
  let send: MockInstance<MessagingService['send']>;
  let review: MockInstance<ReviewsService['create']>;
  let save: MockInstance<SavedTutorsService['save']>;
  let ack: MockInstance<NotificationsService['markRead']>;
  const message = () => ({ operationId: randomUUID(), text: 'Hello tutor' });
  const reviewInput = () => ({ operationId: randomUUID(), rating: 5, comment: 'Clear lesson' });
  const call = (method: 'post' | 'put' | 'patch' | 'get', path: string, body?: object) => {
    const req = request(h.app.getHttpServer())[method](`/api/${path}`).set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS);
    return body === undefined ? req : req.send(body);
  };

  beforeAll(async () => {
    h = await createReadTestApp({ chatV2: true });
    send = vi.spyOn(h.app.get(MessagingService), 'send').mockRejectedValue(new NotFoundException('Conversation not found'));
    review = vi.spyOn(h.app.get(ReviewsService), 'create').mockRejectedValue(new NotFoundException('Lesson not found'));
    save = vi.spyOn(h.app.get(SavedTutorsService), 'save').mockRejectedValue(new NotFoundException('Tutor not found'));
    ack = vi.spyOn(h.app.get(NotificationsService), 'markRead').mockRejectedValue(new NotFoundException('Notification not found'));
  });
  afterAll(async () => { vi.restoreAllMocks(); await h?.app.close(); });
  beforeEach(() => { h.identity.role = 'learner'; h.identity.status = 'active'; h.identity.identity_verification_status = 'verified'; vi.clearAllMocks(); });

  it.each([
    ['post', `conversations/${OTHER_ID}/messages`, message()],
    ['post', `lessons/${OTHER_ID}/review`, reviewInput()],
    ['put', `users/me/saved-tutors/${TUTOR_ID}`, {}],
    ['patch', `notifications/${OTHER_ID}/read`, {}],
  ] as const)('%s %s requires real authentication before business service', async (method, path, body) => {
    await request(h.app.getHttpServer())[method](`/api/${path}`).send(body).expect(401);
    expect(send).not.toHaveBeenCalled(); expect(review).not.toHaveBeenCalled(); expect(save).not.toHaveBeenCalled(); expect(ack).not.toHaveBeenCalled();
  });

  it('allows text chat to Learner/Tutor without treating chat as a verified learning mutation, but denies Admin and suspended actors', async () => {
    for (const role of ['learner','tutor']) {
      h.identity.role = role; h.identity.identity_verification_status = 'unverified';
      await call('post', `conversations/${OTHER_ID}/messages`, message()).expect(404);
    }
    expect(send).toHaveBeenCalledTimes(2); send.mockClear();
    h.identity.role = 'admin'; await call('post', `conversations/${OTHER_ID}/messages`, message()).expect(403);
    h.identity.role = 'learner'; h.identity.status = 'suspended'; await call('post', `conversations/${OTHER_ID}/messages`, message()).expect(401);
    expect(send).not.toHaveBeenCalled();
  });

  it('requires verified Learner for review and forbids client self-verification or Tutor review mutation', async () => {
    for (const state of ['unverified','pending','rejected']) {
      h.identity.identity_verification_status = state;
      const denied = await call('post', `lessons/${OTHER_ID}/review`, reviewInput()).expect(403);
      expect(denied.body.code).toBe('IDENTITY_VERIFICATION_REQUIRED');
    }
    h.identity.identity_verification_status = 'verified'; h.identity.role = 'tutor';
    await call('post', `lessons/${OTHER_ID}/review`, reviewInput()).expect(403);
    expect(review).not.toHaveBeenCalled();
    h.identity.role = 'learner';
    await call('post', `lessons/${OTHER_ID}/review`, reviewInput()).expect(404);
    expect(review).toHaveBeenCalledOnce();
  });

  it('permits owned saved-set operations before KYC but never for Tutor/Admin', async () => {
    h.identity.identity_verification_status = 'unverified';
    await call('put', `users/me/saved-tutors/${TUTOR_ID}`, {}).expect(404);
    expect(save).toHaveBeenCalledOnce(); save.mockClear();
    for (const role of ['tutor','admin']) {
      h.identity.role = role; await call('put', `users/me/saved-tutors/${TUTOR_ID}`, {}).expect(403);
    }
    expect(save).not.toHaveBeenCalled();
  });

  it.each([
    {}, { operationId: randomUUID(), text: '' }, { operationId: randomUUID(), text: '   \n\t' },
    { operationId: 'not-a-key', text: 'Hello' }, { operationId: randomUUID(), text: 'x'.repeat(4001) },
    { operationId: randomUUID(), text: 'Hello', senderId: OTHER_ID },
    { operationId: randomUUID(), text: 'Hello', feePerSessionMinor: '1' },
    { operationId: randomUUID(), text: 'Hello', attachment: 'private-storage-key' },
  ])('rejects invalid or privilege/commerce message payload %j before service', async input => {
    await call('post', `conversations/${OTHER_ID}/messages`, input).expect(400); expect(send).not.toHaveBeenCalled();
  });

  it.each([
    {}, { operationId: randomUUID(), rating: 0 }, { operationId: randomUUID(), rating: 11 },
    { operationId: randomUUID(), rating: 3.5 }, { operationId: randomUUID(), rating: '5' },
    { operationId: randomUUID(), rating: 5, comment: '   ' },
    { operationId: randomUUID(), rating: 5, comment: 'x'.repeat(2001) },
    { operationId: randomUUID(), rating: 5, moderation_status: 'approved' },
    { operationId: randomUUID(), rating: 5, reviewer_id: OTHER_ID },
    { operationId: randomUUID(), rating: 5, reviewee_id: TUTOR_ID },
  ])('rejects invalid rating and forged review authority %j before service', async input => {
    await call('post', `lessons/${OTHER_ID}/review`, input).expect(400); expect(review).not.toHaveBeenCalled();
  });

  it('rejects malformed path UUIDs, saved-set owner overrides and notification state escalation', async () => {
    await call('post', 'conversations/not-a-uuid/messages', message()).expect(400);
    await call('post', 'lessons/not-a-uuid/review', reviewInput()).expect(400);
    await call('put', `users/me/saved-tutors/${TUTOR_ID}`, { learnerId: OTHER_ID }).expect(400);
    await call('put', `users/me/saved-tutors/${TUTOR_ID}?userId=${OTHER_ID}`, {}).expect(400);
    await call('patch', `notifications/${OTHER_ID}/read`, { read_at: null }).expect(400);
    await call('patch', `notifications/${OTHER_ID}/read`, { recipient_id: TUTOR_ID }).expect(400);
    expect(send).not.toHaveBeenCalled(); expect(review).not.toHaveBeenCalled(); expect(save).not.toHaveBeenCalled(); expect(ack).not.toHaveBeenCalled();
  });
});
