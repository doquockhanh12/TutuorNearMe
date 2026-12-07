import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CsrfService } from '../../src/auth/csrf.service.js';
import { getAuthCookieName } from '../../src/auth/session-cookie.config.js';
import { ClassesService } from '../../src/classes/classes.service.js';
import { MessagingService } from '../../src/messaging/messaging.service.js';
import { createReadTestApp, OTHER_ID, READ_CONTEXT_HEADERS, TUTOR_ID } from '../read-test-app.js';

const operationId = randomUUID();
const routes = [
  { id: '078', method: 'get', path: '/api/conversations', role: 'learner' },
  { id: '079', method: 'get', path: `/api/conversations/${OTHER_ID}/messages`, role: 'tutor' },
  { id: '227', method: 'post', path: '/api/commercial-offers', role: 'tutor', body: { operationId, sourceMessageId: OTHER_ID, format: 'online' } },
  { id: '228', method: 'post', path: `/api/commercial-offers/${OTHER_ID}/accept`, role: 'learner', body: { operationId, paymentConsent: true } },
  { id: '229', method: 'post', path: `/api/commercial-offers/${OTHER_ID}/cancel`, role: 'tutor', body: {} },
  { id: '230', method: 'post', path: `/api/commercial-offers/${OTHER_ID}/reject`, role: 'learner', body: {} },
  { id: '231', method: 'post', path: '/api/conversations', role: 'learner', body: { operationId, counterpartyUserId: OTHER_ID } },
  { id: '232', method: 'post', path: `/api/conversations/${OTHER_ID}/invitations`, role: 'tutor', body: { operationId, format: 'online', offeringId: OTHER_ID } },
  { id: '233', method: 'post', path: `/api/conversations/${OTHER_ID}/messages`, role: 'learner', body: { operationId, text: 'Message fixture' } },
] as const;

describe('TF-DEFER-02 keeps Core V1 conversation and offer routes closed', () => {
  let harness: Awaited<ReturnType<typeof createReadTestApp>>;
  let handlers: ReturnType<typeof vi.spyOn>[];

  beforeAll(async () => {
    harness = await createReadTestApp();
    const messaging = harness.app.get(MessagingService);
    const classes = harness.app.get(ClassesService);
    handlers = [
      vi.spyOn(messaging, 'list'), vi.spyOn(messaging, 'messages'), vi.spyOn(messaging, 'start'),
      vi.spyOn(messaging, 'invite'), vi.spyOn(messaging, 'send'), vi.spyOn(messaging, 'terminateInvitation'),
      vi.spyOn(classes, 'createOffer'), vi.spyOn(classes, 'acceptOffer'),
    ];
  });
  beforeEach(() => { vi.clearAllMocks(); });
  afterAll(async () => { vi.restoreAllMocks(); await harness?.app.close(); });

  it.each(routes)('T-API-$id-BOUNDARY rejects authorized V1 requests in cookie and bearer mode', async route => {
    harness.identity.role = route.role;
    const csrf = harness.app.get(CsrfService);
    const pair = csrf.issue({ kind: 'authenticated', sessionId: TUTOR_ID });
    const cookie = `${getAuthCookieName('access', 'development')}=valid; ${csrf.cookieName}=${pair.nonce}`;
    for (const transport of ['cookie', 'bearer'] as const) {
      const call = request(harness.app.getHttpServer())[route.method](route.path).set(READ_CONTEXT_HEADERS);
      if (transport === 'cookie') {
        call.set('Cookie', cookie).set('Origin', 'http://localhost:5173').set('X-CSRF-Token', pair.token);
      } else {
        call.set('Authorization', 'Bearer valid');
      }
      if ('body' in route) call.send(route.body);
      const response = await call.expect(403);
      expect(response.body).toMatchObject({ code: 'CHAT_V2_DEFERRED', message: 'Messaging is reserved for a later release' });
    }
    for (const handler of handlers) expect(handler).not.toHaveBeenCalled();
  });

  it('keeps unauthenticated or role-ineligible calls at their original boundaries', async () => {
    await request(harness.app.getHttpServer()).get('/api/conversations').expect(401);
    harness.identity.role = 'learner';
    const response = await request(harness.app.getHttpServer()).post('/api/commercial-offers')
      .set(READ_CONTEXT_HEADERS).set('Authorization', 'Bearer valid').send(routes[2].body).expect(403);
    expect(response.body.code).not.toBe('CHAT_V2_DEFERRED');
    for (const handler of handlers) expect(handler).not.toHaveBeenCalled();
  });
});
