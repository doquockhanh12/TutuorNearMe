import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { seedAccount, signIn } from './s2-live/marketplace-fixture.mjs';
import { approve, booking, create, db, deposit, expectBound, launchedOfferings, learner, live, pathFor, post, requestData, tutor } from './s2-learner-direct-fixture.mjs';

test('DV-07 learner conflict only in week four rejects the second tutor without partial bind', { timeout: 120000 }, async () => {
  const original = await create(launchedOfferings[0], 'Lịch học viên đã chốt với gia sư đầu tiên.');
  await approve(original);
  await deposit(1440000);
  await post(learner,pathFor(original,'fund'),{operationId:randomUUID()},200);
  await expectBound(original);
  const originalRows=(await db.query('SELECT id,confirmed_schedule_slot_id FROM public.lessons WHERE request_id=$1 ORDER BY starts_at DESC',[original])).rows;
  // Establish a coherent future historical snapshot only in the disposable test DB.
  await db.query('BEGIN');
  try {
    await db.query('SET LOCAL session_replication_role = replica');
    for (const row of originalRows) {
      await db.query("UPDATE public.confirmed_schedule_slots SET starts_at=starts_at+interval '21 days',ends_at=ends_at+interval '21 days' WHERE id=$1",[row.confirmed_schedule_slot_id]);
      await db.query("UPDATE public.lessons SET starts_at=starts_at+interval '21 days',ends_at=ends_at+interval '21 days' WHERE id=$1",[row.id]);
    }
    await db.query("UPDATE tnm_private.lesson_completion_windows SET opens_at=opens_at+interval '21 days',deadline_at=deadline_at+interval '21 days' WHERE request_id=$1",[original]);
    await db.query('COMMIT');
  } catch (error) { await db.query('ROLLBACK'); throw error; }
  const before = await booking(original);
  const browser=tutor.context.browser();
  const context=await browser.newContext({baseURL:live.origin,viewport:{width:1440,height:900},serviceWorkers:'block'});
  try {
    await context.route('**/*',route=>new URL(route.request().url()).origin===live.origin?route.continue():route.abort());
    const page=await context.newPage();
    const other=await seedAccount(db,'tutor','Gia sư tổng hợp không có lịch', 667);
    await db.query('INSERT INTO tnm_private.wallet_sandbox_users(user_id) VALUES($1)',[other.id]);
    const actor={...other,page,headers:await signIn(page,other,'tutor','/tutor/requests')};
    const offering=randomUUID(), slot=randomUUID();
    await db.query('BEGIN');
    try {
      await db.query(`INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,description,session_minutes,status)
        SELECT $1,$2,discipline_id,'Lớp tổng hợp gia sư thứ hai',description,session_minutes,'active' FROM public.tutor_offerings WHERE id=$3`,[offering,other.tutorId,launchedOfferings[0].id]);
      await db.query('INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES($1,180000)',[offering]);
      await db.query('INSERT INTO public.tutor_offering_education_levels(offering_id,education_level_id) SELECT $1,education_level_id FROM public.tutor_offering_education_levels WHERE offering_id=$2',[offering,launchedOfferings[0].id]);
      await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES($1,'online')",[offering]);
      await db.query(`INSERT INTO tnm_private.offering_schedule_proposals(id,offering_id,weekday,starts_local,timezone,revision)
        SELECT $1,$2,weekday,starts_local,timezone,1 FROM tnm_private.offering_schedule_proposals WHERE id=$3`,[slot,offering,launchedOfferings[0].slot]);
      await db.query('COMMIT');
    } catch (error) { await db.query('ROLLBACK'); throw error; }
    const candidate=await create({id:offering,slot},'Kiểm tra trùng lịch của học viên trong tuần thứ tư.');
    await post(actor,pathFor(candidate,'accept'),{operationId:randomUUID()},200);
    const proposals=(await db.query("SELECT starts_at,ends_at FROM public.request_schedule_slots WHERE request_id=$1 ORDER BY starts_at",[candidate])).rows;
    expect(proposals).toHaveLength(4);
    expect(proposals.map(s=>before.lessons.some(l=>s.starts_at<l.ends_at && l.starts_at<s.ends_at))).toEqual([false,false,false,true]);
    expect((await db.query("SELECT count(*)::int AS n FROM public.confirmed_schedule_slots WHERE tutor_id=$1 AND status='confirmed'",[other.tutorId])).rows[0].n).toBe(0);
    await post(learner,pathFor(candidate,'fund'),{operationId:randomUUID()},200);
    await expect.poll(async()=>(await requestData(candidate)).status,{timeout:30000}).toBe('schedule_conflict');
    const rejected=await booking(candidate);
    expect(rejected.lessons).toEqual([]);
    expect(rejected.reservations).toEqual([{amount:'720000',sessions:4,status:'refunded'}]);
    const entry=type=>({type,status:'posted',currency:'VND',entries:['-720000','720000']});
    expect(rejected.ledger).toEqual([entry('escrow_hold'),entry('refund')]);
    expect((await db.query('SELECT id FROM public.confirmed_schedule_slots WHERE request_id=$1',[candidate])).rows).toEqual([]);
    expect((await db.query('SELECT lesson_id FROM tnm_private.request_tuition_allocations WHERE request_id=$1',[candidate])).rows).toEqual([]);
    expect(await booking(original)).toEqual(before);
    expect((await db.query('SELECT tutor_id FROM public.tutoring_requests WHERE id=$1',[candidate])).rows).toEqual([{tutor_id:other.tutorId}]);
  } finally { await context.close(); }
});
