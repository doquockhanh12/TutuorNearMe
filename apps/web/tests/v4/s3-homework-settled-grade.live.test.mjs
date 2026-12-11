import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';

process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE = '1';
const direct = await import('./s2-learner-direct-fixture.mjs');
delete process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE;

test('TF-HOME-02 tutor amends the exact grade after posted class settlement', { timeout: 150000 }, async () => {
  const { approve, booking, create, db, deposit, expectBound, launchedOfferings, learner, live, pathFor, post, total, tutor } = direct;
  const request = await create(launchedOfferings[0], 'Kiểm tra sửa điểm sau khi đối soát.');
  await approve(request); await deposit(total); await post(learner, pathFor(request, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(request);
  const base = `/api/lessons/${lessons[0].id}/materials`, bucket = 'lesson-materials-private', objects = new Map(), originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== '127.0.0.1') throw new Error('Blocked outbound storage request');
    if (url.pathname === `/storage/v1/bucket/${bucket}`) return Response.json({ id: bucket, public: false });
    const prefix = `/storage/v1/object/${bucket}/`;
    if (!url.pathname.startsWith(prefix)) return originalFetch(input, options);
    const key = decodeURIComponent(url.pathname.slice(prefix.length));
    if (options.method === 'POST') {
      const bytes = Buffer.from(options.body);
      await db.query('INSERT INTO storage.objects(bucket_id,name,metadata,version) VALUES($1,$2,$3,$4)', [bucket, key, JSON.stringify({ size: bytes.length }), randomUUID()]);
      objects.set(key, bytes); return new Response(null, { status: 200 });
    }
    if (!options.method || options.method === 'GET') return objects.has(key) ? new Response(objects.get(key)) : new Response(null, { status: 404 });
    throw new Error('Unexpected local storage operation');
  };
  const file = text => ({ name: 'work.txt', mimeType: 'text/plain', buffer: Buffer.from(text) });
  async function upload(actor, path, fields) {
    const csrf = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
    const response = await actor.page.request.post(path, { headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken }, multipart: fields });
    expect(response.status()).toBe(201); return response.json();
  }
  const definitions = new Map();
  async function freeze(signature, instant) {
    if (!definitions.has(signature)) {
      const source = (await db.query('SELECT pg_get_functiondef($1::regprocedure) AS source', [signature])).rows[0].source;
      expect(source).toContain('clock_timestamp()'); definitions.set(signature, source);
    }
    await db.query(definitions.get(signature).replaceAll('clock_timestamp()', `TIMESTAMPTZ '${instant.toISOString()}'`));
  }
  try {
    const assignment = await upload(tutor, base, { operationId: randomUUID(), kind: 'homework', originalName: 'exercise.txt', submissionDeadlineAt: new Date(Date.now() + 86400000).toISOString(), file: file('Đề bài') });
    const subs = `${base}/${assignment.id}/submissions`;
    const submission = await upload(learner, subs, { operationId: randomUUID(), originalName: 'work.txt', file: file('Bài làm') });
    const work = `${subs}/${submission.id}`, gradePath = `${work}/grade`;
    const download = await tutor.page.request.get(`${work}/download`, { headers: tutor.headers });
    expect(download.status()).toBe(200); expect(await download.body()).toEqual(file('Bài làm').buffer);
    expect((await db.query('SELECT content_revision,tutor_download_revision FROM public.homework_submissions WHERE id=$1', [submission.id])).rows).toEqual([{ content_revision: 1, tutor_download_revision: 1 }]);
    expect(await post(tutor, gradePath, { operationId: randomUUID(), expectedRevision: 0, score: 0, feedback: 'Nhận xét ban đầu.' }, 200)).toMatchObject({ score: 0, revision: 1 });
    const windows = (await db.query('SELECT lesson_id,opens_at,deadline_at,revision FROM tnm_private.lesson_completion_windows WHERE request_id=$1 ORDER BY original_ordinal', [request])).rows;
    for (const window of windows) {
      await freeze('tnm_private.confirm_lesson_teaching(uuid,uuid,uuid,jsonb)', new Date(window.opens_at.getTime() + 1));
      expect(await post(learner, `/api/lessons/${window.lesson_id}/completion-review`, { operationId: randomUUID(), expectedRevision: window.revision, decision: 'approve', assessment: 'Buổi học đã hoàn thành đầy đủ nội dung.', tutorOnTime: true, tutorTaughtFullDuration: true }, 200)).toMatchObject({ status: 'completed' });
    }
    const closeout = new Date(windows.at(-1).deadline_at.getTime() + 48 * 3600000);
    await freeze('tnm_private.class_financial_closeout_try(uuid)', closeout);
    expect((await db.query('SELECT tnm_private.class_material_obligations_ready($1,$2) AS ready', [request, closeout])).rows).toEqual([{ ready: true }]);
    expect((await db.query('SELECT tnm_private.class_financial_closeout_try($1) AS marked', [request])).rows).toEqual([{ marked: true }]);
    await db.query("INSERT INTO public.financial_accounts(owner_user_id,account_type,currency) VALUES($1,'user_available','VND') ON CONFLICT DO NOTHING", [tutor.id]);
    await db.query("INSERT INTO public.financial_accounts(owner_user_id,account_type,currency) VALUES(NULL,'platform_revenue','VND') ON CONFLICT DO NOTHING");
    const settledAt = new Date(closeout.getTime() + 24 * 3600000 + 1);
    await freeze('tnm_private.class_settlement_post_clean(uuid)', settledAt);
    await db.query(`ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT TIMESTAMPTZ '${settledAt.toISOString()}'`);
    let settlement;
    try { settlement = (await db.query('SELECT tnm_private.class_settlement_post_clean($1) AS id', [request])).rows[0].id; }
    finally { await db.query('ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT clock_timestamp()'); }
    expect(settlement).toBeTruthy();
    const ledger = await booking(request);
    expect(ledger.ledger.some(entry => entry.type === 'class_settlement' && entry.status === 'posted')).toBe(true);
    const allocations = async () => (await db.query(`SELECT a.lesson_id,a.amount_minor::text AS amount,o.status,o.final_transaction_id
      FROM tnm_private.request_tuition_allocations a JOIN tnm_private.wallet_sandbox_operations o ON o.id=a.escrow_id
      WHERE a.request_id=$1 ORDER BY a.lesson_id`, [request])).rows;
    const settledAllocations = await allocations();
    expect(settledAllocations).toHaveLength(4);
    expect(settledAllocations.every(row => row.status === 'settled' && row.final_transaction_id === settlement)).toBe(true);
    const list = async () => { const response = await tutor.page.request.get(subs, { headers: tutor.headers }); expect(response.status()).toBe(200); return response.json(); };
    const before = await list();
    await post(tutor, gradePath, { operationId: randomUUID(), expectedRevision: 0, score: 8, feedback: 'Phiên bản cũ.' }, 409);
    expect(await list()).toEqual(before);
    const amended = await post(tutor, gradePath, { operationId: randomUUID(), expectedRevision: 1, score: 8, feedback: 'Nhận xét đã sửa sau đối soát.' }, 200);
    expect(amended).toMatchObject({ score: 8, revision: 2 });
    expect((await list()).items).toEqual(expect.arrayContaining([expect.objectContaining({ id: submission.id, contentRevision: 1, grade: expect.objectContaining({ score: 8, revision: 2 }) })]));
    expect(await booking(request)).toEqual(ledger);
    expect(await allocations()).toEqual(settledAllocations);
    expect((await db.query('SELECT count(*)::int AS n FROM public.ledger_transactions WHERE id=$1 AND status=$2', [settlement, 'posted'])).rows).toEqual([{ n: 1 }]);
  } finally { for (const source of definitions.values()) await db.query(source); globalThis.fetch = originalFetch; }
});
