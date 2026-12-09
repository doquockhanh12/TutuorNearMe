import { randomUUID, createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { approve, create, db, deposit, expectBound, launchedOfferings, learner, live, pathFor, post, total, tutor } from './s2-learner-direct-fixture.mjs';
const { Client } = createRequire(new URL('../../../api/package.json', import.meta.url))('pg');

test('DV-13 DV-17 Storage cutoff and PostgreSQL download versus replacement commit orders', { timeout: 150_000 }, async () => {
  const id = await create(launchedOfferings[0], 'Kiểm tra cạnh tranh tải và thay bài.');
  await approve(id); await deposit(total); await post(learner, pathFor(id, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(id);
  const lesson = lessons[0].id, base = `/api/lessons/${lesson}/materials`;
  const originalFetch = globalThis.fetch;
  const bucket = 'lesson-materials-private', objects = new Map(), removed = [];
  let cutoffWrite;
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== '127.0.0.1') throw new Error('Blocked outbound storage request');
    if (url.pathname === `/storage/v1/bucket/${bucket}`) return Response.json({ id: bucket, public: false });
    if (url.pathname === `/storage/v1/object/${bucket}` && options.method === 'DELETE') {
      const { prefixes } = JSON.parse(options.body);
      await db.query('DELETE FROM storage.objects WHERE bucket_id=$1 AND name=ANY($2)', [bucket, prefixes]);
      for (const key of prefixes) { objects.delete(key); removed.push(key); }
      return Response.json([]);
    }
    const prefix = `/storage/v1/object/${bucket}/`;
    if (!url.pathname.startsWith(prefix)) return originalFetch(input, options);
    const key = decodeURIComponent(url.pathname.slice(prefix.length));
    if (options.method === 'POST') {
      if (objects.has(key)) return new Response(null, { status: 409 });
      const bytes = Buffer.from(options.body);
      const writtenAt = cutoffWrite;
      cutoffWrite = undefined;
      if (writtenAt) await new Promise(resolve => setTimeout(resolve, Math.max(0, Date.parse(writtenAt) - Date.now())));
      await db.query(`INSERT INTO storage.objects(bucket_id,name,metadata,version,created_at)
        VALUES($1,$2,$3,$4,COALESCE($5::timestamptz,clock_timestamp()))`, [bucket, key, JSON.stringify({ size: bytes.length }), randomUUID(), writtenAt ?? null]);
      objects.set(key, bytes); return new Response(null, { status: 200 });
    }
    if (!options.method || options.method === 'GET') return objects.has(key) ? new Response(objects.get(key)) : new Response(null, { status: 404 });
    throw new Error('Unexpected local storage operation');
  };
  const file = text => ({ name: 'work.txt', mimeType: 'text/plain', buffer: Buffer.from(text) });
  async function multipart(actor, method, path, fields, expected) {
    const tokenResponse = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
    const { csrfToken } = await tokenResponse.json();
    const response = await actor.page.request.fetch(path, { method, headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': csrfToken }, multipart: fields });
    const data = await response.json(); expect(response.status(), `${method} ${data.code || ''}`).toBe(expected); return data;
  }
  const clients = [];
  try {
    const deadline = new Date(Date.now() + 12_000).toISOString();
    const exact = await multipart(tutor, 'POST', base, { operationId: randomUUID(), kind: 'homework', originalName: 'deadline.txt',
      submissionDeadlineAt: deadline, file: file('Đề bài ở mốc hạn') }, 201);
    const originalKey = [...objects.keys()][0];
    const submissions = `${base}/${exact.id}/submissions`;
    const atDeadline = { operationId: randomUUID(), originalName: 'late.txt', file: file('Bản ghi đúng hạn cuối') };
    cutoffWrite = deadline;
    expect(await multipart(learner, 'POST', submissions, atDeadline, 409)).toMatchObject({ code: 'HOMEWORK_SUBMISSION_CLOSED' });
    const { rows: queued } = await db.query(`SELECT i.id,c.storage_key,o.created_at,i.result,i.rejection_reason FROM tnm_private.homework_upload_intents i
      JOIN tnm_private.homework_storage_cleanup c ON c.intent_id=i.id JOIN storage.objects o ON o.name=c.storage_key AND o.bucket_id=$2
      WHERE i.operation_id=$1`, [atDeadline.operationId, bucket]);
    expect(queued).toEqual([expect.objectContaining({ created_at: new Date(deadline), result: null, rejection_reason: 'deadline' })]);
    expect(queued[0].storage_key).not.toBe(originalKey);
    expect((await db.query('SELECT id FROM public.homework_submissions WHERE assignment_id=$1', [exact.id])).rows).toEqual([]);
    // Move only the disposable Storage lease past its retry point, leaving the cutoff and object proof intact.
    await db.query('UPDATE tnm_private.homework_upload_intents SET upload_lease_until=clock_timestamp()-interval \'1 second\' WHERE id=$1', [queued[0].id]);
    expect(await multipart(learner, 'POST', submissions, atDeadline, 409)).toMatchObject({ code: 'HOMEWORK_SUBMISSION_CLOSED' });
    await expect.poll(async () => (await db.query('SELECT completed_at IS NOT NULL AS done FROM tnm_private.homework_storage_cleanup WHERE intent_id=$1', [queued[0].id])).rows).toEqual([{ done: true }]);
    expect(removed).toEqual([queued[0].storage_key]);
    expect([...objects.keys()]).toEqual([originalKey]);

    const sessions = {};
    for (const actor of [learner,tutor]) {
      const { rows } = await db.query('SELECT session_id FROM tnm_private.account_session_contexts WHERE account_id=$1', [actor.id]);
      expect(rows).toHaveLength(1); sessions[actor.id] = rows[0].session_id;
    }
    async function client(actor) {
      const c = new Client({ connectionString: live.profile.runtimeDatabaseUrl }); await c.connect(); clients.push(c);
      await c.query('BEGIN'); await c.query("SELECT set_config('tnm.actor_user_id',$1,true)",[actor.id]); return c;
    }
    const call = (c,actor,assignment,action,body) => c.query('SELECT tnm_private.homework_submission_command($1,$2,$3,$4,$5,$6::jsonb) AS data',
      [actor.id,sessions[actor.id],lesson,assignment,action,JSON.stringify({...body,storageProtocol:2})]).then(r=>r.rows[0].data);
    async function waitBlocked(c) {
      await expect.poll(async () => (await db.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1',[c.processID])).rows[0]?.wait_event_type,
        { timeout: 5000 }).toBe('Lock');
    }
    async function runOrder(replaceWins) {
      const assignment = await multipart(tutor,'POST',base,{operationId:randomUUID(),kind:'homework',originalName:'exercise.txt',submissionDeadlineAt:new Date(Date.now()+86400000).toISOString(),file:file('Bài tập')},201);
      const subs = `${base}/${assignment.id}/submissions`;
      const initial = await multipart(learner,'POST',subs,{operationId:randomUUID(),originalName:'initial.txt',file:file('Bản đầu')},201);
      const bytes=Buffer.from('Bản thay thế'), op=randomUUID();
      const edit={operationId:op,submissionId:initial.id,expectedRevision:1,originalName:'replace.txt',sizeBytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
      const prep=await client(learner), intent=await call(prep,learner,assignment.id,'replace-intent',edit); await prep.query('COMMIT');
      const {rows:[proof]}=await db.query(`INSERT INTO storage.objects(bucket_id,name,metadata,version) VALUES($1,$2,$3,$4) RETURNING id AS "storageObjectId",version AS "storageVersion"`,[bucket,intent.objectKey,JSON.stringify({size:bytes.length}),randomUUID()]);
      objects.set(intent.objectKey,bytes);
      const a=await client(replaceWins?learner:tutor), b=await client(replaceWins?tutor:learner);
      const complete=c=>call(c,learner,assignment.id,'complete',{operationId:op,...proof});
      const download=c=>call(c,tutor,assignment.id,'download',{materialId:initial.id});
      const first=await (replaceWins?complete(a):download(a));
      const secondPromise=replaceWins?download(b):complete(b);
      await waitBlocked(b);
      await a.query('COMMIT');
      const second=await secondPromise; await b.query('COMMIT');
      const downloaded=replaceWins?second:first, completion=replaceWins?first:second;
      if(replaceWins) { expect(completion).toMatchObject({id:initial.id,contentRevision:2}); expect(downloaded.contentRevision).toBe(2); expect(objects.get(downloaded.objectKey)).toEqual(bytes); }
      else { expect(completion).toMatchObject({rejected:true,reason:'conflict'}); expect(downloaded.contentRevision).toBe(1); expect(objects.get(downloaded.objectKey)).toEqual(Buffer.from('Bản đầu')); }
      const current=await db.query('SELECT content_revision,tutor_download_revision,tutor_download_requested_at,storage_key FROM public.homework_submissions WHERE id=$1',[initial.id]);
      expect(current.rows[0]).toMatchObject({content_revision:replaceWins?2:1,tutor_download_revision:replaceWins?2:1,tutor_download_requested_at:expect.any(Date),storage_key:downloaded.objectKey});
      const reject=await client(learner);
      await expect(call(reject,learner,assignment.id,'delete',{submissionId:initial.id,expectedRevision:replaceWins?2:1,operationId:randomUUID()})).rejects.toMatchObject({code:'LM012'});
      await reject.query('ROLLBACK');
    }
    await runOrder(false); await runOrder(true);
  } finally { globalThis.fetch=originalFetch; await Promise.all(clients.map(c=>c.end())); }
});
