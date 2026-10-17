import { test, expect } from '@playwright/test';
import { account, api, browserLogin, fixtures, realLogin, saveEvidence } from './local-api-helpers.js';
test.afterAll(saveEvidence);

test('existing APIs validate queries and filter/order globally before stable pages under real runtime role',async({request})=>{
  const {ctx,accounts,runtime}=await fixtures();
  const learner=await realLogin(ctx,account(accounts,'learner01@example.test'));
  const tutor=await realLogin(ctx,account(accounts,'tutor01@example.test'));
  const role=(await runtime.query("SELECT current_user,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user")).rows[0];
  expect(role).toEqual({current_user:'tnm_backend',rolsuper:false,rolbypassrls:false});
  const ledger=()=>runtime.query('SELECT count(*)::text AS count,coalesce(sum(amount_minor),0)::text AS net FROM public.ledger_entries');
  const before=(await ledger()).rows;
  await api(request,null,'GET','requests',undefined,401);
  for(const query of ['role=admin','sort=rating','limit=51','disciplineIds=bad','maxFee=-1','minFee=200000&maxFee=1']) await api(request,learner,'GET',`tutors?${query}`,undefined,400);
  for(const query of ['role=admin','sort=drop','limit=51','educationLevelIds=bad','format=hybrid']) await api(request,tutor,'GET',`classes?${query}`,undefined,400);
  const ranked=(await runtime.query(`SELECT t.id,min(p.fee_per_session_minor)::text AS fee FROM public.tutor_profiles t
    JOIN public.users u ON u.id=t.user_id JOIN public.tutor_offerings o ON o.tutor_id=t.id AND o.status='active'
    JOIN public.disciplines d ON d.id=o.discipline_id AND d.is_active JOIN public.class_listing_prices p ON p.tutor_offering_id=o.id
    WHERE t.moderation_status='approved' AND u.role='tutor' AND u.status='active' AND u.identity_verification_status='verified'
    GROUP BY t.id,t.created_at ORDER BY min(p.fee_per_session_minor),t.created_at DESC,t.id DESC LIMIT 2`)).rows;
  expect(ranked).toHaveLength(2);
  const first=(await api(request,learner,'GET','tutors?sort=price_asc&limit=1&page=1')).body;
  const second=(await api(request,learner,'GET','tutors?sort=price_asc&limit=1&page=2')).body;
  expect([first.data[0].id,second.data[0].id]).toEqual(ranked.map(row=>row.id));
  const filtered=(await api(request,learner,'GET',`tutors?sort=price_asc&limit=1&minFee=${ranked[0].fee}&maxFee=${ranked[0].fee}`)).body;
  expect(filtered.data).toHaveLength(1);
  expect(filtered.data[0].tutor_offerings.every(row=>row.class_listing_prices.fee_per_session_minor===ranked[0].fee)).toBe(true);
  expect(filtered.data[0]).not.toHaveProperty('user_addresses');
  expect(filtered.data[0].users_tutor_profiles_user_idTousers).not.toHaveProperty('email');
  const classes=(await api(request,tutor,'GET','classes?sort=price_desc&limit=1')).body;
  expect(classes.data).toHaveLength(1);
  const fee=classes.data[0].feePerSessionMinor;
  const classFilter=(await api(request,tutor,'GET',`classes?sort=price_desc&limit=1&maxFee=${fee}&disciplineIds=${classes.data[0].discipline_id}`)).body;
  expect(classFilter.data).toHaveLength(1);expect(BigInt(classFilter.data[0].feePerSessionMinor)<=BigInt(fee)).toBe(true);
  const owned=(await runtime.query('SELECT id FROM public.tutoring_requests WHERE learner_id=$1 ORDER BY created_at DESC,id DESC LIMIT 2',[learner.userId])).rows;
  expect(owned).toHaveLength(2);
  for(let page=1;page<=2;page++) expect((await api(request,learner,'GET',`requests?limit=1&page=${page}`)).body.data[0].id).toBe(owned[page-1].id);
  const foreign=(await runtime.query('SELECT id,title FROM public.class_posts WHERE learner_id<>$1 ORDER BY id LIMIT 1',[learner.userId])).rows[0];expect(foreign).toBeTruthy();
  await api(request,learner,'GET',`classes/${foreign.id}`,undefined,404);
  await api(request,learner,'PATCH',`classes/${foreign.id}`,{title:'Denied cross account update'},404);
  expect((await runtime.query('SELECT title FROM public.class_posts WHERE id=$1',[foreign.id])).rows[0].title).toBe(foreign.title);
  const otherThread=(await runtime.query('SELECT c.id FROM public.conversations c WHERE NOT EXISTS(SELECT 1 FROM public.conversation_participants p WHERE p.conversation_id=c.id AND p.user_id=$1 AND p.left_at IS NULL) LIMIT 1',[learner.userId])).rows[0];
  expect(otherThread).toBeTruthy(); await api(request,learner,'GET',`conversations/${otherThread.id}/messages`,undefined,404);
  await api(request,tutor,'GET','tutors/me/offerings?status=approved',undefined,400);
  await api(request,learner,'GET','lessons?summary=income',undefined,403);
  const summary=(await api(request,tutor,'GET','wallet/me/transactions?summary=income&category=refunds&limit=1')).body;
  expect(summary.summary.depositMonths.reduce((sum,row)=>sum+BigInt(row.amount),0n)).toBe(30000000n);
  expect(summary.summary.total).toBe('0');
  expect((await ledger()).rows).toEqual(before);
});

