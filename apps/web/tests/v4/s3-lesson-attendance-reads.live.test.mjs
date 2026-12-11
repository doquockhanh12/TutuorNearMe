import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createRequire } from 'node:module';
const sharp = createRequire(new URL('../../../api/package.json', import.meta.url))('sharp');
import { expect } from '@playwright/test';
import { seedAccount, signIn } from './s2-live/marketplace-fixture.mjs';
process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE = '1';
const direct = await import('./s2-learner-direct-fixture.mjs');
delete process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE;

test('API-090/091/093 capture, completion and evidence reads', { timeout: 120_000 }, async () => {
  const { approve, booking, create, db, deposit, expectBound, hold, launchedOfferings, learner, pathFor, post, total, tutor } = direct;
  const request = await create(launchedOfferings[0], 'Kiểm tra điểm danh trực tuyến và học phí đang giữ.');
  await approve(request);
  await deposit(total);
  await post(learner, pathFor(request, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(request);
  const path = `/api/lessons/${lessons[0].id}/attendance`;
  const objects = new Map();
  const signatures = new Map();
  const signRequests = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== '127.0.0.1') throw new Error('Blocked outbound request');
    if (url.pathname === '/storage/v1/bucket/lesson-evidence-private') return Promise.resolve(Response.json({ id: 'lesson-evidence-private', public: false }));
    const sign = '/storage/v1/object/sign/lesson-evidence-private/';
    if (url.pathname.startsWith(sign)) {
      const key=url.pathname.slice(sign.length), token=randomUUID(), ttl=JSON.parse(options.body).expiresIn;
      signRequests.push({key,ttl}); signatures.set(token,{key,expiresAt:Date.now()+ttl*1000});
      return Promise.resolve(Response.json({signedURL:'/object/sign/lesson-evidence-private/'+key+'?token='+token}));
    }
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
    {
    // Exercise the real recovery CTA, then expire its uncommitted capture before the next intent.
    const page=tutor.page, uiLesson=lessons[0].id;
    await page.goto(`/tutor/classes/${uiLesson}`);
    const capturePanel=page.getByRole('form',{name:'Điểm danh buổi học'});
    const captureImage=await sharp({create:{width:128,height:64,channels:3,background:'#718c68'}}).png().toBuffer();
    await capturePanel.getByLabel(/Ảnh minh chứng/).setInputFiles({name:'capture.png',mimeType:'image/png',buffer:captureImage});
    const intentResponse=page.waitForResponse(response=>new URL(response.url()).pathname===`/api/lessons/${uiLesson}/attendance/evidence/upload-intent` && response.request().method()==='POST');
    await page.route(url=>url.pathname.startsWith(`/api/lessons/${uiLesson}/evidence/`) && url.pathname.endsWith('/content'),route=>route.fulfill({status:500,json:{statusCode:500,code:'INTERNAL_ERROR',message:'Không tải được ảnh.',requestId:'ATT-UPLOAD-FAIL'}}),{times:1});
    await capturePanel.getByRole('button',{name:'Bắt đầu chụp & gửi điểm danh'}).click();
    const uiResult=await intentResponse;
    const uiIntent=await uiResult.json();
    expect(uiResult.status(),JSON.stringify(uiIntent)).toBe(201);
    const recover=capturePanel.getByRole('button',{name:'Kiểm tra lại trạng thái phiên'});
    await expect(recover).toBeVisible();
    const statusPath=`/api/lessons/${uiLesson}/attendance/captures/${uiIntent.captureId}`;
    await page.route(url=>url.pathname===statusPath,route=>route.fulfill({status:500,headers:{'X-Request-Id':'ATT-090-FAIL'},json:{statusCode:500,code:'INTERNAL_ERROR',message:'Không tải được phiên chụp.',requestId:'ATT-090-FAIL'}}),{times:1});
    await recover.click(); await expect(capturePanel.getByRole('alert')).toContainText('ATT-090-FAIL');
    const statusRetry=page.waitForResponse(response=>new URL(response.url()).pathname===statusPath && response.status()===200);
    await recover.click(); await statusRetry;
    await expect(capturePanel.getByRole('alert')).toHaveCount(0);
    await db.query("UPDATE tnm_private.lesson_attendance_captures SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",[uiIntent.captureId]);
    const expired=await page.request.get(statusPath,{headers:{...tutor.headers,'X-Capture-Nonce':uiIntent.captureNonce}});
    expect(expired.status()).toBe(200); expect(await expired.json()).toMatchObject({captureId:uiIntent.captureId,state:'expired'});
    }
    const intent = await post(tutor, `${path}/evidence/upload-intent`, { operationId: randomUUID(), eventType: 'check_in' }, 201);
    const capture=`${path}/captures/${intent.captureId}`;
    const ownerHeaders={...tutor.headers,'X-Capture-Nonce':intent.captureNonce};
    const captureRead=await tutor.page.request.get(capture,{headers:ownerHeaders});
    expect(captureRead.status()).toBe(200); expect(captureRead.headers()['cache-control']).toBe('private, no-store');
    expect(await captureRead.json()).toMatchObject({captureId:intent.captureId});
    expect((await tutor.page.request.get(capture,{headers:tutor.headers})).status()).toBe(400);
    expect([403,404]).toContain((await tutor.page.request.get(capture,{headers:{...tutor.headers,'X-Capture-Nonce':randomUUID()}})).status());
    expect((await learner.page.request.get(capture,{headers:{...learner.headers,'X-Capture-Nonce':intent.captureNonce}})).status()).toBe(403);
    expect([403,404]).toContain((await tutor.page.request.get(`${path}/captures/${randomUUID()}`,{headers:ownerHeaders})).status());
    expect([403,404]).toContain((await tutor.page.request.get(`/api/lessons/${lessons[1].id}/attendance/captures/${intent.captureId}`,{headers:ownerHeaders})).status());
    const guest=await tutor.context.browser().newContext({baseURL:direct.live.origin});
    const other=await tutor.context.browser().newContext({baseURL:direct.live.origin});
    try {
      expect((await guest.request.get(capture)).status()).toBe(401);
      expect((await guest.request.get(`/api/lessons/${lessons[0].id}/completion`)).status()).toBe(401);
      expect((await guest.request.get(`/api/lessons/${lessons[0].id}/evidence/${intent.evidenceId}`)).status()).toBe(401);
      await other.route('**/*',route=>new URL(route.request().url()).origin===direct.live.origin?route.continue():route.abort());
      const page=await other.newPage(), account=await seedAccount(db,'tutor','Gia sư ngoài lớp điểm danh',667);
      const headers=await signIn(page,account,'tutor','/tutor/requests');
      expect([403,404]).toContain((await page.request.get(capture,{headers:{...headers,'X-Capture-Nonce':intent.captureNonce}})).status());
      expect([403,404]).toContain((await page.request.get(`/api/lessons/${lessons[0].id}/completion`,{headers})).status());
      expect([403,404]).toContain((await page.request.get(`/api/lessons/${lessons[0].id}/evidence/${intent.evidenceId}`,{headers})).status());
    } finally {await guest.close();await other.close();}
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
    const completion=`/api/lessons/${lessons[0].id}/completion`;
    for(const actor of [learner,tutor]) {
      const read=await actor.page.request.get(completion,{headers:actor.headers});
      expect(read.status()).toBe(200); expect(read.headers()['cache-control']).toBe('private, no-store');
      const detail=await read.json();
      if(actor===tutor) expect(detail.evidence).toEqual(expect.arrayContaining([expect.objectContaining({id:intent.evidenceId,status:'ready',purpose:'attendance'})]));
      expect(detail).toMatchObject({lessonId:lessons[0].id,escrow:{status:'held'},attendance:{events:expect.arrayContaining([expect.objectContaining({eventType:'check_in',evidenceId:intent.evidenceId,verificationResult:'verified'})])}});
    }
    const evidencePath=`/api/lessons/${lessons[0].id}/evidence/${intent.evidenceId}`;
    for(const actor of [learner,tutor]) for(const variant of ['original','watermark']) {
      const signed=await actor.page.request.get(`${evidencePath}?variant=${variant}`,{headers:actor.headers});
      expect(signed.status()).toBe(200);expect(signed.headers()['cache-control']).toBe('private, no-store');
      const body=await signed.json();
      expect(body).toMatchObject({id:intent.evidenceId,expiresIn:60,url:expect.any(String)});
      const token=new URL(body.url).searchParams.get('token'), signature=signatures.get(token);
      expect(signature.expiresAt-Date.now()).toBeGreaterThan(50_000);
      expect(objects.has(signature.key)).toBe(true);
    }
    expect(signRequests.slice(-4).every(value=>value.ttl===60)).toBe(true);
    expect(signRequests.at(-4).key).not.toBe(signRequests.at(-3).key);
    expect((await tutor.page.request.get(`${evidencePath}?variant=invalid`,{headers:tutor.headers})).status()).toBe(400);
    expect([403,404]).toContain((await tutor.page.request.get(`/api/lessons/${lessons[1].id}/evidence/${intent.evidenceId}`,{headers:tutor.headers})).status());
    const page=learner.page;
    await page.route(url=>url.pathname===completion,route=>route.fulfill({status:500,headers:{'X-Request-Id':'ATT-091-FAIL'},json:{statusCode:500,code:'INTERNAL_ERROR',message:'Không tải được trạng thái buổi học.',requestId:'ATT-091-FAIL'}}),{times:1});
    await page.goto(`/learner/classes/${request}?lesson=${lessons[0].id}`);
    const panel=page.getByRole('region',{name:'Xác nhận hoàn thành và minh chứng'});
    await expect(panel.getByRole('alert')).toContainText('ATT-091-FAIL');
    const retry=page.waitForResponse(response=>new URL(response.url()).pathname===completion && response.status()===200);
    await page.reload(); await retry;
    await expect(panel.getByText('Điểm danh buổi học',{exact:true})).toBeVisible();
    const evidencePage=tutor.page;
    await evidencePage.goto(`/tutor/classes/${lessons[0].id}`);
    const evidencePanel=evidencePage.getByRole('region',{name:'Xác nhận hoàn thành và minh chứng'});
    const imageButton=evidencePanel.getByRole('button',{name:/Xem ảnh điểm danh đóng dấu/}).first();
    await expect(imageButton).toBeVisible();
    await evidencePage.route(url=>url.pathname===evidencePath && url.searchParams.get('variant')==='watermark',route=>route.fulfill({status:500,headers:{'X-Request-Id':'ATT-093-FAIL'},json:{statusCode:500,code:'INTERNAL_ERROR',message:'Không tải được ảnh.',requestId:'ATT-093-FAIL'}}),{times:1});
    await imageButton.click();
    await expect(evidencePanel.getByRole('alert')).toContainText('ATT-093-FAIL');
    let expireNext=true;
    await evidencePage.route(url=>url.pathname.startsWith('/storage/v1/object/sign/lesson-evidence-private/'),route=>{
      const signature=signatures.get(new URL(route.request().url()).searchParams.get('token'));
      if(signature && expireNext) { signature.expiresAt=Date.now()-1; expireNext=false; }
      const bytes=signature && signature.expiresAt>Date.now() && objects.get(signature.key);
      return bytes ? route.fulfill({status:200,contentType:'image/png',body:bytes}) : route.fulfill({status:403});
    });
    const evidenceRetry=evidencePage.waitForResponse(response=>new URL(response.url()).pathname===evidencePath && response.status()===200);
    await imageButton.click(); await evidenceRetry;
    await expect(evidencePanel.getByRole('alert')).toContainText('hết hạn');
    const renewed=evidencePage.waitForResponse(response=>new URL(response.url()).pathname===evidencePath && response.status()===200);
    await imageButton.click(); await renewed;
    const image=evidencePanel.getByAltText('Minh chứng điểm danh có đóng dấu');
    await expect(image).toBeVisible();
    await expect.poll(()=>image.evaluate(element=>element.complete && element.naturalWidth>0)).toBe(true);
    const { rows } = await db.query('SELECT count(*)::int AS n FROM tnm_private.lesson_attendance_events WHERE lesson_id=$1', [lessons[0].id]);
    expect(rows[0].n).toBe(1);
    expect((await booking(request)).ledger).toEqual([hold]);
    // TF-ATT-04: both participants can open the verified attendance watermark.
    const learnerImageButton = panel.getByRole('button', { name: /Xem ảnh điểm danh đóng dấu/ });
    await expect(learnerImageButton).toHaveCount(1);
    await page.route(url => url.pathname.startsWith('/storage/v1/object/sign/lesson-evidence-private/'), route => {
      const signature = signatures.get(new URL(route.request().url()).searchParams.get('token'));
      const bytes = signature && signature.expiresAt > Date.now() && objects.get(signature.key);
      return bytes ? route.fulfill({ status: 200, contentType: 'image/png', body: bytes }) : route.fulfill({ status: 403 });
    });
    const learnerSigned = page.waitForResponse(response => new URL(response.url()).pathname === evidencePath && response.ok());
    await learnerImageButton.click();
    const learnerReply = await learnerSigned;
    expect(new URL(learnerReply.url()).searchParams.get('variant')).toBe('watermark');
    const learnerImage = panel.getByAltText('Minh chứng điểm danh có đóng dấu');
    await expect(learnerImage).toBeVisible();
    await expect.poll(() => learnerImage.evaluate(element => element.complete && element.naturalWidth > 0)).toBe(true);
  } finally { globalThis.fetch = originalFetch; }
});
