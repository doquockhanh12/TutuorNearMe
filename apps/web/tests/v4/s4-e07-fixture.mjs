import { randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after } from 'node:test';
import { expect } from '@playwright/test';
import { hash, seedAccount, signIn } from './s2-live/marketplace-fixture.mjs';
import { approve, booking, create, db, expectBound, hold, launchedOfferings, learner, live, pathFor, post, responseFor, total, tutor } from './s2-learner-direct-fixture.mjs';

const apiBuild = resolve(process.env.S1_API_DIST || 'apps/api/dist');
const pageErrors = [];
const contexts = [];
let browser, ineligibleTutor;
const vnd = amount => `${BigInt(String(amount)).toLocaleString('vi-VN')} đ`;

async function get(actor, path, status = 200) {
  const response = await actor.page.request.get(path, { headers: actor.headers });
  const payload = await response.json();
  expect(response.status(), `GET ${path.replace(/\/[a-f0-9-]{36}/g, '/:id')} ${payload?.code || ''}`).toBe(status);
  if (status === 200) expect(response.headers()['cache-control']).toContain('no-store');
  return payload;
}
async function deposit(amount, userId = learner.id) {
  const id = randomUUID();
  await db.query(`SELECT tnm_private.wallet_sandbox_post('deposit',$2,
    (SELECT id FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type='payment_clearing' AND currency='VND'),
    (SELECT id FROM public.financial_accounts WHERE owner_user_id=$1 AND account_type='user_available' AND currency='VND'),
    $3,$4)`, [userId, id, amount, `s4-e07-fixture-${id}`]);
}
async function available(userId = learner.id) {
  const { rows: [row] } = await db.query(`SELECT coalesce(sum(e.amount_minor),0)::text AS balance
    FROM public.financial_accounts a JOIN public.ledger_entries e ON e.financial_account_id=a.id
    JOIN public.ledger_transactions t ON t.id=e.transaction_id AND t.status='posted'
    WHERE a.owner_user_id=$1 AND a.account_type='user_available' AND a.currency='VND'`, [userId]);
  return row.balance;
}
async function openAdmin() {
  const id=randomUUID(), uid=randomUUID(), email=`admin-e07-${uid}@example.test`, password=`Admin-E07-${randomBytes(16).toString('hex')}`;
  const { hashAccountPassword } = await import(pathToFileURL(resolve(apiBuild,'auth/account-password.js')).href);
  await db.query(`INSERT INTO auth.users(id,aud,role,email,email_confirmed_at,phone,phone_confirmed_at,created_at,updated_at)
    VALUES($1,'authenticated','authenticated',$2,now(),'12025550793',now(),now(),now())`, [uid,email]);
  await db.query(`INSERT INTO public.users(id,auth_user_id,role,username,full_name,display_name)
    VALUES($1,$2,'admin',$3,'Admin đối soát E07','Admin đối soát E07')`, [id,uid,`e07_adm_${id.replaceAll('-','').slice(0,16)}`]);
  await db.query('INSERT INTO tnm_private.account_auth_state(account_id,password_record) VALUES($1,$2)',[id,await hashAccountPassword(password)]);
  await db.query("INSERT INTO tnm_private.account_login_grants(account_id,method,primary_fingerprint) VALUES($1,'email_password',$2)",[id,hash(email)]);
  const context=await browser.newContext({baseURL:live.origin,viewport:{width:1440,height:900},timezoneId:'Asia/Ho_Chi_Minh',serviceWorkers:'block'});
  contexts.push(context);
  await context.route('**/*',route=>new URL(route.request().url()).origin===live.origin?route.continue():route.abort());
  const page=await context.newPage(),csrf=await page.request.get('/api/auth/csrf');
  const login=await page.request.post('/api/auth/login',{headers:{Origin:live.origin,'X-CSRF-Token':(await csrf.json()).csrfToken},data:{email,password,role:'admin'}});
  expect(login.status()).toBe(200);
  const me=await page.request.get('/api/auth/me'); expect(me.status()).toBe(200);
  const identity=await me.json(); expect(identity.context.accountId).toBe(id);
  return {id,context,page,headers:{'X-Account-Id':identity.context.accountId,'X-Account-Context':identity.context.context}};
}
function createClockFreezer() {
  const definitions=new Map();
  return {
    async freeze(signature,instant) {
      if(!definitions.has(signature)) { const {rows:[{source}]}=await db.query('SELECT pg_get_functiondef($1::regprocedure) AS source',[signature]); expect(source).toContain('clock_timestamp()'); definitions.set(signature,source); }
      await db.query(definitions.get(signature).replaceAll('clock_timestamp()',`TIMESTAMPTZ '${instant.toISOString()}'`));
    },
    async restore(){for(const source of definitions.values()) await db.query(source);definitions.clear();},
  };
}
async function prepare(){
  expect(process.env.TNM_S4_SIMULATED).toBe('1');
  expect(new URL(live.origin).hostname).toBe('127.0.0.1');
  expect(new URL(live.profile.runtimeDatabaseUrl).hostname).toBe('127.0.0.1');
  expect(globalThis[Symbol.for('tnm.s4.simulated.profile')]).toBeTruthy();
  browser=learner.context.browser();
  for(const [role,actor] of [['learner',learner],['tutor',tutor]]) actor.page.on('pageerror',error=>pageErrors.push(`${role}: ${error.message}`));
  await db.query("INSERT INTO public.financial_accounts(owner_user_id,account_type,currency) VALUES($1,'user_available','VND'),(NULL,'platform_revenue','VND') ON CONFLICT DO NOTHING",[tutor.id]);
  const account=await seedAccount(db,'tutor','Gia sư chưa cấp quyền sandbox E07',760);
  const context=await browser.newContext({baseURL:live.origin,viewport:{width:1440,height:900},timezoneId:'Asia/Ho_Chi_Minh',reducedMotion:'reduce',serviceWorkers:'block'});
  contexts.push(context);await context.route('**/*',route=>new URL(route.request().url()).origin===live.origin?route.continue():route.abort());
  const page=await context.newPage(),headers=await signIn(page,account,'tutor','/tutor/requests');
  ineligibleTutor={...account,page,context,headers};
}
after(async()=>{await Promise.all(contexts.map(context=>context.close()));});
export { approve, available, booking, create, createClockFreezer, db, deposit, expectBound, get, hold, ineligibleTutor, launchedOfferings, learner, live, openAdmin, pageErrors, pathFor, post, prepare, responseFor, total, tutor, vnd };

