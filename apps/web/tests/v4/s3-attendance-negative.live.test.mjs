import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createRequire } from 'node:module';
const sharp = createRequire(new URL('../../../api/package.json', import.meta.url))('sharp');
import { expect } from '@playwright/test';
process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE = '1';
const direct = await import('./s2-learner-direct-fixture.mjs');
delete process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE;

test('TE-E05-02 native timeout, unavailable, nonce and capture expiry', { timeout: 120_000 }, async () => {
  const { approve, booking, db, deposit, expectBound, hold, launchedOfferings, learner, pathFor, post, total, tutor } = direct;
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
    const signPrefix = '/storage/v1/object/sign/lesson-evidence-private/';
    if (url.pathname.startsWith(signPrefix)) return Promise.resolve(Response.json({signedURL:'/object/sign/lesson-evidence-private/'+url.pathname.slice(signPrefix.length)+'?token=local'}));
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
    const expiring=await post(tutor,`${path}/evidence/upload-intent`,{operationId:randomUUID(),eventType:'check_in'},201);
    const wrong=await tutor.page.request.get(`${path}/captures/${expiring.captureId}`,{headers:{...tutor.headers,'X-Capture-Nonce':randomUUID()}});
    expect(wrong.status()).toBe(403); expect((await wrong.json()).code).toBe('ATTENDANCE_ACCESS_DENIED');
    const { rows: [capture] } = await db.query(`SELECT date_trunc('milliseconds',expires_at) AS expiry,
      extract(epoch FROM expires_at-created_at)::float8 AS ttl FROM tnm_private.lesson_attendance_captures WHERE id=$1`, [expiring.captureId]);
    expect(capture.ttl).toBeCloseTo(300, 1);
    const { rows: [{ sql }] } = await db.query(`SELECT pg_get_functiondef(
      'tnm_private.attendance_capture_command(uuid,uuid,text,uuid,uuid,uuid,jsonb)'::regprocedure) AS sql`);
    const comparison = 'c.expires_at<=clock_timestamp()';
    expect(sql.split(comparison)).toHaveLength(2);
    await db.query('UPDATE tnm_private.lesson_attendance_captures SET expires_at=$2 WHERE id=$1', [expiring.captureId, capture.expiry]);
    const testGps = offset => db.query(sql.replace(comparison, `c.expires_at<=TIMESTAMPTZ '${new Date(capture.expiry.getTime() + offset).toISOString()}'`));
    const gps = { captureId: expiring.captureId, captureNonce: expiring.captureNonce, outcome: 'unavailable' };
    try {
      await testGps(-1);
      expect(await post(tutor, path + '/gps-attempts', { ...gps, operationId: randomUUID() }, 200)).toMatchObject({ attemptCount: 1 });
      for (const offset of [0, 1]) {
        await testGps(offset);
        expect(await post(tutor, path + '/gps-attempts', { ...gps, operationId: randomUUID() }, 409)).toMatchObject({ code: 'ATTENDANCE_CAPTURE_EXPIRED' });
      }
    } finally { await db.query(sql); }
    await db.query("UPDATE tnm_private.lesson_attendance_captures SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",[expiring.captureId]);
    const expired=await tutor.page.request.get(`${path}/captures/${expiring.captureId}`,{headers:{...tutor.headers,'X-Capture-Nonce':expiring.captureNonce}});
    expect(expired.status()).toBe(200); expect((await expired.json()).state).toBe('expired');
    const expiredGps=await post(tutor,path + '/gps-attempts',{operationId:randomUUID(),captureId:expiring.captureId,captureNonce:expiring.captureNonce,outcome:'unavailable'},409);
    expect(expiredGps.code).toBe('ATTENDANCE_CAPTURE_EXPIRED');
    const intent=await post(tutor,`${path}/evidence/upload-intent`,{operationId:randomUUID(),eventType:'check_in'},201);
    expect(intent.captureId).not.toBe(expiring.captureId);
    const args={captureId:intent.captureId,captureNonce:intent.captureNonce,operationId:randomUUID()};
    const denied=await post(tutor,`${path}/gps-attempts`,{...args,outcome:'permission_denied'},403);
    expect(denied.code).toBe('LOCATION_PERMISSION_REQUIRED');
    for(const [index,outcome] of ['timeout','unavailable','unavailable'].entries()) {
      const result=await post(tutor,`${path}/gps-attempts`,{...args,operationId:randomUUID(),outcome},200);
      expect(result.attemptCount).toBe(index+1);
    }
    const fourth=await post(tutor,`${path}/gps-attempts`,{...args,operationId:randomUUID(),outcome:'timeout'},409);
    expect(fourth.code).toBe('ATTENDANCE_STATE_CONFLICT');
    const attempts=await db.query('SELECT outcome,passed FROM tnm_private.lesson_attendance_gps_attempts WHERE capture_id=$1 ORDER BY attempt_number',[intent.captureId]);
    expect(attempts.rows).toEqual([{outcome:'timeout',passed:false},{outcome:'unavailable',passed:false},{outcome:'unavailable',passed:false}]);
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
    expect(committed.verificationResult).toBe('review_required');
    expect(await post(tutor, path, submission, 200)).toEqual(committed);
    const { rows: events } = await db.query('SELECT id,evidence_id,verification_result FROM tnm_private.lesson_attendance_events WHERE lesson_id=$1', [lessons[0].id]);
    expect(events).toHaveLength(1); expect(events[0]).toMatchObject({ evidence_id: intent.evidenceId, verification_result: 'review_required' });
    expect(committed.anomalyFlags).toEqual(expect.arrayContaining(['gps_unavailable','geofence_review_required']));
    expect((await booking(request)).ledger).toEqual([hold]);
  } finally { globalThis.fetch = originalFetch; }
});
