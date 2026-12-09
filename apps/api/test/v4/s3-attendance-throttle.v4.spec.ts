import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { getStorageToken, ThrottlerStorageService } from '@nestjs/throttler';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createReadTestApp, OTHER_ID, READ_CONTEXT_HEADERS } from '../read-test-app.js';
import { CompletionService } from '../../src/lessons/completion.service.js';
import { AttendanceCaptureService } from '../../src/lessons/attendance-capture.service.js';

// The HTTP controller and throttler are real; capture persistence is an in-memory replay fixture.
describe('CC-429-04 attendance endpoint limits', () => {
  let h: Awaited<ReturnType<typeof createReadTestApp>>;
  const captureId = randomUUID(), evidenceId = randomUUID(), nonce = randomUUID();
  let capture = { captureId, evidenceId, captureNonce: nonce, state: 'open', attemptCount: 0, photoUploaded: false };
  let effects = 0;
  const operations = new Set<string>();
  const intent = { operationId: randomUUID(), eventType: 'check_in' };
  const gps = { operationId: randomUUID(), captureId, captureNonce: nonce, outcome: 'timeout' };
  const finish = { operationId: randomUUID(), captureId, captureNonce: nonce };
  const command = vi.fn(), upload = vi.fn(), gpsService = vi.fn(), status = vi.fn();
  const post = (path: string) => request(h.app.getHttpServer()).post(`/api/lessons/${OTHER_ID}/${path}`)
    .set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS);

  beforeAll(async () => {
    h = await createReadTestApp();
    vi.spyOn(h.app.get(CompletionService), 'command').mockImplementation(command);
    vi.spyOn(h.app.get(CompletionService), 'upload').mockImplementation(upload);
    vi.spyOn(h.app.get(AttendanceCaptureService), 'gps').mockImplementation(gpsService);
    vi.spyOn(h.app.get(AttendanceCaptureService), 'status').mockImplementation(status);
  });
  beforeEach(() => {
    h.identity.role = 'tutor'; h.identity.status = 'active'; h.identity.identity_verification_status = 'verified';
    h.app.get<ThrottlerStorageService>(getStorageToken()).onApplicationShutdown();
    vi.clearAllMocks();
    capture = { captureId, evidenceId, captureNonce: nonce, state: 'open', attemptCount: 0, photoUploaded: false };
    effects = 0; operations.clear();
    command.mockImplementation(async (_actor, _lesson, kind, body) => {
      if (!operations.has(body.operationId)) {
        operations.add(body.operationId); effects++;
        if (kind === 'attendance') capture.state = 'completed';
      }
      return { ...capture };
    });
    upload.mockImplementation(async () => { if (!capture.photoUploaded) { capture.photoUploaded = true; effects++; } return { ...capture }; });
    gpsService.mockImplementation(async (_actor, _lesson, body) => {
      if (!operations.has(body.operationId)) { operations.add(body.operationId); capture.attemptCount++; effects++; }
      return { ...capture };
    });
    status.mockImplementation(async () => ({ ...capture }));
  });
  afterAll(async () => { vi.restoreAllMocks(); await h?.app.close(); });

  it.each([
    { name: 'upload intent', path: 'attendance/evidence/upload-intent', limit: 10, body: intent, expected: 201, service: command },
    { name: 'GPS', path: 'attendance/gps-attempts', limit: 20, body: gps, expected: 200, service: gpsService },
    { name: 'attendance submit', path: 'attendance', limit: 20, body: finish, expected: 200, service: command },
  ])('$name allows $limit requests per minute, then returns 429 before the service', async ({ path, limit, body, expected, service }) => {
    for (let index = 0; index < limit; index++) await post(path).send(body).expect(expected);
    const beforeLimit = { ...capture };
    await post(path).send(body).expect(429);
    expect(service).toHaveBeenCalledTimes(limit);
    expect(effects).toBe(1);
    const current = await request(h.app.getHttpServer()).get(`/api/lessons/${OTHER_ID}/attendance/captures/${captureId}`)
      .set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS).set('X-Capture-Nonce', nonce).expect(200);
    expect(current.body).toEqual(beforeLimit);
  });

  it('evidence content allows 10 uploads per minute, then returns 429 before the service', async () => {
    const send = () => post(`evidence/${evidenceId}/content`).set('X-Capture-Nonce', nonce)
      .attach('file', Buffer.from('local-fixture'), { filename: 'fixture.png', contentType: 'image/png' });
    for (let index = 0; index < 10; index++) await send().expect(201);
    const beforeLimit = { ...capture };
    await send().expect(429);
    expect(upload).toHaveBeenCalledTimes(10);
    expect(effects).toBe(1);
    const current = await request(h.app.getHttpServer()).get(`/api/lessons/${OTHER_ID}/attendance/captures/${captureId}`)
      .set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS).set('X-Capture-Nonce', nonce).expect(200);
    expect(current.body).toEqual(beforeLimit);
  });
});