test('browser loads only current screen/page and the selected conversation transcript',async({page})=>{
  const {accounts}=await fixtures();
  const user=account(accounts,'learner01@example.test'),calls=[],errors=[];
  page.on('request',request=>{const url=new URL(request.url());if(url.pathname.startsWith('/api/')&&request.method()==='GET')calls.push(url.pathname+url.search);});
  page.on('pageerror',error=>errors.push(error.message));
  await browserLogin(page,user,'/learner/wallet');await expect(page.getByRole('heading',{name:'Ví của tôi',exact:true})).toBeVisible();await page.waitForLoadState('networkidle');
  expect(calls.some(path=>/^\/api\/(classes|requests|lessons|tutors|conversations)(\?|\/|$)/.test(path))).toBe(false);
  expect(calls.filter(path=>path.startsWith('/api/wallet/me/transactions')).length).toBe(1);
  expect(calls.filter(path=>path.includes('page=2'))).toEqual([]);
  await page.goto('/learner/search');await expect(page.getByRole('heading',{level:1})).toContainText('trang hiện tại');await page.waitForLoadState('networkidle');
  const searched=page.waitForResponse(response=>{const url=new URL(response.url());return url.pathname==='/api/tutors'&&url.searchParams.get('q')==='Toán';});
  await page.locator('#tutor-search').fill('Toán');expect((await searched).status()).toBe(200);await page.waitForLoadState('networkidle');
  const marker=calls.length;await page.goto('/messages');await expect(page.getByRole('heading',{name:'Tin nhắn',exact:true})).toBeVisible();await page.waitForLoadState('networkidle');
  const transcripts=calls.slice(marker).filter(path=>/\/conversations\/[^/]+\/messages/.test(path));
  expect(transcripts.length).toBeGreaterThan(0);expect(new Set(transcripts.map(path=>path.split('?')[0])).size).toBe(1);
  expect(calls.slice(marker).some(path=>path.includes('page=2'))).toBe(false);expect(errors).toEqual([]);
});

test('Tutor lesson summary comes from all owned snapshots independently of the current page',async({request})=>{
  const {ctx,accounts,runtime}=await fixtures();
  const tutor=await realLogin(ctx,account(accounts,'tutor06@example.test'));
  const expected=(await runtime.query(`SELECT coalesce(sum(fee_per_session_minor),0)::text AS total,count(*)::int AS count
    FROM public.lessons WHERE tutor_id=$1 AND status='completed'
      AND date_trunc('month',starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh')=date_trunc('month',now() AT TIME ZONE 'Asia/Ho_Chi_Minh')`,[tutor.tutorId])).rows[0];
  const body=(await api(request,tutor,'GET','lessons?summary=income&status=completed&limit=1')).body;
  expect(body.data.length).toBeLessThanOrEqual(1);
  expect(body.summary.currentMonth.total).toBe(expected.total);expect(body.summary.currentMonth.lessonCount).toBe(expected.count);
  const count=(await runtime.query("SELECT count(*)::int AS count FROM public.lessons WHERE tutor_id=$1 AND status='completed'",[tutor.tutorId])).rows[0].count;
  expect(body.summary.stats.completedLessons).toBe(count);
  expect(body.summary.months).toHaveLength(6);
  for(const row of body.data) { expect(row.tutor_id).toBe(tutor.tutorId);expect(row).not.toHaveProperty('lesson_learning_records'); }
});

test('Tutor finance tabs load the correct backend view and retain exact available balance',async({page})=>{
  const {accounts}=await fixtures();const user=account(accounts,'tutor06@example.test');
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await browserLogin(page,user,'/tutor/income');
  await expect(page.getByRole('heading',{level:1,name:'Thu nhập',exact:true})).toBeVisible();
  const wallet=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/wallet/me');
  await page.getByRole('button',{name:'Ví & Số dư',exact:true}).click();expect((await wallet).status()).toBe(200);
  await expect(page.locator('.wallet-card-amount')).toContainText('30.000.000');
  await page.getByRole('button',{name:'Phân tích thu nhập',exact:true}).click();
  await expect(page.getByRole('heading',{level:1,name:'Thu nhập',exact:true})).toBeVisible();
  await expect(page.locator('.income-summary__total strong')).toBeVisible();expect(errors).toEqual([]);
});
