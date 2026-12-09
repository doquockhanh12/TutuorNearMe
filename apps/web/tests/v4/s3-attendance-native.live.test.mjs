import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createRequire } from 'node:module';
const sharp = createRequire(new URL('../../../api/package.json', import.meta.url))('sharp');
import { expect } from '@playwright/test';
process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE = '1';
const direct = await import('./s2-learner-direct-fixture.mjs');
delete process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE;

test('TE-E05-02 online check-in rejects GPS, early checkout, and incomplete capture', { timeout: 120_000 }, async () => {
  const { approve, booking, create, db, deposit, expectBound, hold, launchedOfferings, learner, pathFor, post, total, tutor } = direct;
  const request = await create(launchedOfferings[0], 'Kiểm tra điểm danh trực tuyến và học phí đang giữ.');
  await approve(request);
  await deposit(total);
  await post(learner, pathFor(request, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(request);
  const path = `/api/lessons/${lessons[0].id}/attendance`;
  const objects = new Map();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== '127.0.0.1') throw new Error('Blocked outbound request');
    if (url.pathname === '/storage/v1/bucket/lesson-evidence-private') return Promise.resolve(Response.json({ id: 'lesson-evidence-private', public: false }));
    const prefix = '/storage/v1/object/lesson-evidence-private/';
    if (url.pathname.startsWith(prefix)) {
      const key = url.pathname.slice(prefix.length);
      const method = options?.method || 'GET';
      if (method === 'POST') {
        if (objects.has(key)) return Promise.resolve(new Response(null, { status: 409 }));
        objects.set(key, Buffer.from(options.body));
        return Promise.resolve(new Response(null, { status: 200 }));
      }
      const bytes = objects.get(key);
      if (!bytes) return Promise.resolve(new Response(null, { status: 404 }));
      const headers = { etag: '"fixture-v1"', 'content-length': String(bytes.length) };
      return Promise.resolve(new Response(method === 'HEAD' ? null : bytes, { status: 200, headers }));
    }
    return originalFetch(input, options);
  };
  try {
    const intent = await post(tutor, `${path}/evidence/upload-intent`, { operationId: randomUUID(), eventType: 'check_in' }, 201);
    expect(intent.gpsRequired).toBe(false);
    const args = { captureId: intent.captureId, captureNonce: intent.captureNonce, operationId: randomUUID() };
    const gps = await post(tutor, `${path}/gps-attempts`, { ...args, outcome: 'measured', latitude: 0, longitude: 0, accuracyM: 5 }, 409);
    expect(gps.code).toBe('ATTENDANCE_GPS_NOT_REQUIRED');
    const early = await post(tutor, `${path}/evidence/upload-intent`, { operationId: randomUUID(), eventType: 'check_out' }, 409);
    expect(early.code).toBe('ATTENDANCE_CHECKOUT_TOO_EARLY');
    const missing = await post(tutor, path, args, 409);
    expect(missing.code).toBe('ATTENDANCE_EVIDENCE_INCOMPLETE');
    const png = await sharp({ create: { width: 128, height: 64, channels: 3, background: '#718c68' } }).png().toBuffer();
    const csrf = await tutor.page.request.get('/api/auth/csrf/session', { headers: tutor.headers });
    const { csrfToken } = await csrf.json();
    const uploaded = await tutor.page.request.post(`/api/lessons/${lessons[0].id}/evidence/${intent.evidenceId}/content`, {
    headers: { ...tutor.headers, Origin: direct.live.origin, 'X-CSRF-Token': csrfToken, 'X-Capture-Nonce': intent.captureNonce },
    multipart: { file: { name: 'capture.png', mimeType: 'image/png', buffer: png } },
    });
    expect(uploaded.status(), JSON.stringify(await uploaded.json())).toBe(201);
    const submission = { ...args, operationId: randomUUID() };
    const committed = await post(tutor, path, submission, 200);
    expect(committed.verificationResult).toBe('verified');
    expect(await post(tutor, path, submission, 200)).toEqual(committed);
    const { rows } = await db.query('SELECT count(*)::int AS n FROM tnm_private.lesson_attendance_events WHERE lesson_id=$1', [lessons[0].id]);
    expect(rows[0].n).toBe(1);
    expect((await booking(request)).ledger).toEqual([hold]);
  } finally { globalThis.fetch = originalFetch; }
});
