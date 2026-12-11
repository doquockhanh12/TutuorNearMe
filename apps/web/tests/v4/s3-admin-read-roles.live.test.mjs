import { randomUUID,randomBytes,createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { approve,create,db,deposit,expectBound,launchedOfferings,learner,live,pathFor,post,total,tutor } from './s2-learner-direct-fixture.mjs';

test('S3 signed Admin/SuperAdmin cannot read Learner/Tutor lessons or Admin-only attendance across roles', {timeout:120000}, async()=>{
  const request=await create(launchedOfferings[0],'Phân quyền đọc buổi học tổng hợp.');
  await approve(request);await deposit(total);await post(learner,pathFor(request,'fund'),{operationId:randomUUID()},200);
  const {lessons}=await expectBound(request),lesson=lessons[0].id, material=randomUUID(), submission=randomUUID(), event=randomUUID();
  const base=`/api/lessons/${lesson}/materials`;
  const signed=[];
  const {hashAccountPassword}=await import(pathToFileURL(resolve(process.env.S1_API_DIST || 'apps/api/dist','auth/account-password.js')));
  try {
    for(const [index,role] of ['admin','super_admin'].entries()) {
      const id=randomUUID(),uid=randomUUID(),email=`role-${uid}@example.test`,password=`fixture-${randomBytes(16).toString('hex')}`;
      await db.query(`INSERT INTO auth.users(id,aud,role,email,email_confirmed_at,phone,phone_confirmed_at,created_at,updated_at)
        VALUES($1,'authenticated','authenticated',$2,now(),$3,now(),now(),now())`,[uid,email,`1202555080${index}`]);
      await db.query(`INSERT INTO public.users(id,auth_user_id,role,username,full_name,display_name) VALUES($1,$2,$3,$4,'Synthetic account','Synthetic account')`,[id,uid,role,`role_${id.replaceAll('-','').slice(0,20)}`]);
      await db.query('INSERT INTO tnm_private.account_auth_state(account_id,password_record) VALUES($1,$2)',[id,await hashAccountPassword(password)]);
      await db.query("INSERT INTO tnm_private.account_login_grants(account_id,method,primary_fingerprint) VALUES($1,'email_password',$2)",[id,createHash('sha256').update(email).digest('hex')]);
      const context=await tutor.context.browser().newContext({baseURL:live.origin});
      const page=await context.newPage(), csrf=await page.request.get('/api/auth/csrf');
      const login=await page.request.post('/api/auth/login',{headers:{Origin:live.origin,'X-CSRF-Token':(await csrf.json()).csrfToken},data:{email,password,role}});
      expect(login.status(),role+' login').toBe(200);
      const me=await (await page.request.get('/api/auth/me')).json();
      expect(me.user.role).toBe(role);
      signed.push({role,context,page,headers:{'X-Account-Id':me.context.accountId,'X-Account-Context':me.context.context}});
    }
    const paths=['/api/lessons',`/api/lessons/${lesson}`,base,`${base}/${material}/download`,`${base}/${material}/submissions`,`${base}/${material}/submissions/${submission}/download`];
    const lessonPath = `/api/lessons/${lesson}`;
    paths.push(`${lessonPath}/completion`, `${lessonPath}/attendance/captures/${event}`, `${lessonPath}/evidence/${material}`);
    for(const actor of signed) for(const path of paths) {
      const response=await actor.page.request.get(path,{headers:actor.headers});
      expect(response.status(),`${actor.role} ${path.replaceAll(lesson,':lesson').replaceAll(material,':material').replaceAll(submission,':submission')}`).toBe(403);
      const body=await response.json();expect(body).toMatchObject({statusCode:403,code:expect.any(String)});
      expect(JSON.stringify(body)).not.toContain(lesson);
    }
    const superAdmin=signed.find(actor=>actor.role==='super_admin');
    for(const path of [`/api/admin/lessons/${lesson}/attendance`,`/api/admin/lessons/${lesson}/attendance/${event}/evidence`,'/api/admin/lessons/attendance/review-queue']) {
      const response=await superAdmin.page.request.get(path,{headers:superAdmin.headers});expect(response.status(),path).toBe(403);
    }
    const csrf=await superAdmin.page.request.get('/api/auth/csrf/session',{headers:superAdmin.headers});
    const deny=await superAdmin.page.request.post(`/api/admin/lessons/${lesson}/attendance/${event}/decisions`,{
      headers:{...superAdmin.headers,Origin:live.origin,'X-CSRF-Token':(await csrf.json()).csrfToken},
      data:{operationId:randomUUID(),decision:'verified',evidenceId:randomUUID(),expectedRevision:0,reason:'Kiểm tra quyền tổng hợp.'},
    });
    expect(deny.status()).toBe(403);
  } finally {await Promise.all(signed.map(actor=>actor.context.close()));}
});
