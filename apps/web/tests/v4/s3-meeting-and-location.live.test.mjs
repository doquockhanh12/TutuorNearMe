import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { seedAccount, signIn } from './s2-live/marketplace-fixture.mjs';
import { approve, create, db, deposit, expectBound, launchedOfferings, learner, live, pathFor, post, total, tutor } from './s2-learner-direct-fixture.mjs';

test('LES-05 native learner meeting and private in-person location on desktop', { timeout: 120_000 }, async () => {
  const id = await create(launchedOfferings[0], 'Kiểm tra phòng học và địa điểm theo từng buổi.');
  await approve(id); await deposit(total);
  await post(learner, pathFor(id, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(id);
  const [online, inPerson, cancelled] = lessons, room = 'https://room.example.test/learner', address = 'Địa chỉ kiểm thử riêng 27';
  // Isolated fixture snapshots, not production schedule modifications.
  await db.query('BEGIN');
  try {
    await db.query('SET LOCAL session_replication_role=replica');
    await db.query("UPDATE public.lessons SET format='in_person',address_snapshot=$2,latitude=10.77,longitude=106.69,meeting_url=NULL WHERE id=$1", [inPerson.id, address]);
    await db.query("UPDATE public.lessons SET status='cancelled' WHERE id=$1", [cancelled.id]);
    await db.query('COMMIT');
  } catch (error) { await db.query('ROLLBACK'); throw error; }
  const browser=tutor.context.browser(), other=await browser.newContext({baseURL:live.origin});
  await other.route('**/*',route=>new URL(route.request().url()).origin===live.origin?route.continue():route.abort());
  try {
    const otherPage=await other.newPage(), account=await seedAccount(db,'learner','Học viên ngoài lớp địa điểm',682);
    const headers=await signIn(otherPage,account,'learner','/requests');
    const token=await (await tutor.page.request.get('/api/auth/csrf/session',{headers:tutor.headers})).json();
    const patch=(lesson,payload)=>tutor.page.request.patch(`/api/lessons/${lesson.id}/meeting-url`,{
      headers:{...tutor.headers,Origin:live.origin,'X-CSRF-Token':token.csrfToken},data:payload});
    expect((await patch(online,{operationId:randomUUID(),meetingUrl:room})).status()).toBe(200);
    const rejected=await patch(cancelled,{operationId:randomUUID(),meetingUrl:'https://room.example.test/cancelled'});
    expect([400,409]).toContain(rejected.status());
    const stored=await db.query('SELECT meeting_url FROM public.lessons WHERE id=$1',[cancelled.id]);
    expect(stored.rows[0].meeting_url).toBeNull();
    for (const actor of [learner,tutor]) {
      const result=await actor.page.request.get(`/api/lessons/${inPerson.id}`,{headers:actor.headers});
      expect(result.status()).toBe(200); expect((await result.json()).address_snapshot).toBe(address);
    }
    for (const lesson of [online,inPerson]) {
      const response=await otherPage.request.get(`/api/lessons/${lesson.id}`,{headers});
      expect([403,404]).toContain(response.status());
      expect(await response.text()).not.toContain(address); expect(await response.text()).not.toContain(room);
    }
    const learnerOnline=await learner.page.request.get(`/api/lessons/${online.id}`,{headers:learner.headers});
    expect(learnerOnline.status()).toBe(200); expect((await learnerOnline.json()).meeting_url).toBe(room);
    const cancelledRead=await learner.page.request.get(`/api/lessons/${cancelled.id}`,{headers:learner.headers});
    expect((await cancelledRead.json()).meeting_url).toBeNull();
    console.log('LES05_API: scoped address and room; cancelled mutation rejected');
    const page=learner.page;
    await page.goto(`/learner/classes/${id}?lesson=${online.id}`);
    const detailRoom=page.getByRole('link',{name:room,exact:true});
    await expect(detailRoom).toHaveAttribute('href',room);
    await page.clock.setFixedTime(online.starts_at); await page.goto('/learner/schedule');
    const event=page.locator('.weekly-timeline').getByRole('button',{name:new RegExp(online.starts_at.toISOString().slice(0,10))});
    await expect(event).toHaveCount(1); await event.click();
    const dialog=page.getByRole('dialog');
    await expect(dialog.getByRole('link',{name:'Mở chi tiết lớp học'})).toHaveAttribute('href',`/learner/classes/${id}?lesson=${online.id}&source=request`);
    const join=dialog.getByRole('button',{name:'Vào phòng học trực tuyến (Google Meet)'});
    if(await join.isDisabled()) console.log('LES05_BASELINE: learner schedule join disabled despite authorized room');
    await expect(join).toBeEnabled();
    await join.click();
    await expect(dialog.getByRole('link',{name:'Mở đường dẫn phòng học do gia sư cung cấp'})).toHaveAttribute('href',room);
  } finally { await other.close(); }
});
