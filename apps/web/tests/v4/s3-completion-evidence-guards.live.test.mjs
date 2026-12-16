import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { expect, request } from '@playwright/test';
import { seedAccount, signIn } from './s2-live/marketplace-fixture.mjs';
const sharp = createRequire(new URL('../../../api/package.json', import.meta.url))('sharp');
process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE = '1';
const direct = await import('./s2-learner-direct-fixture.mjs');
delete process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE;

test('API-256/257 evidence intent and content ownership, replay, desktop upload', { timeout: 150_000 }, async () => {
  const { approve, booking, create, db, deposit, expectBound, hold, launchedOfferings, learner, pathFor, post, responseFor, total, tutor } = direct;
  const id = await create(launchedOfferings[0], 'Kiểm tra báo cáo sau buổi học và học phí tạm giữ.');
  await approve(id); await deposit(total);
  await post(learner, pathFor(id, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(id);
  const first = lessons[0], path = `/api/lessons/${first.id}`;
  // Disposable historical snapshot; normal immutable schedule triggers are not changed.
  await db.query('BEGIN');
  try {
    await db.query('SET LOCAL session_replication_role = replica');
    await db.query("UPDATE public.confirmed_schedule_slots SET starts_at=starts_at-interval '14 days', ends_at=ends_at-interval '14 days' WHERE id=(SELECT confirmed_schedule_slot_id FROM public.lessons WHERE id=$1)", [first.id]);
    await db.query("UPDATE public.lessons SET starts_at=starts_at-interval '14 days', ends_at=ends_at-interval '14 days' WHERE id=$1", [first.id]);
    await db.query("UPDATE tnm_private.lesson_completion_windows SET opens_at=opens_at-interval '14 days' WHERE lesson_id=$1", [first.id]);
    await db.query('COMMIT');
  } catch (error) { await db.query('ROLLBACK'); throw error; }
  const outsiderContext = await learner.context.browser().newContext({ baseURL: direct.live.origin });
  await outsiderContext.route('**/*', route => new URL(route.request().url()).origin === direct.live.origin ? route.continue() : route.abort());
  const outsiderPage = await outsiderContext.newPage();
  const outsider = { page: outsiderPage, headers: await signIn(outsiderPage, await seedAccount(db, 'tutor', 'Gia sư ngoài lớp', 704), 'tutor', '/tutor/requests') };
  const guest = await request.newContext({ baseURL: direct.live.origin });
  const oldFetch = globalThis.fetch, objects = new Map();
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== '127.0.0.1') throw new Error('Blocked outbound request');
    const uploadPrefix = '/storage/v1/object/lesson-evidence-private/';
    const downloadPrefix = '/storage/v1/object/authenticated/lesson-evidence-private/';
    if (options.method === 'POST' && url.pathname.startsWith(uploadPrefix)) {
      const key = url.pathname.slice(uploadPrefix.length);
      if (objects.has(key)) return new Response(null, { status: 409 });
      objects.set(key, Buffer.from(options.body));
      return new Response(null, { status: 200 });
    }
    if (options.method === 'GET' && url.pathname.startsWith(downloadPrefix)) {
      const bytes = objects.get(url.pathname.slice(downloadPrefix.length));
      return bytes ? new Response(bytes, { status: 200 }) : new Response(null, { status: 404 });
    }
    return oldFetch(input, options);
  };
  try {
    const base=`${path}/evidence`, intentPath=`${base}/upload-intent`;
    const image=await sharp({create:{width:128,height:64,channels:3,background:'#789abc'}}).png().toBuffer();
    const action={operationId:randomUUID()};
    expect((await guest.post(intentPath,{data:action})).status()).toBe(401);
    expect((await tutor.page.request.post(intentPath,{headers:{...tutor.headers,Origin:direct.live.origin},data:action})).status()).toBe(403);
    await post(outsider,intentPath,action,404);
    const learnerIntent=await post(learner,intentPath,{operationId:randomUUID()},201);
    const invalidIntent=await post(tutor,intentPath,{operationId:'bad'},400);
    expect(invalidIntent).toMatchObject({statusCode:400,code:'INVALID_INPUT',message:['operationId must be a UUID'],requestId:expect.any(String)});
    const [pending, simultaneousIntent]=await Promise.all([post(tutor,intentPath,action,201),post(tutor,intentPath,action,201)]);
    expect(simultaneousIntent).toEqual(pending);
    expect(pending).toMatchObject({ lessonId: first.id, evidenceId: expect.any(String), evidenceStatus: 'pending' });
    const evidenceId=pending.evidenceId;
    expect((await db.query('SELECT status,purpose,owner_user_id FROM tnm_private.lesson_evidence WHERE id=$1',[evidenceId])).rows)
      .toEqual([{status:'pending',purpose:'completion',owner_user_id:tutor.id}]);
    const content=`${base}/${evidenceId}/content`;
    const token=async actor=>{const r=await actor.page.request.get('/api/auth/csrf/session',{headers:actor.headers});expect(r.status()).toBe(200);return (await r.json()).csrfToken;};
    const send=async (actor,url,bytes=image,csrf=true,mime='image/png')=>actor.page.request.post(url,{
      headers:{...actor.headers,Origin:direct.live.origin,...(csrf?{'X-CSRF-Token':await token(actor)}:{})},
      multipart:{file:{name:'synthetic.png',mimeType:mime,buffer:bytes}},
    });
    expect((await guest.post(content,{multipart:{file:{name:'synthetic.png',mimeType:'image/png',buffer:image}}})).status()).toBe(401);
    expect((await send(tutor,content,image,false)).status()).toBe(403);
    expect((await send(learner,content)).status()).toBe(404);
    expect((await send(tutor,`/api/lessons/${lessons[1].id}/evidence/${evidenceId}/content`)).status()).toBe(404);
    const invalidContent=await send(tutor,content,image,true,'image/jpeg');
    expect(invalidContent.status()).toBe(400);
    const imageError = await invalidContent.json();
    expect(imageError).toMatchObject({statusCode:400,code:'INVALID_EVIDENCE_IMAGE',message:expect.any(String),requestId:expect.any(String)});
    expect((await db.query('SELECT status FROM tnm_private.lesson_evidence WHERE id=$1',[evidenceId])).rows).toEqual([{status:'pending'}]);
    const [uploaded, simultaneousContent]=await Promise.all([send(tutor,content),send(tutor,content)]);
    expect(uploaded.status(),JSON.stringify(await uploaded.json())).toBe(201);
    expect(uploaded.headers()['cache-control']).toBe('private, no-store');
    const uploadReceipt=await uploaded.json();
    expect(uploadReceipt).toMatchObject({ lessonId: first.id, evidenceId, evidenceStatus: 'ready' });
    expect(simultaneousContent.status(), JSON.stringify(await simultaneousContent.json())).toBe(201);
    expect(await simultaneousContent.json()).toEqual(uploadReceipt);
    expect(objects.size).toBe(1);
    expect((await db.query('SELECT status FROM tnm_private.lesson_evidence WHERE id=$1',[evidenceId])).rows).toEqual([{status:'ready'}]);
    const page=tutor.page;
    await page.goto(`/tutor/classes/${first.id}`);
    const panel=page.getByRole('region',{name:'Xác nhận hoàn thành và minh chứng'});
    await expect(panel.getByRole('alert')).toHaveCount(0);
    const selectImage=()=>panel.getByLabel('Ảnh minh chứng cuối buổi').evaluate((input,bytes)=>{
      const transfer=new DataTransfer();
      transfer.items.add(new File([new Uint8Array(bytes)],'synthetic.png',{type:'image/png',lastModified:123456789}));
      input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));
    },Array.from(image));
    const validationResponse = (pathname, result) => page.route(url => url.pathname === pathname,
      route => route.fulfill({ status: 400, json: result }), { times: 1 });
    await validationResponse(intentPath, invalidIntent);
    const invalidBrowserIntent = direct.responseFor(page, 'POST', intentPath);
    await selectImage();
    expect((await invalidBrowserIntent).status()).toBe(400);
    await expect(panel.getByRole('alert')).toContainText(invalidIntent.requestId);
    await expect(panel.getByRole('alert')).toContainText('Thông tin giao dịch chưa hợp lệ');
    await expect(panel.getByRole('alert')).not.toContainText('operationId');
    const intentFailureId=randomUUID();
    let committedIntent;
    await page.route(url=>url.pathname===intentPath,async route=>{
      const response=await route.fetch();expect(response.status()).toBe(201);
      committedIntent=await response.json();
      await route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({statusCode:500,code:'INTERNAL_ERROR',message:'raw internal intent failure',requestId:intentFailureId})});
    },{times:1});
    const failedIntent=direct.responseFor(page,'POST',intentPath);
    await selectImage();
    const intentError=await failedIntent; expect(intentError.status()).toBe(500);
    const intentReceipt=intentError.request().postDataJSON();
    await expect(panel.getByRole('alert')).toContainText(intentFailureId);
    await expect(panel.getByRole('alert')).toContainText(/chưa xác nhận|tải lại|thử tiếp/i);
    await expect(panel).not.toContainText('raw internal intent failure');
    expect((await db.query('SELECT status FROM tnm_private.lesson_evidence WHERE id=$1',[committedIntent.evidenceId])).rows).toEqual([{status:'pending'}]);
    const contentFailureId=randomUUID(), uiId=committedIntent.evidenceId;
    const uiContent=`${base}/${uiId}/content`;
    await validationResponse(uiContent, imageError);
    const intentAfterLoss = direct.responseFor(page, 'POST', intentPath);
    const invalidBrowserContent = direct.responseFor(page, 'POST', uiContent);
    await selectImage();
    const replayedIntent = await intentAfterLoss;
    expect(replayedIntent.status()).toBe(201);
    expect(replayedIntent.request().postDataJSON()).toEqual(intentReceipt);
    expect((await replayedIntent.json()).evidenceId).toBe(uiId);
    expect((await invalidBrowserContent).status()).toBe(400);
    await expect(panel.getByRole('alert')).toContainText('Ảnh chưa đúng định dạng PNG hợp lệ');
    await expect(panel.getByRole('alert')).not.toContainText(imageError.message);
    // A definitive 400 ends this intent. A corrected upload starts a new one.
    const nextIntent = direct.responseFor(page, 'POST', intentPath);
    await page.route(url=>url.pathname.startsWith(base + '/') && url.pathname.endsWith('/content'),async route=>{
      const response=await route.fetch();expect(response.status()).toBe(201);
      await route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({statusCode:500,code:'INTERNAL_ERROR',message:'raw internal content failure',requestId:contentFailureId})});
    },{times:1});
    const failedContent=page.waitForResponse(res=>res.request().method()==='POST' &&
      new URL(res.url()).pathname.startsWith(base + '/') && new URL(res.url()).pathname.endsWith('/content'));
    await selectImage();
    const corrected = await nextIntent;
    expect(corrected.status()).toBe(201);
    const correctedId = (await corrected.json()).evidenceId;
    expect(correctedId).toBeTruthy();
    expect(correctedId).not.toBe(uiId);
    expect(corrected.request().postDataJSON().operationId).not.toBe(intentReceipt.operationId);
    const correctedContent = `${base}/${correctedId}/content`;
    expect(new URL((await failedContent).url()).pathname).toBe(correctedContent);
    expect((await failedContent).status()).toBe(500);
    await expect(panel.getByRole('alert')).toContainText(contentFailureId);
    await expect(panel.getByRole('alert')).toContainText(/chưa xác nhận|tải lại|thử tiếp/i);
    await expect(panel).not.toContainText('raw internal content failure');
    expect((await db.query('SELECT status FROM tnm_private.lesson_evidence WHERE id=$1',[correctedId])).rows).toEqual([{status:'ready'}]);
    const retryContent=direct.responseFor(page,'POST',correctedContent);
    await selectImage();
    expect((await retryContent).status()).toBe(201);
    await expect(panel.getByRole('alert')).toHaveCount(0);
    await expect(panel.getByRole('button',{name:'Gửi Learner xác nhận'})).toBeEnabled({timeout:20_000});
    expect((await db.query('SELECT status,purpose FROM tnm_private.lesson_evidence WHERE id=$1',[correctedId])).rows).toEqual([{status:'ready',purpose:'completion'}]);
    const report='Buổi học hoàn thành nội dung, có bài tập và minh chứng.';
    await post(tutor,`${path}/completion-submit`,{operationId:randomUUID(),report,evidenceIds:[evidenceId]},200);
    expect((await db.query('SELECT status,purpose,owner_user_id FROM tnm_private.lesson_evidence WHERE id=$1',[learnerIntent.evidenceId])).rows)
      .toEqual([{status:'pending',purpose:'response',owner_user_id:learner.id}]);
    const learnerUpload=await send(learner,`${base}/${learnerIntent.evidenceId}/content`);
    expect(learnerUpload.status(),JSON.stringify(await learnerUpload.json())).toBe(201);
    expect((await db.query('SELECT status FROM tnm_private.lesson_evidence WHERE id=$1',[learnerIntent.evidenceId])).rows).toEqual([{status:'ready'}]);
    expect((await booking(id)).ledger).toEqual([hold]);
  } finally { globalThis.fetch=oldFetch; await guest.dispose(); await outsiderContext.close(); }
});
