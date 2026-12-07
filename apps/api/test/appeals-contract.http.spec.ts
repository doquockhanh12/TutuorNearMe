import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppealsService } from '../src/appeals/appeals.service.js';
import { MessagingService } from '../src/messaging/messaging.service.js';
import { NotificationsService } from '../src/notifications/notifications.service.js';
import { createReadTestApp, OTHER_ID , READ_CONTEXT_HEADERS} from './read-test-app.js';

describe('Appeals private HTTP contract and mutation query validation (mocked business adapters)', () => {
  let h: Awaited<ReturnType<typeof createReadTestApp>>;
  const body = () => ({ operationId: randomUUID(), issueId: OTHER_ID, reason: 'other',
    content: 'A sufficiently detailed account of what happened.', truthful: true,
    evidence: [{ url: 'https://evidence.example.invalid/source', description: 'Supporting source.' }] });
  beforeEach(async () => { h = await createReadTestApp({ chatV2: true }); });
  afterEach(async () => { vi.restoreAllMocks(); await h?.app.close(); });

  it('serves private cache headers on every appeal response', async () => {
    const service = h.app.get(AppealsService);
    vi.spyOn(service, 'eligibleIssues').mockResolvedValue({ data: [], meta: { page: 1, limit: 20, hasMore: false } });
    vi.spyOn(service, 'list').mockResolvedValue({ data: [], meta: { page: 1, limit: 20, hasMore: false } });
    vi.spyOn(service, 'detail').mockResolvedValue({ id: OTHER_ID } as never);
    vi.spyOn(service, 'create').mockResolvedValue({ id: OTHER_ID } as never);
    vi.spyOn(service, 'respond').mockResolvedValue({ id: OTHER_ID } as never);
    const input = body(); const { issueId: _issueId, reason: _reason, ...response } = input;
    for (const [method, path, payload] of [
      ['get', 'appeals', undefined], ['get', 'appeals/issues', undefined], ['get', `appeals/${OTHER_ID}`, undefined],
      ['post', 'appeals', input], ['post', `appeals/${OTHER_ID}/responses`, response],
    ] as const) {
      const call = request(h.app.getHttpServer())[method](`/api/${path}`).set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS);
      const result = await (payload ? call.send(payload) : call);
      expect(result.status).toBe(method === 'get' ? 200 : 201);
      expect(result.headers['cache-control']).toBe('private, no-store');
    }
  });

  it('rejects client role, owner and outcome fields before appeal creation', async () => {
    const create = vi.spyOn(h.app.get(AppealsService), 'create');
    for (const extra of [{ appellantId: OTHER_ID }, { role: 'admin' }, { status: 'approved' }, { reviewedAt: new Date().toISOString() }]) {
      await request(h.app.getHttpServer()).post('/api/appeals').set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS).send({ ...body(), ...extra }).expect(400);
    }
    expect(create).not.toHaveBeenCalled();
  });

  it('rejects actor/recipient query injection on message and notification mutations', async () => {
    const send = vi.spyOn(h.app.get(MessagingService), 'send');
    const read = vi.spyOn(h.app.get(NotificationsService), 'markRead');
    await request(h.app.getHttpServer()).post(`/api/conversations/${OTHER_ID}/messages?senderId=${OTHER_ID}`)
      .set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS).send({ operationId: randomUUID(), text: 'Private message' }).expect(400);
    await request(h.app.getHttpServer()).patch(`/api/notifications/${OTHER_ID}/read?recipientId=${OTHER_ID}`)
      .set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS).send({}).expect(400);
    expect(send).not.toHaveBeenCalled(); expect(read).not.toHaveBeenCalled();
  });

  it('rejects unrecognized query parameters before appeal reads or writes', async () => {
    const service = h.app.get(AppealsService);
    const detail = vi.spyOn(service, 'detail'); const create = vi.spyOn(service, 'create'); const respond = vi.spyOn(service, 'respond');
    const { issueId: _issueId, reason: _reason, ...response } = body();
    await request(h.app.getHttpServer()).get(`/api/appeals/${OTHER_ID}?accountId=${OTHER_ID}`).set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS).expect(400);
    await request(h.app.getHttpServer()).post(`/api/appeals?accountId=${OTHER_ID}`).set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS).send(body()).expect(400);
    await request(h.app.getHttpServer()).post(`/api/appeals/${OTHER_ID}/responses?accountId=${OTHER_ID}`).set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS).send(response).expect(400);
    expect(detail).not.toHaveBeenCalled(); expect(create).not.toHaveBeenCalled(); expect(respond).not.toHaveBeenCalled();
  });
});
