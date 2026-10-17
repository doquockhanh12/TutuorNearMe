import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { account, api, auditRoutes, browserLogin, fixtures, realLogin, saveEvidence } from './local-api-helpers.js';

test.afterAll(saveEvidence);

test('real Tutor income equals completed fee snapshots and stays separate from available wallet', async ({ page }) => {
  const { accounts, runtime } = await fixtures();
  const user=account(accounts,'tutor06@example.test');
  const before=(await runtime.query('SELECT id,status FROM public.ledger_transactions ORDER BY id')).rows;
  const expected=(await runtime.query(`SELECT coalesce(sum(fee_per_session_minor),0)::text AS total,count(*)::int AS count
    FROM public.lessons WHERE tutor_id=$1 AND status='completed'
      AND date_trunc('month',starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh')=date_trunc('month',now() AT TIME ZONE 'Asia/Ho_Chi_Minh')`,[user.tutorId])).rows[0];
  const total=new Intl.NumberFormat('vi-VN').format(BigInt(expected.total));
  await browserLogin(page,user,'/tutor/dashboard');
  await expect(page.locator('#tutor-income .tutor-stitch-kpi-card__value')).toHaveText(`${total}đ`);
  await auditRoutes(page,'tutor',['/tutor/dashboard','/tutor/wallet','/tutor/income']);
  await expect(page.locator('.income-summary__total strong')).toHaveText(`${total}đ`);
  await expect(page.getByRole('heading',{name:'Số buổi đã hoàn tất',exact:true}).locator('..').locator('strong')).toHaveText(String(expected.count));
  expect((await api(page.request,null,'GET','wallet/me')).body.data.find(row=>row.account_type==='user_available').balance_minor).toBe('30000000');
  await page.reload();
  await expect(page.locator('.income-summary__total strong')).toHaveText(`${total}đ`);
  expect((await runtime.query('SELECT id,status FROM public.ledger_transactions ORDER BY id')).rows).toEqual(before);
});

