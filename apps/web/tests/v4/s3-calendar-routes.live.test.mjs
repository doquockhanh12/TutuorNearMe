import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE='1';
const fixture=await import('./s2-learner-direct-fixture.mjs');

test('WEB-034 WEB-057 WEB-065 WEB-066 signed desktop calendar routes and guards', {timeout:120000}, async()=>{
  const {approve,create,deposit,expectBound,launchedOfferings,learner,live,pathFor,post,total,tutor}=fixture;
  const requestId=await create(launchedOfferings[0],'Kiểm tra các đường dẫn lịch học chính thức.');
  await approve(requestId); await deposit(total);
  await post(learner,pathFor(requestId,'fund'),{operationId:randomUUID()},200);
  const {lessons}=await expectBound(requestId);
  const browser=tutor.context.browser();
  const guest=await browser.newContext({baseURL:live.origin,viewport:{width:1440,height:900}});
  const guestPage=await guest.newPage();
  try {
    // Keep this route matrix independent of notification stream quotas and dispute fixtures.
    for (const actor of [learner,tutor]) {
      await actor.page.route('**/api/auth/realtime',route=>route.fulfill({status:204}));
      await actor.page.route('**/api/lessons/*/no-show',route=>route.fulfill({json:{lessonId:new URL(route.request().url()).pathname.split('/')[3],decisions:[],appeals:[]}}));
    }
    const routes=[['/learner/schedule','learner','/learner/schedule'],['/tutor/lessons','tutor','/tutor/timetable'],['/tutor/schedule','tutor','/tutor/timetable'],['/tutor/timetable','tutor','/tutor/timetable']];
    for (const [path,role] of routes) {
      await guestPage.goto(path);
      await expect(guestPage).toHaveURL(url=>url.pathname==='/login' && url.searchParams.get('redirect')===path);
      const denied=role==='learner'?tutor.page:learner.page;
      await denied.goto(path);
      await expect(denied).toHaveURL(url=>url.pathname===(role==='learner'?'/tutor/dashboard':'/learner/search'));
    }
    for (const width of [1440,1024]) for(const [path,role,target] of routes) {
      const actor=role==='learner'?learner:tutor,page=actor.page;
      const errors=[],pageErrors=[],reads=[],failures=[];
      const consoleListener=message=>{if(message.type()==='error')errors.push({text:message.text(),url:message.location().url});};
      const exception=error=>pageErrors.push(error.message);
      const responseListener=response=>{const u=new URL(response.url());if(u.pathname==='/api/lessons'&&response.request().method()==='GET')reads.push(response.status());if(response.status()>=400)failures.push({path:u.pathname,status:response.status()});};
      page.on('console',consoleListener);page.on('pageerror',exception);page.on('response',responseListener);
      try {
        await page.setViewportSize({width,height:900});
        await page.clock.setFixedTime(lessons[0].starts_at);
        await page.goto(path); await expect(page).toHaveURL(new RegExp(target+'$'));
        await expect(page.getByRole('main')).toBeVisible();
        await expect.poll(()=>reads.includes(200)).toBe(true);
        const event=page.locator('.weekly-timeline').getByRole('button',{name:new RegExp(lessons[0].starts_at.toISOString().slice(0,10))});
        await expect(event).toHaveCount(1);
        await event.click();
        const dialog=page.getByRole('dialog');
        const link=dialog.getByRole('link',{name:/Mở chi tiết lớp học/});
        await expect(link).toHaveAttribute('href',role === 'learner' ? `/learner/classes/${requestId}?lesson=${lessons[0].id}&source=request` : `/tutor/classes/${lessons[0].id}`);
        await dialog.getByRole('button',{name:/Đóng/}).click();
        await page.reload(); await expect(page).toHaveURL(new RegExp(target+'$'));
        await expect(event).toHaveCount(1);
        expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        expect(pageErrors).toEqual([]);
        expect({path,width,errors:errors.filter(item=>!item.url || item.url.startsWith(live.origin)),failures}).toEqual({path,width,errors:[],failures:[]});
      } finally {page.off('console',consoleListener);page.off('pageerror',exception);page.off('response',responseListener);}
    }
  } finally {await guest.close();}
});
