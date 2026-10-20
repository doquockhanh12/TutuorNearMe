// Real browser/API only; credentials remain in the ignored manifest, traces and videos are disabled.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';
const manifest=JSON.parse(fs.readFileSync(new URL('../../../../artifacts/staging-test/full-run.local.json',import.meta.url)));
assert.equal(manifest.projectRef,'axluynjbepziayabjlnv');
const run=process.env.TNM_E2E_RUN;assert.match(run,/^pre-match-[A-Za-z0-9_-]{6,80}$/);
const dir=new URL(`../../../../artifacts/staging-test/${run}/browser/`,import.meta.url);fs.mkdirSync(dir,{recursive:true});
const browser=await chromium.launch({headless:true});const checks=[],contexts=[];
const record=(label,result='PASS',extra={})=>{checks.push({label,result,...extra});console.log(`${result} ${label}`);};
const base='http://127.0.0.1:5173';
try{
 for(const role of ['learner','tutor']){
  const account=manifest.accounts.find(a=>a.email===`tnm-stage-${role}02@example.test`);assert.ok(account?.password);
  const context=await browser.newContext({viewport:{width:1440,height:1050},timezoneId:'Asia/Ho_Chi_Minh'});contexts.push(context);
  const page=await context.newPage();let pageErrors=0;page.on('pageerror',()=>pageErrors++);
  const responses=[];page.on('response',response=>{const url=new URL(response.url());if(url.pathname.startsWith('/api/'))responses.push({method:response.request().method(),path:url.pathname,status:response.status()});});
  await page.goto(`${base}/login?redirect=/${role}/wallet`);
  await page.getByPlaceholder('Nhập địa chỉ email').fill(account.email);
  await page.getByPlaceholder('Nhập mật khẩu',{exact:true}).fill(account.password);
  await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();
  await page.waitForURL(url=>url.pathname===`/${role}/wallet`,{timeout:45000});
  const panel=page.locator('.wallet-sandbox');await expect(panel).toBeVisible({timeout:30000});
  await expect(panel.getByText('TEST MONEY — NO REAL VALUE.',{exact:false})).toBeVisible();
  const walletResponse=await context.request.get(`${base}/api/wallet/me`);assert.equal(walletResponse.status(),200);
  const wallet=await walletResponse.json();const available=wallet.data.find(a=>a.currency==='VND').balance_minor;
  await expect(page.locator('main')).toContainText(BigInt(available).toLocaleString('vi-VN'));
  const cookies=await context.cookies();assert.ok(cookies.some(c=>c.httpOnly));
  const stored=await page.evaluate(()=>JSON.stringify({...localStorage,...sessionStorage}));
  assert.ok(!stored.includes(account.password)&&!stored.includes('access_token'));
  record(`${role}: actual browser login, HTTP-only cookies, authoritative wallet displayed`);
  const filter=page.waitForResponse(r=>r.url().includes('/api/wallet/me/transactions?')&&r.url().includes('from='));
  await panel.getByLabel('Giao dịch từ ngày').fill('2026-10-01');await panel.getByLabel('Đến ngày').fill('2026-10-31');
  await panel.getByRole('button',{name:'Lọc lịch sử ví',exact:true}).click();assert.equal((await filter).status(),200);
  await panel.getByRole('button',{name:'Lệnh nạp',exact:true}).click();
  await expect(panel.getByRole('region')).toBeVisible();
  const status=page.waitForResponse(r=>r.url().includes('/api/payments/intents?')&&r.url().includes('status=failed'));
  await panel.getByLabel('Lọc trạng thái').selectOption('failed');assert.equal((await status).status(),200);
  record(`${role}: date/status filters dispatched to backend`);
  await panel.getByRole('button',{name:'Khoản giữ',exact:true}).click();
  await expect(panel.getByRole('region')).toBeVisible();
  assert.equal(await page.getByRole('button',{name:'Quyết toán buổi đã hoàn tất',exact:true}).count(),0);
  if(role==='tutor')await expect(page.getByText('Thu nhập đủ điều kiện rút:',{exact:false})).toBeVisible();
  for(const width of [1440,1024,390,320]){
   await page.setViewportSize({width,height:1050});
   await page.screenshot({path:new URL(`${role}-wallet-${width}.png`,dir).pathname.replace(/^\/([A-Za-z]:)/,'$1'),fullPage:true});
   const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
   record(`${role} wallet ${width}px page overflow`,overflow?'FAIL':'PASS');assert.equal(overflow,false);
  }
  assert.equal(pageErrors,0);record(`${role}: no uncaught browser errors; no self-settlement control`);
  const fixture=JSON.parse(fs.readFileSync(new URL(`../../../../artifacts/staging-test/${run}/objects.json`,import.meta.url))).completionLessons[0];
  await page.setViewportSize({width:1440,height:1050});
  await page.goto(`${base}/${role}/${role==='tutor'?'timetable':'schedule'}`);
  const weeks=await page.evaluate(iso=>{const monday=d=>{const x=new Date(d);x.setHours(0,0,0,0);x.setDate(x.getDate()-(x.getDay()+6)%7);return x;};return Math.round((monday(new Date())-monday(new Date(iso)))/604800000);},fixture.starts_at);
  assert.ok(weeks>=0&&weeks<=52);
  for(let i=0;i<weeks;i++)await page.getByRole('button',{name:'Tuần trước',exact:true}).click();
  const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(fixture.starts_at));
  const time=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit'}).format(new Date(fixture.starts_at));
  await page.getByRole('button',{name:new RegExp(`${date} ${time}`)}).click({timeout:30000});
  const completion=page.getByRole('region',{name:'Xác nhận hoàn thành và minh chứng'});
  await expect(completion.getByRole('status')).toContainText(/Đã xác nhận hoàn thành|Admin đã giải ngân/,{timeout:30000});
  await completion.getByRole('button',{name:/Xem ảnh minh chứng/}).last().click();
  await expect(completion.getByRole('img',{name:'Minh chứng kết quả buổi học'})).toBeVisible({timeout:30000});
  assert.equal(await completion.getByRole('button',{name:'Gửi Learner xác nhận',exact:true}).count(),0);
  await page.screenshot({path:new URL(`${role}-confirmed-completion.png`,dir).pathname.replace(/^\/([A-Za-z]:)/,'$1'),fullPage:true});
  record(`${role}: real confirmed lesson, report and authorized private evidence visible`);
  fs.writeFileSync(new URL(`${role}-http.json`,dir),JSON.stringify(responses,null,2));
  const csrfResponse=await context.request.get(`${base}/api/auth/csrf/session`);assert.equal(csrfResponse.status(),200);
  const csrf=await csrfResponse.json();const logout=await context.request.post(`${base}/api/auth/logout`,{headers:{Origin:base,'X-CSRF-Token':csrf.csrfToken}});
  record(`${role}: browser logout`,logout.status()===204?'PASS':'FAIL',{status:logout.status()});assert.equal(logout.status(),204);
 }
}catch(error){record('Browser workflow failure','FAIL',{name:error.name,message:error.name==='AssertionError'?String(error.message).slice(0,200):undefined});process.exitCode=1;}
finally{for(const context of contexts)await context.close();await browser.close();fs.writeFileSync(new URL('checks.json',dir),JSON.stringify({project:manifest.projectRef,checks},null,2));}
