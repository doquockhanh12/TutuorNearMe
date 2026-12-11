import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { expect } from '@playwright/test';
const sharp=createRequire(new URL('../../../api/package.json',import.meta.url))('sharp');
process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE='1';
const direct=await import('./s2-learner-direct-fixture.mjs');
delete process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE;

test('desktop in-person attendance retries GPS and hides internal status and anomaly codes', {timeout:150000}, async()=>{
  const {approve,booking,db,deposit,expectBound,hold,launchedOfferings,learner,live,pathFor,post,total,tutor}=direct;
  const offer=launchedOfferings[0];
  await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES($1,'in_person')",[offer.id]);
  const {rows:[address]}=await db.query("INSERT INTO public.user_addresses(user_id,address_line,latitude,longitude) VALUES($1,'Địa chỉ kiểm tra',0,0) RETURNING id",[learner.id]);
  const made=await post(learner,'/api/requests',{operationId:randomUUID(),offeringId:offer.id,scheduleSlotIds:[offer.slot],format:'in_person',addressId:address.id,goal:'Kiểm tra điểm danh tại nhà qua giao diện.'},201);
  await approve(made.id); await deposit(total); await post(learner,pathFor(made.id,'fund'),{operationId:randomUUID()},200);
  const {lessons}=await expectBound(made.id), lesson=lessons[0].id, path=`/api/lessons/${lesson}/attendance`;
  const objects=new Map(), originalFetch=globalThis.fetch;
  globalThis.fetch=(input,options)=>{
    const url=new URL(input instanceof Request?input.url:input);
    if(url.hostname!=='127.0.0.1') throw new Error('Blocked outbound request');
    if(url.pathname==='/storage/v1/bucket/lesson-evidence-private') return Promise.resolve(Response.json({id:'lesson-evidence-private',public:false}));
    const prefix='/storage/v1/object/lesson-evidence-private/';
    if(url.pathname.startsWith(prefix)) {
      const key=url.pathname.slice(prefix.length),method=options?.method||'GET';
      if(method==='POST'){if(objects.has(key)) return Promise.resolve(new Response(null,{status:409})); objects.set(key,Buffer.from(options.body)); return Promise.resolve(new Response(null,{status:200}));}
      const bytes=objects.get(key); if(!bytes) return Promise.resolve(new Response(null,{status:404}));
      return Promise.resolve(new Response(method==='HEAD'?null:bytes,{status:200,headers:{etag:'"fixture"','content-length':String(bytes.length)}}));
    }
    return originalFetch(input,options);
  };
  try {
    const page=tutor.page;
    await tutor.context.grantPermissions(['geolocation'],{origin:live.origin});
    await tutor.context.setGeolocation({latitude:0.001,longitude:0,accuracy:5});
    await page.goto(`/tutor/classes/${lesson}`);
    const panel=page.getByRole('form',{name:'Điểm danh buổi học'});
    const image=await sharp({create:{width:128,height:64,channels:3,background:'#718c68'}}).png().toBuffer();
    await panel.getByLabel(/Ảnh minh chứng/).setInputFiles({name:'capture.png',mimeType:'image/png',buffer:image});
    const intent=page.waitForResponse(r=>new URL(r.url()).pathname===`${path}/evidence/upload-intent` && r.request().method()==='POST');
    const first=page.waitForResponse(r=>new URL(r.url()).pathname===`${path}/gps-attempts` && r.request().method()==='POST');
    await panel.getByRole('button',{name:'Bắt đầu chụp & gửi điểm danh'}).click();
    const capture=await (await intent).json(); expect((await first).status()).toBe(200);
    await expect(panel.getByRole('button',{name:'Thử lại GPS (2/3) & chốt'})).toBeVisible();
    const second=page.waitForResponse(r=>new URL(r.url()).pathname===`${path}/gps-attempts` && r.request().method()==='POST');
    await panel.getByRole('button',{name:'Thử lại GPS (2/3) & chốt'}).click(); expect((await second).status()).toBe(200);
    await page.route(url=>url.pathname===path,route=>route.fulfill({status:503,headers:{'X-Request-Id':'ATT-UI-503'},json:{statusCode:503,code:'UNAVAILABLE',message:'Tạm thời chưa thể ghi nhận.',requestId:'ATT-UI-503'}}),{times:1});
    const third=page.waitForResponse(r=>new URL(r.url()).pathname===`${path}/gps-attempts` && r.request().method()==='POST');
    await panel.getByRole('button',{name:'Thử lại GPS (3/3) & chốt'}).click(); expect((await third).status()).toBe(200);
    await expect(panel.getByRole('alert')).toContainText('ATT-UI-503');
    const rawReady=await panel.innerText();
    const retry=page.waitForResponse(r=>new URL(r.url()).pathname===path && r.request().method()==='POST' && r.status()===200);
    await panel.getByRole('button',{name:'Hoàn tất & đóng dấu điểm danh'}).click();
    expect((await (await retry).json()).verificationResult).toBe('review_required');
    const events=(await db.query('SELECT verification_result FROM tnm_private.lesson_attendance_events WHERE lesson_id=$1',[lesson])).rows;
    expect(events).toEqual([{verification_result:'review_required'}]);
    expect((await db.query('SELECT passed FROM tnm_private.lesson_attendance_gps_attempts WHERE capture_id=$1 ORDER BY attempt_number',[capture.captureId])).rows).toEqual([{passed:false},{passed:false},{passed:false}]);
    expect((await booking(made.id)).ledger).toEqual([hold]);
    const rawPanels=[];
    for(const [actor,url] of [[tutor,`/tutor/classes/${lesson}`],[learner,`/learner/classes/${made.id}?lesson=${lesson}`]]) {
      await actor.page.goto(url);
      const region=actor.page.getByRole('region',{name:'Xác nhận hoàn thành và minh chứng'});
      await expect(region.getByText('Điểm danh buổi học',{exact:true})).toBeVisible();
      rawPanels.push(await region.innerText());
    }
    const internalText = [rawReady, ...rawPanels].map(text => text.match(/review_required|gps_unavailable|geofence_review_required|gps_outside|Cờ:/g) || []);
    expect(internalText).toEqual([[], [], []]);
  } finally {globalThis.fetch=originalFetch;}
});
