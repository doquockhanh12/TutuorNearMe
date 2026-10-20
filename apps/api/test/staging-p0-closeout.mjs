import fs from 'node:fs';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';
import { randomUUID } from 'node:crypto';
import { createStagingRuntime } from './staging-wallet-runtime.mjs';
import { createPreMatchFixtures, preparePreMatchCompletion } from './pre-match-staging.mjs';
import { stagingEvidencePng } from './staging-completion-e2e.mjs';

const r = await createStagingRuntime({ testRun: process.env.TNM_E2E_RUN ?? 'p0-closeout-20261019T052200' });
assert.match(r.testRun, /^p0-closeout-[A-Za-z0-9_-]{6,80}$/);
const saved = dotenv.parse(fs.readFileSync(new URL('../.env.staging.admin-tests.local', import.meta.url)));
for (let n = 2; n <= 6; n++) {
  const number = String(n).padStart(2, '0');
  const email = saved[`AUTH_STAGING_ADMIN${number}_EMAIL`], password = saved[`AUTH_STAGING_ADMIN${number}_PASSWORD`];
  assert.equal(email, `dquockhanh2005+tnm-admin${number}@gmail.com`); assert.ok(password);
  r.clients[`admin${number}`] = { role: 'admin', account: { email, password }, jar: new Map(), csrf: null };
}
try {
  for (const client of [r.learner, r.tutor]) await r.login(client);
  await r.integrity('Closeout financial baseline');
  if (process.argv.includes('--prepare')) {
    assert.ok(!r.objects.completionLessons?.length, 'Do not overwrite existing preparation');
    const fixtures = await createPreMatchFixtures(r, { testRun: r.testRun, futureBase: '2037-01-01T00:00:00.000Z' });
    r.objects.completionLessons = await preparePreMatchCompletion(r, fixtures,
      { labels: ['ui-approve', 'admin-refund', 'admin-release'], leadSeconds: 120 });
    r.save('objects.json', r.objects);
    r.record('Three naturally ending funded lessons prepared', 'PASS', { lessons: r.objects.completionLessons });
  } else if (process.argv.includes('--admin-races')) {
    const admins = [2, 3, 4, 5, 6].map(n => r.clients[`admin0${n}`]);
    for (const actor of admins) await r.login(actor);
    for (const [index, label] of ['admin-refund', 'admin-release'].entries()) {
      const lesson = r.objects.completionLessons.find(x => x.label === label); assert.ok(lesson);
      const state = () => r.call(r.learner, `lessons/${lesson.id}/completion`, 200).then(x => x.data);
      let current = await state();
      for (;;) {
        const [{ now, ends_at }] = (await r.db.query('SELECT clock_timestamp() AS now,ends_at FROM public.lessons WHERE id=$1', [lesson.id])).rows;
        const remaining = new Date(ends_at).getTime() - new Date(now).getTime();
        assert.ok(remaining < 3700000, 'Fixture must end naturally within this run');
        if (remaining < 0) break;
        console.log(`WAIT ${Math.ceil(remaining / 1000)}s until ${label} ends by DB time`);
        await r.wait(Math.min(remaining + 100, 30000));
      }
      if (current.status === 'scheduled') {
        const intent = (await r.call(r.tutor, `lessons/${lesson.id}/evidence/upload-intent`, 201, { operationId: randomUUID() })).data;
        const form = new FormData(); form.append('file', new Blob([stagingEvidencePng()], { type: 'image/png' }), 'synthetic-closeout.png');
        await r.call(r.tutor, `lessons/${lesson.id}/evidence/${intent.evidenceId}/content`, 201, form);
        await r.call(r.tutor, `lessons/${lesson.id}/completion-submit`, 200,
          { operationId: randomUUID(), report: `${r.testRun}: synthetic completed exercises and learning outcomes reviewed.`, evidenceIds: [intent.evidenceId] });
        current = await state();
      }
      if (current.status === 'awaiting_learner_confirmation') {
        await r.call(r.learner, `lessons/${lesson.id}/completion-review`, 200,
          { operationId: randomUUID(), decision: 'dispute', assessment: `${r.testRun}: synthetic disagreement requires independent authorized Admin review.` });
        current = await state();
      }
      assert.equal(current.status, 'disputed'); assert.equal(current.dispute.status, 'open');
      const expected = index === 0 ? 'refund' : 'release';
      const workers = index === 0 ? 5 : 10;
      const bodies = Array.from({ length: workers }, (_, i) => ({ operationId: randomUUID(), outcome: index === 0 ? 'refund' : i % 2 ? 'release' : 'refund',
        reason: `${r.testRun}: independent Admin ${i % admins.length + 2} reviewed all evidence; full authorized decision.` }));
      // Start the desired winner first, while all HTTP calls overlap in the same turn.
      bodies[0].outcome = expected;
      const started = Date.now();
      const results = await Promise.all(bodies.map((body, i) => r.request(admins[i % admins.length], 'POST',
        `admin/finance/disputes/${current.dispute.id}/resolve`, { body })));
      const winners = results.filter(x => x.status === 201);
      assert.equal(winners.length, 1); assert.ok(results.filter(x => x.status !== 201).every(x => x.status === 409));
      current = await state();
      assert.ok(['refunded', 'settled'].includes(current.escrow.status));
      const outcome = current.dispute.decision.outcome;
      assert.equal(current.escrow.status, outcome === 'refund' ? 'refunded' : 'settled');
      const after = await r.securitySnapshot();
      const replay = await Promise.all(admins.slice(0, 2).map(actor => r.request(actor, 'POST',
        `admin/finance/disputes/${current.dispute.id}/resolve`, { body: { operationId: randomUUID(), outcome: outcome === 'refund' ? 'release' : 'refund', reason: `${r.testRun}: conflicting repeated terminal resolution must not post again.` } })));
      assert.ok(replay.every(x => x.status === 409)); assert.deepEqual(await r.securitySnapshot(), after);
      r.record(`${workers} real concurrent resolutions across five Admin principals: one terminal result`, 'PASS',
        { lessonId: lesson.id, disputeId: current.dispute.id, escrowId: current.escrow.id, outcome, workers, durationMs: Date.now() - started,
          responses: results.map((x, i) => ({ actor: admins[i % admins.length].account.email, status: x.status, code: x.data?.code, requestId: x.requestId })),
          terminalTwoAdminReplay: replay.map(x => ({ status: x.status, code: x.data?.code, requestId: x.requestId })) });
      r.save(`${label}-race.json`, { lesson, current, responses: results.map((x, i) => ({ actor: admins[i % admins.length].account.email, status: x.status, code: x.data?.code, requestId: x.requestId })) });
      await r.integrity(`After ${workers}-worker Admin dispute race`);
    }
  } else throw new Error('Choose one explicit closeout phase');
} catch (error) {
  r.record('P0 closeout stopped at an explicit assertion', 'FAIL', { reason: error.code ?? error.name,
    assertion: error instanceof assert.AssertionError ? error.message.slice(0, 240) : undefined }); process.exitCode = 1;
} finally { await r.close(); }
