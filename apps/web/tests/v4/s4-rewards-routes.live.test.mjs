import { randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, test } from 'node:test';
import { expect } from '@playwright/test';
import { hash } from './s2-live/marketplace-fixture.mjs';
import { db, learner, live, tutor } from './s2-learner-direct-fixture.mjs';

let admin, setupPromise;
async function setup() {
  if (setupPromise) return setupPromise;
  setupPromise=(async()=>{
    expect(process.env.TNM_S4_SIMULATED).toBe('1');
    expect(new URL(live.origin).hostname).toBe('127.0.0.1');
    expect(new URL(live.profile.runtimeDatabaseUrl).hostname).toBe('127.0.0.1');
    expect(globalThis[Symbol.for('tnm.s4.simulated.profile')]).toBeTruthy();
    const id=randomUUID(),uid=randomUUID(),email=`s4-admin-${uid}@example.test`,password=`Test-${randomBytes(16).toString('hex')}`;
    const build=resolve(process.env.S1_API_DIST || 'apps/api/dist');
    const {hashAccountPassword}=await import(pathToFileURL(resolve(build,'auth/account-password.js')).href);
    await db.query(`INSERT INTO auth.users(id,aud,role,email,email_confirmed_at,phone,phone_confirmed_at,created_at,updated_at)
      VALUES($1,'authenticated','authenticated',$2,now(),'12025550841',now(),now(),now())`,[uid,email]);
    await db.query(`INSERT INTO public.users(id,auth_user_id,role,username,full_name,display_name)
      VALUES($1,$2,'admin',$3,'Admin kiểm tra thưởng','Admin kiểm tra thưởng')`,[id,uid,`s4adm_${id.replaceAll('-','').slice(0,16)}`]);
    await db.query('INSERT INTO tnm_private.account_auth_state(account_id,password_record) VALUES($1,$2)',[id,await hashAccountPassword(password)]);
    await db.query("INSERT INTO tnm_private.account_login_grants(account_id,method,primary_fingerprint) VALUES($1,'email_password',$2)",[id,hash(email)]);
    const context=await tutor.context.browser().newContext({baseURL:live.origin,viewport:{width:1440,height:900},timezoneId:'Asia/Ho_Chi_Minh',reducedMotion:'reduce',serviceWorkers:'block'});
    await context.route('**/*',route=>new URL(route.request().url()).origin===live.origin?route.continue():route.abort());
    const page=await context.newPage(),csrf=await page.request.get('/api/auth/csrf');
    expect(csrf.status()).toBe(200);
    const login=await page.request.post('/api/auth/login',{headers:{Origin:live.origin,'X-CSRF-Token':(await csrf.json()).csrfToken},data:{email,password,role:'admin'}});
    expect(login.status()).toBe(200);const me=await page.request.get('/api/auth/me');expect(me.status()).toBe(200);const identity=await me.json();
    expect(identity.context.accountId).toBe(id);
    admin={id,context,page,headers:{'X-Account-Id':id,'X-Account-Context':identity.context.context}};
  })();return setupPromise;
}
after(async()=>{await admin?.context.close()});
async function get(actor,path,status){
  const r=await actor.page.request.get(path,{headers:actor.headers});expect(r.status()).toBe(status);
  if(status===200)expect(r.headers()['cache-control']).toBe('private, no-store');
  return r;
}
async function post(actor,path,data,status,withCsrf=true){
  const csrf=await actor.page.request.get('/api/auth/csrf/session',{headers:actor.headers});expect(csrf.status()).toBe(200);
  const token=(await csrf.json()).csrfToken;
  const r=await actor.page.request.post(path,{headers:{...actor.headers,Origin:live.origin,...(withCsrf?{'X-CSRF-Token':token}:{})},data});expect(r.status()).toBe(status);return r;
}
const tutorBase='/api/tutor/rewards',adminBase='/api/admin/tutor-rewards';