test('real fixed invitation, private notes and elapsed lesson completion preserve ledger', async ({ request }) => {
  // Wait for the approved 15-minute minimum using actual DB time. Never rewrite confirmed schedules.
  test.setTimeout(22 * 60_000);
  const { ctx, accounts, runtime } = await fixtures();
  const tutor = await realLogin(ctx, account(accounts, 'tutor06@example.test'));
  const learner = await realLogin(ctx, account(accounts, 'learner01@example.test'));
  const outsider = await realLogin(ctx, account(accounts, 'tutor05@example.test'));
  const catalog = (await runtime.query(`SELECT o.discipline_id, array_agg(e.education_level_id) FILTER (WHERE e.education_level_id IS NOT NULL) AS levels
    FROM public.tutor_offerings o LEFT JOIN public.tutor_offering_education_levels e ON e.offering_id=o.id
    WHERE o.tutor_id=$1 AND o.status='active' GROUP BY o.id ORDER BY o.id LIMIT 1`, [tutor.tutorId])).rows[0];
  expect(catalog).toBeTruthy();
  const fundingBefore = (await runtime.query('SELECT id,status FROM public.ledger_transactions ORDER BY id')).rows;
  const input = { operationId: randomUUID(), disciplineId: catalog.discipline_id, educationLevelIds: catalog.levels || [],
    title: `LOCAL REALTIME 15 MIN ${randomUUID()}`, feePerSessionMinor:'100000', sessionMinutes:15, formats:['online'], status:'draft' };
  const created = (await api(request,tutor,'POST','tutors/me/offerings',input,201)).body;
  expect((await api(request,tutor,'POST','tutors/me/offerings',input,201)).body).toEqual(created);
  const offeringId = created.id, editedTitle = `${input.title} EDITED`;
  await api(request,tutor,'PATCH',`tutors/me/offerings/${offeringId}`,{title:editedTitle,sessionMinutes:15},200);
  await api(request,outsider,'GET',`tutors/me/offerings/${offeringId}`,undefined,404);
  const detail = (await api(request,tutor,'GET',`tutors/me/offerings/${offeringId}`)).body;
  expect(detail.title).toBe(editedTitle); expect(detail.feePerSessionMinor).toBe('100000');
  await api(request,tutor,'PATCH',`tutors/me/offerings/${offeringId}`,{feePerSessionMinor:'1'},400);
  await api(request,tutor,'POST',`tutors/me/offerings/${offeringId}/publish`,{},200);
  const dbNow = (await runtime.query('SELECT clock_timestamp() AS now')).rows[0].now;
  const startsAt = new Date(Math.ceil((dbNow.getTime()+90_000)/60_000)*60_000).toISOString();
  const endsAt = new Date(new Date(startsAt).getTime()+15*60_000).toISOString();
  const from=startsAt,to=new Date(new Date(endsAt).getTime()+60_000).toISOString();
  const availability=(await api(request,tutor,'GET',`tutors/me/availability?from=${from}&to=${to}`)).body;
  expect(availability.slots.filter(row=>row.status==='available')).toEqual([]);
  const saved=(await api(request,tutor,'PUT','tutors/me/availability',{from,to,expectedRevision:availability.availability_revision,slots:[{startsAt,endsAt}]})).body;
  const slot=saved.slots.find(row=>row.status==='available' && row.starts_at===startsAt); expect(slot).toBeTruthy();
  const conversation=(await api(request,learner,'POST','conversations',{operationId:randomUUID(),counterpartyUserId:tutor.userId},201)).body;
  const invitationInput={operationId:randomUUID(),offeringId,availabilitySlotIds:[slot.id],format:'online'};
  const invitation=(await api(request,tutor,'POST',`conversations/${conversation.id}/invitations`,invitationInput,201)).body;
  expect((await api(request,tutor,'POST',`conversations/${conversation.id}/invitations`,invitationInput,201)).body).toEqual(invitation);
  expect(invitation.feePerSessionMinor).toBe('100000');
  const transcript=(await api(request,learner,'GET',`conversations/${conversation.id}/messages?limit=50`)).body.data;
  expect(transcript.find(row=>row.id===invitation.messageId).invitation.id).toBe(invitation.offerId);
  await api(request,learner,'POST',`commercial-offers/${invitation.offerId}/accept`,{},200);
  const lesson=(await runtime.query(`SELECT l.id,l.status,l.starts_at,l.ends_at,l.fee_per_session_minor::text AS fee FROM public.lessons l
    JOIN public.tutoring_requests r ON r.id=l.request_id WHERE r.commercial_offer_id=$1`,[invitation.offerId])).rows[0];
  expect(lesson).toBeTruthy();expect(lesson.starts_at.toISOString()).toBe(startsAt);expect(lesson.ends_at.toISOString()).toBe(endsAt);expect(lesson.fee).toBe('100000');
  expect((await runtime.query('SELECT status FROM public.tutor_availability_slots WHERE id=$1',[slot.id])).rows[0].status).toBe('invalidated');
  const note=(await api(request,tutor,'GET',`lessons/${lesson.id}/notes`)).body, privateNote=`PRIVATE SYNTHETIC NOTE ${randomUUID()}`;
  const noteInput={operationId:randomUUID(),privateNote,expectedRevision:note.revision};
  const revision=(await api(request,tutor,'PATCH',`lessons/${lesson.id}/notes`,noteInput)).body;
  expect((await api(request,tutor,'PATCH',`lessons/${lesson.id}/notes`,noteInput)).body).toEqual(revision);
  await api(request,outsider,'GET',`lessons/${lesson.id}/notes`,undefined,404);
  await api(request,learner,'GET',`lessons/${lesson.id}/notes`,undefined,403);
  expect(JSON.stringify((await api(request,learner,'GET',`lessons/${lesson.id}`)).body)).not.toContain(privateNote);
  const readNote=(await api(request,tutor,'GET',`lessons/${lesson.id}/notes`)).body;
  expect(readNote.privateNote).toBe(privateNote);expect(BigInt(readNote.revision)).toBe(BigInt(note.revision)+1n);
  await api(request,tutor,'PATCH',`lessons/${lesson.id}/notes`,{...noteInput,operationId:randomUUID()},409);
  await api(request,tutor,'POST',`lessons/${lesson.id}/complete`,{operationId:randomUUID()},409);
  expect((await runtime.query('SELECT status FROM public.lessons WHERE id=$1',[lesson.id])).rows[0].status).toBe('scheduled');
  console.log(`Awaiting actual local lesson ends_at ${endsAt}; no clock or confirmed schedule mutation.`);
  while(Date.now()<new Date(endsAt).getTime()+1000) await new Promise(resolve=>setTimeout(resolve,Math.min(15_000,new Date(endsAt).getTime()+1000-Date.now())));
  const completionInput={operationId:randomUUID()};
  const completed=(await api(request,tutor,'POST',`lessons/${lesson.id}/complete`,completionInput)).body;
  expect(completed.status).toBe('completed');expect(completed.feePerSessionMinor).toBe('100000');
  expect((await api(request,tutor,'POST',`lessons/${lesson.id}/complete`,completionInput)).body).toEqual(completed);
  const parallel=await Promise.all([0,1].map(()=>api(request,tutor,'POST',`lessons/${lesson.id}/complete`,{operationId:randomUUID()})));
  expect(parallel.every(row=>row.body.completedAt===completed.completedAt)).toBe(true);
  const after=(await runtime.query('SELECT status,starts_at,ends_at,fee_per_session_minor::text AS fee,completed_at FROM public.lessons WHERE id=$1',[lesson.id])).rows[0];
  expect(after.status).toBe('completed');expect(after.starts_at).toEqual(lesson.starts_at);expect(after.ends_at).toEqual(lesson.ends_at);expect(after.fee).toBe(lesson.fee);
  expect((await runtime.query('SELECT id,status FROM public.ledger_transactions ORDER BY id')).rows).toEqual(fundingBefore);
  await api(request,tutor,'POST',`tutors/me/offerings/${offeringId}/archive`,{},200);
  expect((await api(request,tutor,'GET',`tutors/me/offerings/${offeringId}`)).body.status).toBe('archived');
});

