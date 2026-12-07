import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClassesService } from '../src/classes/classes.service.js';
import { createReadTestApp, OTHER_ID, TUTOR_ID , READ_CONTEXT_HEADERS} from './read-test-app.js';

const routes = [
  { path: `/api/requests/${OTHER_ID}/fund`, method: 'fundPendingRequest', consent: false },
  { path: `/api/classes/${OTHER_ID}/applications/${TUTOR_ID}/accept`, method: 'acceptApplication', consent: true },
  { path: `/api/commercial-offers/${OTHER_ID}/accept`, method: 'acceptOffer', consent: true },
] as const;
const injectedFields = [
  ['amountMinor', '1'], ['learnerId', TUTOR_ID], ['tutorId', OTHER_ID],
  ['status', 'accepted'], ['fundingStatus', 'reserved'],
] as const;

describe('Pre-match financial command payload regression', () => {
  let h: Awaited<ReturnType<typeof createReadTestApp>>;
  const mutations = { fundPendingRequest: vi.fn(), acceptApplication: vi.fn(), acceptOffer: vi.fn() };
  beforeAll(async () => {
    h = await createReadTestApp({ chatV2: true });
    const classes = h.app.get(ClassesService);
    for (const route of routes) vi.spyOn(classes, route.method).mockImplementation(mutations[route.method]);
  });
  beforeEach(() => { h.identity.role = 'learner'; vi.clearAllMocks(); });
  afterAll(async () => { vi.restoreAllMocks(); await h?.app.close(); });

  const post = (path: string, body: object) => request(h.app.getHttpServer()).post(path)
    .set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS).send(body);

  it.each(routes.flatMap(route => injectedFields.map(([field, value]) => ({ ...route, field, value }))))(
    '$method rejects forged $field before mutation', async route => {
      await post(route.path, { operationId: randomUUID(), ...(route.consent ? { paymentConsent: true } : {}),
        [route.field]: route.value }).expect(400);
      expect(mutations[route.method]).not.toHaveBeenCalled();
    },
  );

  it.each(routes)('$method requires UUIDv4 rather than accepting any valid UUID version', async route => {
    await post(route.path, { operationId: '11111111-1111-1111-8111-111111111111',
      ...(route.consent ? { paymentConsent: true } : {}) }).expect(400);
    expect(mutations[route.method]).not.toHaveBeenCalled();
  });
});
