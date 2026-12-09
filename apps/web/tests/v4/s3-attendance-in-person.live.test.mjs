import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createRequire } from 'node:module';
const sharp = createRequire(new URL('../../../api/package.json', import.meta.url))('sharp');
import { expect } from '@playwright/test';
process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE = '1';
const direct = await import('./s2-learner-direct-fixture.mjs');
delete process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE;

test('TE-E05-02 in-person check-in GPS attempts and held tuition', { timeout: 120_000 }, async () => {
  const { approve, booking, create, db, deposit, expectBound, hold, launchedOfferings, learner, pathFor, post, total, tutor } = direct;
  const offering = launchedOfferings[0];
  await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES($1,'in_person')", [offering.id]);
  const { rows: [address] } = await db.query("INSERT INTO public.user_addresses(user_id,address_line,latitude,longitude) VALUES($1,'Địa chỉ thử tổng hợp',0,0) RETURNING id", [learner.id]);
  const created = await post(learner, '/api/requests', { operationId: randomUUID(), offeringId: offering.id, scheduleSlotIds: [offering.slot], format: 'in_person', addressId: address.id, goal: 'Điểm danh tại nhà thử nghiệm.' }, 201);
  const request = created.id;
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
    expect(intent.gpsRequired).toBe(true);
    const args = { captureId: intent.captureId, captureNonce: intent.captureNonce, operationId: randomUUID() };
    const denied = await post(tutor, `${path}/gps-attempts`, { ...args, outcome: 'permission_denied' }, 403);
    expect(denied.code).toBe('LOCATION_PERMISSION_REQUIRED');
    const outside = await post(tutor, `${path}/gps-attempts`, { ...args, operationId: randomUUID(), outcome: 'measured', latitude: 0.001, longitude: 0, accuracyM: 5 }, 200);
    expect(outside.attemptCount).toBe(1);
    const inaccurate = await post(tutor, `${path}/gps-attempts`, { ...args, operationId: randomUUID(), outcome: 'measured', latitude: 0, longitude: 0, accuracyM: 20.01 }, 200);
    expect(inaccurate.attemptCount).toBe(2);
    const inside = await post(tutor, `${path}/gps-attempts`, { ...args, operationId: randomUUID(), outcome: 'measured', latitude: 0, longitude: 0, accuracyM: 20 }, 200);
    expect(inside.attemptCount).toBe(3);
    const attempts = await db.query('SELECT attempt_number, passed FROM tnm_private.lesson_attendance_gps_attempts WHERE capture_id=$1 ORDER BY attempt_number', [intent.captureId]);
    expect(attempts.rows).toEqual([{ attempt_number: 1, passed: false }, { attempt_number: 2, passed: false }, { attempt_number: 3, passed: true }]);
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
    const { rows: [{ sql }] } = await db.query("SELECT pg_get_functiondef('tnm_private.attendance_capture_command(uuid,uuid,text,uuid,uuid,uuid,jsonb)'::regprocedure) AS sql");
    const boundary = 'clock_timestamp()<l.ends_at';
    const recorded = 'recorded_at=coalesce(recorded_at,clock_timestamp())';
    const duration = 'coalesce(c.recorded_at,clock_timestamp())-checkin.recorded_at';
    expect(sql.split(boundary)).toHaveLength(3);
    expect(sql.split(recorded)).toHaveLength(2);
    expect(sql.split(duration)).toHaveLength(2);
    const end = new Date(lessons[0].ends_at.getTime() + 1000).toISOString();
    const patched = sql.replaceAll(boundary, `TIMESTAMPTZ '${end}'<l.ends_at`)
      .replace(recorded, `recorded_at=coalesce(recorded_at,CASE WHEN c.event_type='check_out' THEN TIMESTAMPTZ '${end}' ELSE clock_timestamp() END)`)
      .replace(duration, `coalesce(c.recorded_at,TIMESTAMPTZ '${end}')-checkin.recorded_at`);
    await db.query(patched);
    try {
      const out = await post(tutor, `${path}/evidence/upload-intent`, { operationId: randomUUID(), eventType: 'check_out' }, 201);
      await post(tutor, `${path}/gps-attempts`, { operationId: randomUUID(), captureId: out.captureId, captureNonce: out.captureNonce, outcome: 'measured', latitude: 0, longitude: 0, accuracyM: 20 }, 200);
      const outPng = await sharp({ create: { width: 128, height: 64, channels: 3, background: '#aabbaa' } }).png().toBuffer();
      const uploadedOut = await tutor.page.request.post(`/api/lessons/${lessons[0].id}/evidence/${out.evidenceId}/content`, {
        headers: { ...tutor.headers, Origin: direct.live.origin, 'X-CSRF-Token': csrfToken, 'X-Capture-Nonce': out.captureNonce },
        multipart: { file: { name: 'checkout.png', mimeType: 'image/png', buffer: outPng } },
      });
      expect(uploadedOut.status(), JSON.stringify(await uploadedOut.json())).toBe(201);
      const result = await post(tutor, path, { captureId: out.captureId, captureNonce: out.captureNonce, operationId: randomUUID() }, 200);
      expect(result.verificationResult).toBe('verified');
    } finally { await db.query(sql); }
    const { rows } = await db.query('SELECT count(*)::int AS n FROM tnm_private.lesson_attendance_events WHERE lesson_id=$1', [lessons[0].id]);
    expect(rows[0].n).toBe(2);
    expect((await booking(request)).ledger).toEqual([hold]);
  } finally { globalThis.fetch = originalFetch; }
});
