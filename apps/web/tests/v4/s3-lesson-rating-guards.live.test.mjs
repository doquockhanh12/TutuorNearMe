import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { seedAccount, signIn } from './s2-live/marketplace-fixture.mjs';
process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE='1';
const fixture=await import('./s2-learner-direct-fixture.mjs');
delete process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE;

test('API-263 signed Learner rating enforces role, scope, DTO and replay', {timeout:120000}, async()=>{
  const {approve,booking,create,db,deposit,expectBound,launchedOfferings,learner,live,pathFor,post,total,tutor}=fixture;
  const id=await create(launchedOfferings[0],'Đánh giá thử nghiệm một buổi học.');
  await approve(id);await deposit(total);await post(learner,pathFor(id,'fund'),{operationId:randomUUID()},200);
  const {lessons}=await expectBound(id), lesson=lessons[0], path=`/api/lessons/${lesson.id}/review`;
  const before=await booking(id);
  const browser=tutor.context.browser(), guest=await browser.newContext({baseURL:live.origin}), other=await browser.newContext({baseURL:live.origin});
  const csrf=async actor=>(await (await actor.page.request.get('/api/auth/csrf/session',{headers:actor.headers})).json()).csrfToken;
  const send=(actor,data,token)=>actor.page.request.post(path,{headers:{...actor.headers,Origin:live.origin,...(token?{'X-CSRF-Token':token}:{})},data});
  const valid={operationId:randomUUID(),rating:8,comment:'Buổi học tổng hợp rõ ràng và dễ hiểu.'};
  try {
    await other.route('**/*',route=>new URL(route.request().url()).origin===live.origin?route.continue():route.abort());
    const page=await other.newPage(), account=await seedAccount(db,'learner','Học viên ngoài phạm vi đánh giá',667);
    const outsider={page,headers:await signIn(page,account,'learner','/requests')};
    expect((await guest.request.post(path,{data:valid})).status()).toBe(401);
    expect((await send(learner,valid)).status()).toBe(403);
    expect((await send(tutor,valid,await csrf(tutor))).status()).toBe(403);
    expect([403,404]).toContain((await send(outsider,valid,await csrf(outsider))).status());
    const token=await csrf(learner);
    for(const invalid of [{operationId:randomUUID()},{...valid,rating:0},{...valid,rating:11},{...valid,rating:'8'}, {...valid,unexpected:true}]) {
      const result=await send(learner,invalid,token);expect(result.status()).toBe(400);
      expect(await result.json()).toMatchObject({statusCode:400,code:expect.any(String),requestId:expect.any(String)});
    }
    expect((await send(learner,valid,token)).status()).toBe(409);
    expect((await db.query('SELECT id FROM public.lesson_reviews WHERE lesson_id=$1',[lesson.id])).rows).toEqual([]);
    // Freeze only the confirmation function's clock in this disposable DB to exercise the native transition.
    const {rows:[{sql}]}=await db.query("SELECT pg_get_functiondef('tnm_private.confirm_lesson_teaching(uuid,uuid,uuid,jsonb)'::regprocedure) AS sql");
    const clock='now_at := clock_timestamp();';
    expect(sql.split(clock)).toHaveLength(2);
    try {
      await db.query(sql.replace(clock,`now_at := TIMESTAMPTZ '${new Date(lesson.ends_at.getTime()+60000).toISOString()}';`));
      await post(learner,`/api/lessons/${lesson.id}/completion-review`,{operationId:randomUUID(),expectedRevision:1,decision:'approve',
        assessment:'Buổi học tổng hợp đã hoàn thành.',tutorOnTime:true,tutorTaughtFullDuration:true},200);
    } finally {await db.query(sql);}
    await db.query('BEGIN');
    try {
      await db.query("SELECT set_config('tnm.actor_user_id',$1,true)",[learner.id]);
      await db.query('SELECT * FROM tnm_private.write_learner_lesson_rating($1,8::smallint,$2)',[lesson.id,valid.comment]);
    } catch(error) { console.log('RATING_SQL_DIAGNOSTIC',error.code,error.message); }
    finally { await db.query('ROLLBACK'); }
    const result=await Promise.all([send(learner,valid,token),send(learner,valid,token)]);
    expect(result.map(r=>r.status())).toEqual([201,201]);
    const [first,second]=await Promise.all(result.map(r=>r.json()));
    expect(first).toMatchObject({lesson_id:lesson.id,rating:8,moderation_status:'pending'});
    expect(second).toEqual(first);
    const replay=await send(learner,valid,token);expect(replay.status()).toBe(201);expect(await replay.json()).toEqual(first);
    expect((await send(learner,{...valid,rating:9},token)).status()).toBe(409);
    expect((await db.query('SELECT rating,moderation_status FROM public.lesson_reviews WHERE lesson_id=$1',[lesson.id])).rows).toEqual([{rating:8,moderation_status:'pending'}]);
    expect((await db.query('SELECT id FROM tnm_private.class_financial_settlements WHERE request_id=$1',[id])).rows).toEqual([]);
    expect(await booking(id)).toEqual(before);
    const lessonPage=learner.page;
    await lessonPage.goto(`/learner/classes/${id}?lesson=${lesson.id}`);
    const panel=lessonPage.getByRole('region',{name:'Đánh giá buổi học'});
    await expect(panel).toBeVisible();
    await expect(panel.getByLabel('Điểm đánh giá buổi học')).toHaveValue('8');
    await panel.getByLabel('Điểm đánh giá buổi học').selectOption('9');
    await panel.getByLabel('Nhận xét buổi học').fill('Đã cập nhật đánh giá tổng hợp.');
    const sent=lessonPage.waitForResponse(r=>new URL(r.url()).pathname===path && r.request().method()==='POST');
    await panel.getByRole('button',{name:'Gửi đánh giá buổi học'}).click();
    const reply=await sent;expect(reply.status()).toBe(201);
    expect(reply.request().postDataJSON()).toMatchObject({rating:9,comment:'Đã cập nhật đánh giá tổng hợp.',operationId:expect.any(String)});
    await expect(panel.getByRole('status')).toContainText('Đã lưu đánh giá buổi học');
    await lessonPage.reload();
    await expect(panel.getByLabel('Điểm đánh giá buổi học')).toHaveValue('9');
    expect((await db.query('SELECT rating,moderation_status FROM public.lesson_reviews WHERE lesson_id=$1',[lesson.id])).rows).toEqual([{rating:9,moderation_status:'pending'}]);
    expect(await booking(id)).toEqual(before);
  } finally {await other.close();await guest.close();}
});
