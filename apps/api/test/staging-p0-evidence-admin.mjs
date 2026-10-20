import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import { createStagingRuntime } from './staging-wallet-runtime.mjs';
const parent = 'p0-closeout-20261019T052200', tail = process.argv.includes('--admin-routes-tail');
const routes = process.argv.includes('--admin-routes') || tail;
assert.ok(routes || process.argv.includes('--evidence'));
const r = await createStagingRuntime({ testRun: `${parent}-${routes ? 'admin-routes' : 'evidence'}` });
const fixtures = JSON.parse(fs.readFileSync(new URL(`../../../artifacts/staging-test/${parent}/objects.json`, import.meta.url)));
try {
  if (routes) {
    const admins = dotenv.parse(fs.readFileSync(new URL('../.env.staging.admin-tests.local', import.meta.url)));
    const owner = dotenv.parse(fs.readFileSync(new URL('../.env.staging.super-admin.local', import.meta.url)));
    r.clients.admin = { role: 'admin', account: { email: admins.AUTH_STAGING_ADMIN02_EMAIL, password: admins.AUTH_STAGING_ADMIN02_PASSWORD }, jar: new Map(), csrf: null };
    r.clients.superAdmin = { role: 'super_admin', account: { email: '24520779@gm.uit.edu.vn', password: owner.AUTH_STAGING_SUPER_ADMIN_PASSWORD }, jar: new Map(), csrf: null };
    const actors = [r.learner, r.tutor, r.clients.admin, r.clients.superAdmin];
    for (const actor of actors) await r.login(actor);
    const before = await r.securitySnapshot();
    const covered = new Set(['admin/dashboard', 'admin/users', 'admin/tutors', 'admin/identity', 'admin/reports', 'admin/classes', 'admin/reviews',
      'admin/appeals', 'admin/audit', 'admin/finance', 'admin/finance/transactions', 'admin/finance/escrows', 'admin/finance/payouts', 'admin/finance/disputes']);
    const doc = JSON.parse(fs.readFileSync(new URL('../../../docs/api/openapi.json', import.meta.url)));
    const cases = [];
    for (const [template, item] of Object.entries(doc.paths)) {
      if (!/^\/api\/(?:admin|super-admin)(?:\/|$)/.test(template)) continue;
      for (const method of Object.keys(item).filter(x => ['get', 'post', 'patch', 'put', 'delete'].includes(x))) {
        if (tail && !(template.startsWith('/api/super-admin/') && method !== 'get')) continue;
        const path = template.replace(/^\/api\//, '').replace(/\{[^}]+\}/g, 'invalid-closeout-id');
        if (method === 'get' && covered.has(path)) continue;
        const allowedRole = path.startsWith('super-admin/') ? 'super_admin' : 'admin';
        const body = method === 'get' ? undefined : {};
        for (const [index, actor] of actors.entries()) {
          // The create limit also counts denied role probes on this IP.
          if (template === '/api/super-admin/admins' && method === 'post' && index === 3) await r.wait(61000);
          const expected = actor.role !== allowedRole ? 403 : method !== 'get' ? 400 : path === 'super-admin/admins' ? 200 : 400;
          const result = await r.call(actor, path, expected, body, { method: method.toUpperCase() });
          cases.push({ method: method.toUpperCase(), template, actorRole: actor.role, status: result.status, code: result.data?.code, requestId: result.requestId });
        }
        const anon = await r.call(null, path, 401, body, { method: method.toUpperCase() });
        cases.push({ method: method.toUpperCase(), template, actorRole: 'anonymous', status: anon.status, code: anon.data?.code, requestId: anon.requestId });
      }
    }
    assert.equal(cases.length, (tail ? 3 : 22) * 5);
    assert.deepEqual(await r.securitySnapshot(), before);
    r.save(tail ? 'admin-route-tail-matrix.json' : 'admin-route-matrix.json', { additionalOperations: tail ? 3 : 22, positiveListOperationsAlreadyCovered: 14, cases,
      limitation: 'Authorized mutations deliberately use invalid DTOs/UUIDs; this proves role guards and validation, not positive business mutation completion.' });
    r.record('Remaining 22 Admin/Super Admin operations: complete role-boundary matrix, no real records changed');
  } else {
    for (const actor of [r.learner, r.tutor, r.clients.outsiderLearner, r.clients.outsiderTutor]) await r.login(actor);
    const before = await r.securitySnapshot(), lessonId = fixtures.completionLessons.find(x => x.label === 'ui-approve').id;
    const completion = (await r.call(r.learner, `lessons/${lessonId}/completion`, 200)).data;
    assert.equal(completion.status, 'completion_confirmed');
    const evidence = completion.evidence.find(x => x.status === 'ready'); assert.ok(evidence);
    const ownerRows = await r.asActor(r.tutor, tx => tx.query('SELECT object_path,sha256,size_bytes,mime_type FROM tnm_private.lesson_evidence WHERE id=$1 AND lesson_id=$2', [evidence.id, lessonId]));
    assert.equal(ownerRows.rows.length, 1, 'The cross-account test must target an actual ready object');
    for (const actor of [r.clients.outsiderLearner, r.clients.outsiderTutor]) {
      await r.call(actor, `lessons/${lessonId}/evidence/${evidence.id}`, 404);
      const hidden = await r.asActor(actor, tx => tx.query('SELECT id FROM tnm_private.lesson_evidence WHERE id=$1', [evidence.id]));
      assert.equal(hidden.rows.length, 0);
    }
    const signed = (await r.call(r.learner, `lessons/${lessonId}/evidence/${evidence.id}`, 200)).data;
    assert.equal(signed.expiresIn, 60); assert.equal(new URL(signed.url).hostname, `${r.project}.supabase.co`);
    const image = await fetch(signed.url); assert.equal(image.status, 200); const bytes = Buffer.from(await image.arrayBuffer());
    assert.equal(createHash('sha256').update(bytes).digest('hex'), ownerRows.rows[0].sha256);
    assert.equal(bytes.length, ownerRows.rows[0].size_bytes);
    const publicImage = await fetch(`https://${r.project}.supabase.co/storage/v1/object/public/lesson-evidence-private/${ownerRows.rows[0].object_path}`);
    assert.ok([400, 401, 403, 404].includes(publicImage.status));
    await r.call(r.tutor, `lessons/${lessonId}/complete`, 400, { operationId: randomUUID(), completed: true, status: 'settled', amountMinor: '1', ownerId: r.learner.account.appUserId });
    await r.wait(65000);
    const expired = await fetch(signed.url, { headers: { 'Cache-Control': 'no-cache' } }); assert.ok([400, 401, 403].includes(expired.status));
    assert.deepEqual(await r.securitySnapshot(), before);
    r.save('evidence-access.json', { lessonId, evidenceId: evidence.id, sha256: ownerRows.rows[0].sha256,
      ownerRows: 1, foreignRows: 0, signedExpiresIn: signed.expiresIn, signedStatus: image.status, expiredStatus: expired.status, publicStatus: publicImage.status });
    r.record('Existing private evidence: participant bytes/hash match; foreign HTTP/RLS denied; unsigned access denied; signed URL expired');
  }
  await r.integrity('Targeted evidence/Admin guard coverage');
} catch (error) {
  r.record('Evidence/Admin boundary closeout failed', 'FAIL', { reason: error.code ?? error.name,
    assertion: error instanceof assert.AssertionError ? error.message.slice(0, 230) : undefined }); process.exitCode = 1;
} finally { await r.close(); }
