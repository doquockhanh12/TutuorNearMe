import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { expect } from '@playwright/test';
const sharp=createRequire(new URL('../../../api/package.json',import.meta.url))('sharp');
process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE='1';
const direct=await import('./s2-learner-direct-fixture.mjs');
delete process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE;

test('FLOW-ATT physical receipts, distinct lessons and GPS labels match both desktop views', {timeout:180000}, async()=>{
  const {approve,booking,db,deposit,expectBound,hold,launchedOfferings,learner,live,pathFor,post,total,tutor}=direct;
  const offer=launchedOfferings[0];
  await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES($1,'in_person')",[offer.id]);
  const {rows:[address]}=await db.query("INSERT INTO public.user_addresses(user_id,address_line,latitude,longitude) VALUES($1,'Địa điểm kiểm tra cục bộ',0,0) RETURNING id",[learner.id]);
  const made=await post(learner,'/api/requests',{operationId:randomUUID(),offeringId:offer.id,scheduleSlotIds:[offer.slot],format:'in_person',addressId:address.id,goal:'Kiểm tra điểm danh với quyền vị trí của trình duyệt.'},201);
  await approve(made.id); await deposit(total); await post(learner,pathFor(made.id,'fund'),{operationId:randomUUID()},200);
  const {lessons}=await expectBound(made.id), [first,independent,cancelled]=lessons;
  const objects=new Map(), originalFetch=globalThis.fetch;
  let priorClockSql;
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
  const image=await sharp({create:{width:128,height:64,channels:3,background:'#718c68'}}).png().toBuffer();
  try {
    const page=tutor.page, path=`/api/lessons/${first.id}/attendance`;
    page.setDefaultTimeout(12000);
    await tutor.context.grantPermissions([],{origin:live.origin});
    await tutor.context.setGeolocation({latitude:0,longitude:0,accuracy:5});
    await page.goto(`/tutor/classes/${first.id}`);
    const panel=page.getByRole('form',{name:'Điểm danh buổi học'});
    await panel.getByLabel(/Ảnh minh chứng/).setInputFiles({name:'capture.png',mimeType:'image/png',buffer:image});
    const outageRoute = url => url.pathname === `${path}/evidence/upload-intent`;
    await page.route(outageRoute, route => route.fulfill({status:503,json:{code:'SERVICE_UNAVAILABLE',message:'Tạm thời không thể lưu ảnh.'}}));
    const outage=page.waitForResponse(r=>new URL(r.url()).pathname===`${path}/evidence/upload-intent` && r.status()===503);
    await panel.getByRole('button',{name:'Bắt đầu chụp & gửi điểm danh'}).click();
    await outage;
    await expect(panel.getByRole('alert')).toBeVisible();
    expect(await panel.getByLabel(/Ảnh minh chứng/).evaluate(input=>input.files.length)).toBe(1);
    expect((await db.query('SELECT id FROM tnm_private.lesson_attendance_captures WHERE lesson_id=$1',[first.id])).rows).toEqual([]);
    await page.unroute(outageRoute);
    const intent=page.waitForResponse(r=>new URL(r.url()).pathname===`${path}/evidence/upload-intent` && r.request().method()==='POST');
    const upload=page.waitForResponse(r=>new URL(r.url()).pathname.startsWith(`/api/lessons/${first.id}/evidence/`) && new URL(r.url()).pathname.endsWith('/content') && r.request().method()==='POST');
    const denied=page.waitForResponse(r=>new URL(r.url()).pathname===`${path}/gps-attempts` && r.request().method()==='POST');
    upload.catch(()=>{}); denied.catch(()=>{});
    await panel.getByRole('button',{name:'Bắt đầu chụp & gửi điểm danh'}).click();
    const intentResponse=await intent, captured=await intentResponse.json();
    expect(intentResponse.status(),JSON.stringify(captured)).toBe(201);
    const uploadResponse=await upload;
    expect(uploadResponse.status(),await uploadResponse.text()).toBe(201);
    const deniedResponse = await denied;
    expect(deniedResponse.status()).toBe(403);
    expect(deniedResponse.request().postDataJSON()).toMatchObject({ captureId: captured.captureId, outcome: 'permission_denied' });
    expect((await deniedResponse.json()).code).toBe('LOCATION_PERMISSION_REQUIRED');
    await expect(panel.getByRole('alert')).toBeVisible();
    expect((await db.query('SELECT id FROM tnm_private.lesson_attendance_events WHERE lesson_id=$1',[first.id])).rows).toEqual([]);
    await tutor.context.grantPermissions(['geolocation'], { origin: live.origin });
    const gps=page.waitForResponse(r=>new URL(r.url()).pathname===`${path}/gps-attempts` && r.request().method()==='POST');
    const finalize=page.waitForResponse(r=>new URL(r.url()).pathname===path && r.request().method()==='POST');
    gps.catch(()=>{}); finalize.catch(()=>{});
    const { rows: [{ instant: beforeCheckIn }] } = await db.query('SELECT clock_timestamp() AS instant');
    await panel.getByRole('button',{name:/Thử lại GPS/}).click();
    const measured=await gps, result=await finalize;
    expect(measured.status()).toBe(200); expect(measured.request().postDataJSON()).toMatchObject({captureId:captured.captureId,outcome:'measured',latitude:0,longitude:0,accuracyM:5});
    expect(result.status()).toBe(200); const committed=await result.json(); expect(committed.verificationResult).toBe('verified');
    expect(result.request().postDataJSON()).toMatchObject({captureId:captured.captureId,captureNonce:captured.captureNonce});
    expect(await post(tutor, path, result.request().postDataJSON(), 200)).toEqual(committed);
    const {rows:events}=await db.query('SELECT verification_result,recorded_at FROM tnm_private.lesson_attendance_events WHERE lesson_id=$1',[first.id]);
    expect(events).toHaveLength(1); expect(events[0].verification_result).toBe('verified'); expect(events[0].recorded_at).toBeInstanceOf(Date);
    const { rows: [{ instant: afterCheckIn }] } = await db.query('SELECT clock_timestamp() AS instant');
    expect(events[0].recorded_at.getTime()).toBeGreaterThanOrEqual(beforeCheckIn.getTime());
    expect(events[0].recorded_at.getTime()).toBeLessThanOrEqual(afterCheckIn.getTime());
    expect((await db.query('SELECT passed FROM tnm_private.lesson_attendance_gps_attempts WHERE capture_id=$1',[captured.captureId])).rows).toEqual([{passed:true}]);
    expect((await booking(made.id)).ledger).toEqual([hold]);
    // Advance the isolated attendance database clock to the scheduled end, as in the locked in-person test.
    const {rows:[{sql}]}=await db.query("SELECT pg_get_functiondef('tnm_private.attendance_capture_command(uuid,uuid,text,uuid,uuid,uuid,jsonb)'::regprocedure) AS sql");
    const boundary='clock_timestamp()<l.ends_at', recorded='recorded_at=coalesce(recorded_at,clock_timestamp())', duration='coalesce(c.recorded_at,clock_timestamp())-checkin.recorded_at';
    expect(sql.split(boundary)).toHaveLength(3); expect(sql.split(recorded)).toHaveLength(2); expect(sql.split(duration)).toHaveLength(2);
    const end=new Date(first.ends_at.getTime()+1000).toISOString();
    await db.query(sql.replaceAll(boundary,`TIMESTAMPTZ '${end}'<l.ends_at`)
      .replace(recorded,`recorded_at=coalesce(recorded_at,CASE WHEN c.event_type='check_out' THEN TIMESTAMPTZ '${end}' ELSE clock_timestamp() END)`)
      .replace(duration,`coalesce(c.recorded_at,TIMESTAMPTZ '${end}')-checkin.recorded_at`));
    let out, outReceipt;
    try {
      await page.goto(`/tutor/classes/${first.id}`);
      await panel.getByLabel('Thao tác').selectOption('check_out');
      const photo=await sharp({create:{width:128,height:64,channels:3,background:'#aabbaa'}}).png().toBuffer();
      await panel.getByLabel(/Ảnh minh chứng/).setInputFiles({name:'checkout.png',mimeType:'image/png',buffer:photo});
      const outIntent=page.waitForResponse(r=>new URL(r.url()).pathname===`${path}/evidence/upload-intent` && r.request().method()==='POST');
      const outGps=page.waitForResponse(r=>new URL(r.url()).pathname===`${path}/gps-attempts` && r.request().method()==='POST');
      const outFinal=page.waitForResponse(r=>new URL(r.url()).pathname===path && r.request().method()==='POST');
      await panel.getByRole('button',{name:'Bắt đầu chụp & gửi điểm danh'}).click();
      out=await (await outIntent).json(); const location=await outGps, completion=await outFinal;
      expect(out.captureId).not.toBe(captured.captureId); expect(out.evidenceId).not.toBe(captured.evidenceId);
      expect(location.status()).toBe(200); expect(location.request().postDataJSON()).toMatchObject({captureId:out.captureId,outcome:'measured',latitude:0,longitude:0,accuracyM:5});
      expect(completion.status()).toBe(200); outReceipt=await completion.json(); expect(outReceipt.verificationResult).toBe('verified');
      expect(completion.request().postDataJSON()).toMatchObject({captureId:out.captureId,captureNonce:out.captureNonce});
    } finally { await db.query(sql); }
    const both=(await db.query('SELECT id,lesson_id,capture_id,evidence_id,event_type,verification_result,recorded_at,accuracy_m,distance_m FROM tnm_private.lesson_attendance_events WHERE lesson_id=$1 ORDER BY recorded_at',[first.id])).rows;
    expect(both.map(e=>[e.event_type,e.verification_result])).toEqual([['check_in','verified'],['check_out','verified']]);
    expect(committed).toMatchObject({lessonId:first.id,captureId:captured.captureId,evidenceId:captured.evidenceId,attendanceId:both[0].id,eventType:'check_in',verificationResult:'verified'});
    expect(outReceipt).toMatchObject({lessonId:first.id,captureId:out.captureId,evidenceId:out.evidenceId,attendanceId:both[1].id,eventType:'check_out',verificationResult:'verified'});
    expect(both.map(e=>[e.lesson_id,e.capture_id,e.evidence_id,Number(e.accuracy_m),Number(e.distance_m)])).toEqual([
      [first.id,captured.captureId,captured.evidenceId,5,0],[first.id,out.captureId,out.evidenceId,5,0]]);
    expect(committed.attendanceId).not.toBe(outReceipt.attendanceId);
    expect(both[1].recorded_at.getTime()).toBeGreaterThanOrEqual(first.ends_at.getTime());
    const labels=[];
    for(const [actor,url] of [[tutor,`/tutor/classes/${first.id}`],[learner,`/learner/classes/${made.id}?lesson=${first.id}`]]) {
      await actor.page.goto(url);
      const region=actor.page.getByRole('region',{name:'Xác nhận hoàn thành và minh chứng'});
      await expect(region.getByText(/Check-in.*Đã xác minh/)).toBeVisible();
      await expect(region.getByText(/Check-out.*Đã xác minh/)).toBeVisible();
      const lines=await region.locator('li').filter({hasText:/Check-in|Check-out/}).allTextContents();
      expect(lines).toHaveLength(2);
      for(const line of lines) expect(line).toContain('Khoảng cách 0.0 m');
      labels.push(lines);
    }
    expect(labels[0]).toEqual(labels[1]);
    await learner.page.goto(`/learner/classes/${made.id}?lesson=${first.id}`);
    const learnerPanel=learner.page.getByRole('region',{name:'Xác nhận hoàn thành và minh chứng'});
    await expect(learnerPanel).toContainText('Check-in'); await expect(learnerPanel).toContainText('Đã xác minh');
    await expect(learner.page.getByRole('form',{name:'Điểm danh buổi học'})).toHaveCount(0);
    priorClockSql=(await db.query("SELECT pg_get_functiondef('tnm_private.require_tutor_prior_checkout(uuid,timestamptz,uuid[])'::regprocedure) AS sql")).rows[0].sql;
    expect(priorClockSql).toContain('clock_timestamp()');
    await db.query(priorClockSql.replaceAll('clock_timestamp()',`TIMESTAMPTZ '${new Date(first.ends_at.getTime()+2000).toISOString()}'`));
    await page.goto(`/tutor/classes/${independent.id}`);
    const independentPanel=page.getByRole('form',{name:'Điểm danh buổi học'});
    const independentImage=await sharp({create:{width:128,height:64,channels:3,background:'#4681a0'}}).png().toBuffer();
    await independentPanel.getByLabel(/Ảnh minh chứng/).setInputFiles({name:'independent.png',mimeType:'image/png',buffer:independentImage});
    const independentIntent=page.waitForResponse(r=>new URL(r.url()).pathname===`/api/lessons/${independent.id}/attendance/evidence/upload-intent` && r.request().method()==='POST');
    const independentGps=page.waitForResponse(r=>new URL(r.url()).pathname===`/api/lessons/${independent.id}/attendance/gps-attempts` && r.request().method()==='POST');
    const independentFinal=page.waitForResponse(r=>new URL(r.url()).pathname===`/api/lessons/${independent.id}/attendance` && r.request().method()==='POST');
    independentFinal.catch(()=>{}); independentGps.catch(()=>{});
    await independentPanel.getByRole('button',{name:'Bắt đầu chụp & gửi điểm danh'}).click();
    const independentIntentResponse=await independentIntent, otherCapture=await independentIntentResponse.json();
    expect(independentIntentResponse.status(),JSON.stringify(otherCapture)).toBe(201);
    const otherGps=await independentGps;
    expect(otherGps.status(),await otherGps.text()).toBe(200);
    const otherResponse=await independentFinal;
    expect(otherResponse.status()).toBe(200);
    const otherReceipt=await otherResponse.json();
    expect(otherReceipt).toMatchObject({lessonId:independent.id,captureId:otherCapture.captureId,evidenceId:otherCapture.evidenceId,eventType:'check_in',verificationResult:'verified'});
    expect([committed.attendanceId,outReceipt.attendanceId]).not.toContain(otherReceipt.attendanceId);
    expect((await db.query('SELECT lesson_id,capture_id,evidence_id,event_type FROM tnm_private.lesson_attendance_events WHERE id=$1',[otherReceipt.attendanceId])).rows)
      .toEqual([{lesson_id:independent.id,capture_id:otherCapture.captureId,evidence_id:otherCapture.evidenceId,event_type:'check_in'}]);
    expect((await db.query('SELECT id FROM tnm_private.lesson_attendance_events WHERE lesson_id=$1 ORDER BY recorded_at',[first.id])).rows.map(row=>row.id)).toEqual([committed.attendanceId,outReceipt.attendanceId]);
    await db.query(priorClockSql); priorClockSql=undefined;
    await db.query('BEGIN');
    try { await db.query('SET LOCAL session_replication_role=replica'); await db.query("UPDATE public.lessons SET status='cancelled' WHERE id=$1",[cancelled.id]); await db.query('COMMIT'); }
    catch(error){await db.query('ROLLBACK');throw error;}
    await page.goto(`/tutor/classes/${cancelled.id}`);
    await expect(page.getByRole('form',{name:'Điểm danh buổi học'})).toHaveCount(0);
    expect((await db.query('SELECT id FROM tnm_private.lesson_attendance_events WHERE lesson_id=$1',[cancelled.id])).rows).toEqual([]);
  } finally {if(priorClockSql) await db.query(priorClockSql); globalThis.fetch=originalFetch;}
});
