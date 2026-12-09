import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect, request } from '@playwright/test';
import { seedAccount, signIn } from './s2-live/marketplace-fixture.mjs';
import { approve, booking, confirmName, create, db, deposit, fundingName, hold, launchedOfferings, learner, live, openDetail, pathFor, post, requestData, reserve, responseFor, total, tutor } from './s2-learner-direct-fixture.mjs';

test('API-277 fund guards, concurrent replay and desktop persisted state', {timeout:150_000},async()=>{
  const id=await create(launchedOfferings[0],'Kiểm tra bảo vệ giữ học phí.');
  const path=pathFor(id,'fund'), initial=await booking(id), input={operationId:randomUUID()};
  const outsiderContext=await learner.context.browser().newContext({baseURL:live.origin});
  const guest=await request.newContext({baseURL:live.origin});
  await outsiderContext.route('**/*',route=>new URL(route.request().url()).origin===live.origin?route.continue():route.abort());
  const outsiderPage=await outsiderContext.newPage();
  const outsider={page:outsiderPage,headers:await signIn(outsiderPage,await seedAccount(db,'learner','Học viên độc lập',734),'learner','/requests')};
  try{
    expect((await guest.post(path,{data:input})).status()).toBe(401);
    await post(tutor,path,input,403);
    await post(outsider,path,input,404);
    const noCsrf=await learner.page.request.post(path,{headers:{...learner.headers,Origin:live.origin},data:input});expect(noCsrf.status()).toBe(403);
    for(const invalid of [{},{operationId:'not-a-uuid'},{operationId:randomUUID(),extra:true}]){
      const body=await post(learner,path,invalid,400);expect(body).toMatchObject({statusCode:400,code:'INVALID_INPUT'});
    }
    const denied=await post(learner,path,input,409);expect(denied.code).toBe('TUTOR_CONSENT_REQUIRED');
    expect(await booking(id)).toEqual(initial);
    const expired=await create(launchedOfferings[1],'Kiểm tra thời hạn đồng ý đã hết.');
    await approve(expired);
    await db.query('BEGIN');try{
      await db.query('SET LOCAL session_replication_role = replica');
      await db.query("UPDATE tnm_private.direct_request_consents SET funding_requested_at=clock_timestamp()-interval '2 hours', funding_deadline=clock_timestamp()-interval '1 hour' WHERE request_id=$1",[expired]);
      await db.query('COMMIT');
    }catch(error){await db.query('ROLLBACK');throw error;}
    const expiredResult=await post(learner,pathFor(expired,'fund'),{operationId:randomUUID()},409);
    expect(expiredResult.code).toBe('FUNDING_EXPIRED');
    expect(await booking(expired)).toEqual({reservations:[],lessons:[],ledger:[]});
    await approve(id);await deposit(total);await live.scheduling.pause();
    try{
      const page=learner.page, main=await openDetail(id), funding=main.getByRole('region',{name:fundingName});
      await expect(funding.getByRole('alert')).toHaveCount(0);
      await funding.getByRole('checkbox',{name:/720\.000 đ cho 4 buổi/}).check();
      let duplicates;const matcher=url=>url.pathname===path;
      await page.route(matcher,async route=>{const replies=await Promise.all([route.fetch(),route.fetch()]);duplicates=await Promise.all(replies.map(async r=>({status:r.status(),body:await r.json()})));await route.fulfill({response:replies[0]});},{times:1});
      const sent=responseFor(page,'POST',path);await funding.getByRole('button',{name:confirmName}).click();
      const response=await sent;expect(response.status()).toBe(200);
      const payload=response.request().postDataJSON(), result=await response.json();
      expect(duplicates).toEqual([{status:200,body:result},{status:200,body:result}]);
      expect(await post(learner,path,payload,200)).toEqual(result);
      expect(await booking(id)).toEqual({reservations:[reserve('reserved')],lessons:[],ledger:[hold]});
      const {rows}=await db.query('SELECT count(*)::int AS n FROM tnm_private.scheduling_candidates WHERE request_id=$1',[id]);expect(rows[0].n).toBe(1);
      await expect(funding.getByRole('heading',{name:'Đã giữ học phí',exact:true})).toBeVisible();
      await openDetail(id);await expect(funding.getByRole('heading',{name:'Đã giữ học phí',exact:true})).toBeVisible();
      expect(await requestData(id)).toMatchObject({status:'pending',funding:{fundingStatus:'reserved',amountMinor:'720000',sessionCount:4}});
    }finally{await live.scheduling.resume();}
  }finally{await guest.dispose();await outsiderContext.close();}
});
