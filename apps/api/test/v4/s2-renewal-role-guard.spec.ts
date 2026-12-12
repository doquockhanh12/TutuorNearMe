import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CsrfService } from '../../src/auth/csrf.service.js';
import { ClassesService } from '../../src/classes/classes.service.js';
import { createReadTestApp, OTHER_ID, READ_CONTEXT_HEADERS, TUTOR_ID } from '../read-test-app.js';

const list = '/api/renewal-proposals';
const detail = `${list}/${TUTOR_ID}`;
const create = `/api/requests/${TUTOR_ID}/renewal-proposals`;
const accept = `${detail}/accept`;

const requests = (harness: Awaited<ReturnType<typeof createReadTestApp>>) => {
  const csrf = harness.app.get(CsrfService);
  const token = csrf.issue({ kind: 'authenticated', sessionId: TUTOR_ID });
  const http = request(harness.app.getHttpServer());
  const cookie = `tnm_access_dev=valid; ${csrf.cookieName}=${token.nonce}`;
  const authorize = (call: request.Test) => call.set(READ_CONTEXT_HEADERS).set('Cookie', cookie)
    .set('Origin', 'http://localhost:5173').set('X-CSRF-Token', token.token);
  return [() => authorize(http.get(list)), () => authorize(http.get(detail)), () => authorize(http.post(create)), () => authorize(http.post(accept))];
};

describe('renewal session and admin guards', () => {
  let harness: Awaited<ReturnType<typeof createReadTestApp>>;
  beforeAll(async () => { harness = await createReadTestApp(); });
  afterAll(async () => { await harness?.app.close(); });

  it.each(['admin', 'super_admin'])('T-API-107/108/273/279 outside-role %s receives 403 before services', async role => {
    harness.identity.role = role;
    const service = harness.app.get(ClassesService);
    const calls = [vi.spyOn(service, 'listRenewalProposals'), vi.spyOn(service, 'readRenewalProposal'),
      vi.spyOn(service, 'createRenewalProposal'), vi.spyOn(service, 'acceptRenewalProposal')];
    try {
      for (const call of requests(harness)) await call().expect(403);
      for (const spy of calls) expect(spy).not.toHaveBeenCalled();
    } finally {
      for (const spy of calls) spy.mockRestore();
    }
  });

  it('T-API-107/108/273/279 expired authenticated session receives 401', async () => {
    harness.identity.role = 'learner';
    harness.db.sessions.findUnique.mockResolvedValue({ user_id: OTHER_ID, not_after: new Date('2020-01-01T00:00:00Z') });
    try {
      for (const call of requests(harness)) await call().expect(401);
    } finally {
      harness.db.sessions.findUnique.mockResolvedValue({ user_id: OTHER_ID, not_after: null });
    }
  });
});