test('real browser private notes persist without disclosure to Learner', async ({ page, request }) => {
  const { ctx, accounts, runtime, admin } = await fixtures();
  const user=account(accounts,'tutor06@example.test');
  const learnerAccount=account(accounts,'learner01@example.test');
  const lesson=(await runtime.query(`SELECT l.id,l.starts_at,l.ends_at FROM public.lessons l JOIN public.tutoring_requests r ON r.id=l.request_id JOIN public.tutor_offerings o ON o.id=r.offering_id
    WHERE l.tutor_id=$1 AND r.learner_id=$2 AND o.title LIKE 'LOCAL REALTIME 15 MIN %'
      AND l.status='completed' AND l.starts_at>now()-interval '30 days'
      AND EXTRACT(HOUR FROM l.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh')>=6
      AND (l.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date=(l.ends_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
    ORDER BY l.created_at DESC LIMIT 1`,[user.tutorId,learnerAccount.userId])).rows[0];
  expect(lesson).toBeTruthy();
  const note=`BROWSER PRIVATE NOTE ${randomUUID()}`;
  await browserLogin(page,user,'/tutor/timetable');
  const day=lesson.starts_at.toLocaleDateString('en-CA',{timeZone:'Asia/Ho_Chi_Minh'});
  const time=value=>value.toLocaleTimeString('en-GB',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit'});
  const interval=`${time(lesson.starts_at)}–${time(lesson.ends_at)}`;
  const open=async()=>{
    const offset=await page.evaluate(target=>{
      const monday=value=>{const date=new Date(value);date.setHours(0,0,0,0);date.setDate(date.getDate()-(date.getDay()+6)%7);return date.getTime();};
      return Math.round((monday(`${target}T12:00:00`)-monday(new Date()))/(7*86400000));
    },day);
    for(let week=0;week<Math.abs(offset);week++) await page.getByRole('button',{name:offset<0?'Tuần trước':'Tuần sau',exact:true}).click();
    await page.locator(`.weekly-timeline-block.lesson button[aria-label*="${day}"][aria-label$="${interval}"]`).click();
    await expect(page.getByRole('dialog',{name:'Chi tiết lớp học'})).toBeVisible();
    await expect(page.getByRole('button',{name:'Lưu ghi chú',exact:true})).toBeEnabled();
  };
  await open();
  await page.getByLabel('Ghi chú cho lớp học').fill(note);
  const saved=page.waitForResponse(row=>row.url().endsWith(`/api/lessons/${lesson.id}/notes`) && row.request().method()==='PATCH');
  await page.getByRole('button',{name:'Lưu ghi chú',exact:true}).click();
  expect((await saved).status()).toBe(200);
  expect((await admin.query('SELECT tutor_notes FROM public.lesson_learning_records WHERE lesson_id=$1',[lesson.id])).rows[0].tutor_notes).toBe(note);
  await page.reload();await open();
  await expect(page.getByLabel('Ghi chú cho lớp học')).toHaveValue(note);
  const learner=await realLogin(ctx,learnerAccount);
  expect(JSON.stringify((await api(request,learner,'GET',`lessons/${lesson.id}`)).body)).not.toContain(note);
  await api(request,learner,'GET',`lessons/${lesson.id}/notes`,undefined,403);
});


test('real pending request cancellation and rejection keep original availability and ledger', async ({ request }) => {
  const {ctx,accounts,runtime}=await fixtures();
  const learner=await realLogin(ctx,account(accounts,'learner05@example.test'));
  const other=await realLogin(ctx,account(accounts,'learner04@example.test'));
  const tutor=await realLogin(ctx,account(accounts,'tutor04@example.test'));
  const offering=(await runtime.query("SELECT id FROM public.tutor_offerings WHERE tutor_id=$1 AND status='active' AND session_minutes<=120 ORDER BY id LIMIT 1",[tutor.tutorId])).rows[0];
  expect(offering).toBeTruthy();
  const start=(await runtime.query("SELECT greatest(now()+interval '300 days',coalesce((SELECT max(ends_at)+interval '2 days' FROM public.tutor_availability_slots),now()),coalesce((SELECT max(ends_at)+interval '2 days' FROM public.lessons),now())) AS starts_at")).rows[0].starts_at;
  const from=start.toISOString(),end=new Date(start.getTime()+120*60_000).toISOString(),to=new Date(start.getTime()+121*60_000).toISOString();
  const current=(await api(request,tutor,'GET',`tutors/me/availability?from=${from}&to=${to}`)).body;
  const published=(await api(request,tutor,'PUT','tutors/me/availability',{from,to,expectedRevision:current.availability_revision,slots:[{startsAt:from,endsAt:end}]})).body;
  const slot=published.slots.find(row=>row.status==='available' && row.starts_at===from);expect(slot).toBeTruthy();
  const before=(await runtime.query('SELECT id,status FROM public.ledger_transactions ORDER BY id')).rows;
  const create=async()=>{
    const input={operationId:randomUUID(),offeringId:offering.id,availabilitySlotIds:[slot.id],format:'online'};
    const row=(await api(request,learner,'POST','requests',input,201)).body;
    expect((await api(request,learner,'POST','requests',input,201)).body).toEqual(row);
    return row;
  };
  const cancelled=await create();
  await api(request,other,'GET',`requests/${cancelled.id}`,undefined,404);
  expect((await runtime.query('SELECT status FROM public.tutoring_requests WHERE id=$1',[cancelled.id])).rows[0].status).toBe('pending');
  await api(request,learner,'POST',`requests/${cancelled.id}/cancel`,{},200);
  expect((await runtime.query('SELECT status FROM public.tutoring_requests WHERE id=$1',[cancelled.id])).rows[0].status).toBe('cancelled');
  const rejected=await create();
  await api(request,tutor,'POST',`requests/${rejected.id}/reject`,{},200);
  expect((await runtime.query('SELECT status FROM public.tutoring_requests WHERE id=$1',[rejected.id])).rows[0].status).toBe('rejected');
  expect((await runtime.query('SELECT id,status,starts_at,ends_at FROM public.tutor_availability_slots WHERE id=$1',[slot.id])).rows[0]).toEqual({id:slot.id,status:'available',starts_at:start,ends_at:new Date(end)});
  expect((await runtime.query('SELECT id FROM public.lessons WHERE request_id=ANY($1::uuid[])',[[cancelled.id,rejected.id]])).rowCount).toBe(0);
  expect((await runtime.query('SELECT id,status FROM public.ledger_transactions ORDER BY id')).rows).toEqual(before);
});


test('real Tutor read contracts return owner IDs, decimal fees and paginated records',async({request})=>{
  const {ctx,accounts}=await fixtures();
  const tutor=await realLogin(ctx,account(accounts,'tutor05@example.test'));
  const profile=(await api(request,tutor,'GET','tutors/me/profile')).body;
  expect(profile.id).toBe(tutor.tutorId);expect(profile.user_id).toBe(tutor.userId);
  expect(profile.user_addresses===null||typeof profile.user_addresses==='object'&&!Array.isArray(profile.user_addresses)).toBe(true);
  const offerings=(await api(request,tutor,'GET','tutors/me/offerings?limit=50')).body;
  expect(Array.isArray(offerings.data)).toBe(true);expect(offerings.meta).toBeTruthy();
  expect(offerings.data.length).toBeGreaterThan(0);
  for(const row of offerings.data){expect(row.feePerSessionMinor).toMatch(/^\d+$/);expect(row.session_minutes).toBeGreaterThanOrEqual(15);}
  const requests=(await api(request,tutor,'GET','requests?limit=50')).body;
  expect(requests.data.every(row=>row.tutor_id===tutor.tutorId)).toBe(true);expect(requests.meta).toBeTruthy();
  const classes=(await api(request,tutor,'GET','classes?limit=50')).body;
  expect(classes.meta).toBeTruthy();expect(classes.data.length).toBeGreaterThan(0);
  const detail=(await api(request,tutor,'GET',`classes/${classes.data[0].id}`)).body;
  expect(detail.id).toBe(classes.data[0].id);expect(detail.feePerSessionMinor).toMatch(/^\d+$/);
  const lessons=(await api(request,tutor,'GET','lessons?limit=50')).body;
  expect(lessons.meta).toBeTruthy();expect(lessons.data.every(row=>row.tutor_id===tutor.tutorId)).toBe(true);
  for(const row of lessons.data){expect(row.fee_per_session_minor).toMatch(/^\d+$/);expect(row).not.toHaveProperty('privateNote');expect(row).not.toHaveProperty('tutor_notes');}
  const wallet=(await api(request,tutor,'GET','wallet/me')).body;
  expect(wallet.data[0].balance_minor).toBe('30000000');
  const transactions=(await api(request,tutor,'GET','wallet/me/transactions?limit=50')).body;
  expect(transactions.meta).toBeTruthy();expect(transactions.data.length).toBeGreaterThan(0);
  for(const row of transactions.data)expect(row.amount_minor).toMatch(/^-?\d+$/);
});