test('API-117 Tutor reward status: auth, role, query and private read', {timeout:60000}, async()=>{
 await setup();expect((await fetch(live.origin+tutorBase)).status).toBe(401);
 await get(learner,tutorBase,403);await get(admin,tutorBase,403);await get(tutor,`${tutorBase}?extra=1`,400);
 const r=await get(tutor,tutorBase,200);expect(typeof await r.json()).toBe('object');
});
test('API-118 Tutor reward cycle: auth, role, UUID, ownership missing', {timeout:60000}, async()=>{
 await setup();const path=`${tutorBase}/cycles/${randomUUID()}`;
 expect((await fetch(live.origin+path)).status).toBe(401);await get(learner,path,403);await get(admin,path,403);
 await get(tutor,`${tutorBase}/cycles/not-a-uuid`,400);await get(tutor,path,404);
});
test('API-050 Admin review queue: auth, role, query and private read', {timeout:60000}, async()=>{
 await setup();expect((await fetch(live.origin+adminBase)).status).toBe(401);
 await get(learner,adminBase,403);await get(tutor,adminBase,403);
 for(const q of ['?page=0','?limit=51','?extra=1'])await get(admin,adminBase+q,400);
 expect(Array.isArray(await (await get(admin,adminBase,200)).json())).toBe(true);
});
test('API-051 Admin tutor detail: auth, role, UUID and private read', {timeout:60000}, async()=>{
 await setup();const path=`${adminBase}/tutors/${tutor.id}`;
 expect((await fetch(live.origin+path)).status).toBe(401);await get(learner,path,403);await get(tutor,path,403);
 await get(admin,`${adminBase}/tutors/not-a-uuid`,400);await get(admin,`${adminBase}/tutors/${randomUUID()}`,404);
 expect(typeof await (await get(admin,path,200)).json()).toBe('object');
});
test('API-188 decision guard: auth, role, CSRF, DTO and immutable amounts', {timeout:60000}, async()=>{
 await setup();const path=`${adminBase}/tutors/${tutor.id}/courses/${randomUUID()}/decisions`;
 const data={operationId:randomUUID(),state:'hold',reason:'Cần đối chiếu hồ sơ khóa học',evidence:'S4-SYNTHETIC'};
 expect((await fetch(live.origin+path,{method:'POST',headers:{Origin:live.origin,'Content-Type':'application/json'},body:JSON.stringify(data)})).status).toBe(401);
 await post(learner,path,data,403);await post(tutor,path,data,403);await post(admin,path,data,403,false);
 for(const patch of [{state:'paid'},{operationId:'invalid'},{amountMinor:'1000'},{rewardRateBps:5000}])await post(admin,path,{...data,...patch},400);
});
test('TE-E07-04 Tutor desktop requests the Tutor Rewards API', {timeout:60000}, async()=>{
 await setup();const page=tutor.page,errors=[];const onError=e=>errors.push(e.message);page.on('pageerror',onError);
 try {const response=page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===tutorBase,{timeout:8000}).catch(()=>null);
  await page.goto('/tutor/rewards',{waitUntil:'domcontentloaded'});const result=await response;
  expect(errors).toEqual([]);expect(result,'Tutor Rewards must request its own live API').not.toBeNull();expect(result.status()).toBe(200);
  expect(result.headers()['cache-control']).toBe('private, no-store');expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
 } finally {page.off('pageerror',onError)}
});
test('TE-E11-04 Admin rewards tab requests the Admin Rewards API', {timeout:60000}, async()=>{
 await setup();const page=admin.page,errors=[],calls=[];const onError=e=>errors.push(e.message),onResponse=r=>{const path=new URL(r.url()).pathname;if(path.startsWith('/api/admin/finance/rewards'))calls.push(path)};
 page.on('pageerror',onError);page.on('response',onResponse);
 try {await page.goto('/admin/finance',{waitUntil:'domcontentloaded'});const tab=page.getByRole('tab',{name:'Xét thưởng & Quỹ',exact:true});await expect(tab).toBeVisible({timeout:15000});
  const response=page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===adminBase,{timeout:8000}).catch(()=>null);
  await tab.click();const result=await response;expect(errors).toEqual([]);expect(calls).toEqual([]);expect(result,'Admin rewards tab must request its live API').not.toBeNull();expect(result.status()).toBe(200);
  await expect(page.getByText(/Endpoint đối soát xét thưởng.*chưa mở/i)).toHaveCount(0);expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
 } finally {page.off('pageerror',onError);page.off('response',onResponse)}
});
