// Focused real UI checks, no mocked responses, no trace/video/credential screenshots.
import fs from 'node:fs';import assert from 'node:assert/strict';import {chromium} from '@playwright/test';
import {deflateSync} from 'node:zlib';
const manifest=JSON.parse(fs.readFileSync(new URL('../../../../artifacts/staging-test/full-run.local.json',import.meta.url)));
assert.equal(manifest.projectRef,'axluynjbepziayabjlnv');
const dir=new URL('../../../../artifacts/lesson-evidence-staging/browser/',import.meta.url);fs.mkdirSync(dir,{recursive:true});
const browser=await chromium.launch({headless:true}),checks=[],contexts=[];
const record=(label,result='PASS',extra={})=>{checks.push({label,result,...extra});console.log(`${result} ${label}`);};
function crc32(bytes){let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
function chunk(type,data){const body=Buffer.concat([Buffer.from(type),data]),n=Buffer.alloc(4),c=Buffer.alloc(4);n.writeUInt32BE(data.length);c.writeUInt32BE(crc32(body));return Buffer.concat([n,body,c]);}
function png(){const h=Buffer.alloc(13);h.writeUInt32BE(2,0);h.writeUInt32BE(1,4);h[8]=8;h[9]=6;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',h),chunk('IDAT',deflateSync(Buffer.from([0,60,120,80,255,120,160,80,255]))),chunk('IEND',Buffer.alloc(0))]);}
async function login(role){
 const account=role==='admin'?manifest.admin:manifest.accounts.find(a=>a.email===`tnm-stage-${role}02@example.test`);
 const context=await browser.newContext({viewport:{width:1440,height:1050},timezoneId:'Asia/Ho_Chi_Minh'}),page=await context.newPage();contexts.push({role,context});
 page.on('pageerror',()=>record(`${role}: JavaScript runtime error`,'FAIL'));
 await page.goto('http://127.0.0.1:5173/login',{waitUntil:'domcontentloaded'});
 record(`${role}: login screen loaded`);
 await page.getByPlaceholder('Nhập địa chỉ email').fill(account.email);await page.getByPlaceholder('Nhập mật khẩu',{exact:true}).fill(account.password);await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();
 try{await page.waitForURL(url=>!url.pathname.includes('/login'),{timeout:40000});}catch(e){record(`${role}: login did not redirect`,'FAIL',{alerts:await page.getByRole('alert').allTextContents()});await page.getByPlaceholder('Nhập mật khẩu',{exact:true}).fill('');throw e;}
 record(`${role}: real browser login`);return page;
}
async function screenshots(page,label){for(const width of [1440,1024,390,320]){await page.setViewportSize({width,height:1050});await page.evaluate(async()=>{await Promise.all(document.getAnimations().filter(a=>a.effect?.target?.classList?.contains('admin-sidebar')).map(a=>a.finished.catch(()=>{})));});await page.screenshot({path:new URL(`${label}-${width}.png`,dir).pathname.replace(/^\/([A-Za-z]:)/,'$1'),fullPage:true});const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);record(`${label}: ${width}px no horizontal page overflow`,overflow?'FAIL':'PASS');if(overflow)record('Overflow geometry','FAIL',{elements:await page.evaluate(()=>[...document.querySelectorAll('body *')].map(e=>({tag:e.tagName,css:e.className,left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right,width:e.getBoundingClientRect().width})).filter(e=>e.right>innerWidth+1).slice(0,15))});assert.equal(overflow,false);}await page.setViewportSize({width:1440,height:1050});}
async function lesson(page,role,pattern,previousWeeks=1){
 await page.goto(`http://127.0.0.1:5173/${role}/${role==='tutor'?'timetable':'schedule'}`,{waitUntil:'domcontentloaded'});
 for(let i=0;i<previousWeeks;i++)await page.getByRole('button',{name:'Tuần trước',exact:true}).click();
 await page.getByRole('button',{name:pattern??(role==='tutor'?/lesson-evidence-v1:admin-refund-fixture/:/2026-10-06/)}).click({timeout:30000});
 const panel=page.getByRole('region',{name:'Xác nhận hoàn thành và minh chứng'});await panel.getByRole('status').filter({hasText:/Chờ Tutor|Chờ Learner|Đã xác nhận|Đang tranh chấp|Admin đã/}).waitFor({state:'visible',timeout:30000});return panel;
}
let uiDispute,uiDisputeStatus;
try{
 if(!process.argv.includes('--admin-only')){
 const tutor=await login('tutor'),tp=await lesson(tutor,'tutor');
 if(await tp.getByLabel('Báo cáo kết quả buổi học').count()){
  await tp.getByLabel('Báo cáo kết quả buổi học').fill('Synthetic browser verification: the agreed exercises and learning outcomes have been completed.');
  await tp.getByLabel('Ảnh minh chứng cuối buổi').setInputFiles({name:'synthetic-result.png',mimeType:'image/png',buffer:png()});
  await tp.getByRole('button',{name:/Xem ảnh minh chứng/}).waitFor({timeout:30000});
  await tp.getByRole('button',{name:'Gửi Learner xác nhận'}).click();
 }
 await tp.getByRole('status').filter({hasText:/Chờ Learner xác nhận|Đã xác nhận hoàn thành/}).waitFor({timeout:30000});
 assert.equal(await tp.getByRole('button',{name:/Quyết toán/}).count(),0);record('Tutor UI: actual PNG upload → report submission → waiting, no self-settlement');await screenshots(tutor,'tutor-completion-waiting');
 const learner=await login('learner'),lp=await lesson(learner,'learner');
 await lp.getByRole('button',{name:/Xem ảnh minh chứng/}).first().click();await lp.getByRole('img',{name:'Minh chứng kết quả buổi học'}).waitFor({timeout:30000});
 if(await lp.getByLabel('Đánh giá việc hoàn thành').count()){
  await lp.getByLabel('Đánh giá việc hoàn thành').fill('I reviewed the report and evidence, and confirm the agreed learning session was completed.');
  await lp.getByLabel('Điểm chất lượng (không bắt buộc)').selectOption('1');
  await lp.getByRole('checkbox').check();await lp.getByRole('button',{name:'Xác nhận và giải ngân escrow'}).click();
 }
 await lp.getByRole('status').filter({hasText:'Đã xác nhận hoàn thành'}).waitFor({timeout:30000});record('Learner UI: private evidence → explicit assessment → confirmation → one settlement');await screenshots(learner,'learner-completion-confirmed');
 // A separate namespaced lesson exercises an actual UI dispute and Admin decision.
 const fresh=process.argv.includes('--fresh-admin-ui'),fixtureName=fresh?'lesson-evidence-v1:admin-refresh-fixture':'lesson-evidence-v1:rollback-fixture';
 const fixtureResponse=await learner.context().request.get(`http://127.0.0.1:5173/api/lessons?q=${encodeURIComponent(fixtureName)}&limit=20`);assert.ok(fixtureResponse.ok());
 const fixture=(await fixtureResponse.json()).data.find(l=>l.learning_title_snapshot===fixtureName);assert.ok(fixture);
 let currentResponse=await learner.context().request.get(`http://127.0.0.1:5173/api/lessons/${fixture.id}/completion`),current=await currentResponse.json();
 if(!current.escrow){const n=await learner.context().request.get('http://127.0.0.1:5173/api/auth/csrf/session'),token=await n.json();const held=await learner.context().request.post('http://127.0.0.1:5173/api/wallet/me/escrows',{headers:{Origin:'http://127.0.0.1:5173','X-CSRF-Token':token.csrfToken},data:{operationId:crypto.randomUUID(),lessonId:fixture.id}});assert.equal(held.status(),201);}
 const tutorDispute=await lesson(tutor,'tutor',new RegExp(fixtureName),2);
 if(current.status==='scheduled'){
  await tutorDispute.getByLabel('Báo cáo kết quả buổi học').fill('Synthetic dispute fixture: the report and image are ready for learner and administrator review.');
  await tutorDispute.getByLabel('Ảnh minh chứng cuối buổi').setInputFiles({name:'synthetic-dispute.png',mimeType:'image/png',buffer:png()});await tutorDispute.getByRole('button',{name:/Xem ảnh minh chứng/}).waitFor({timeout:30000});
  await tutorDispute.getByRole('button',{name:'Gửi Learner xác nhận'}).click();await tutorDispute.getByRole('status').filter({hasText:'Chờ Learner xác nhận'}).waitFor({timeout:30000});
 }
 const learnerDispute=await lesson(learner,'learner',fresh?/2026-09-30/:/2026-10-04/,2);
 if(await learnerDispute.getByLabel('Đánh giá việc hoàn thành').count()){
  await learnerDispute.getByLabel('Đánh giá việc hoàn thành').fill('Synthetic UI dispute: I request administrator review of the submitted learning result.');
  await learnerDispute.getByRole('button',{name:'Phản đối · Khóa escrow'}).click();await learnerDispute.getByRole('status').filter({hasText:'Đang tranh chấp'}).waitFor({timeout:30000});record('Learner UI opposition locks escrow pending Admin review');
 }
 currentResponse=await learner.context().request.get(`http://127.0.0.1:5173/api/lessons/${fixture.id}/completion`);current=await currentResponse.json();uiDispute=current.dispute.id;uiDisputeStatus=current.dispute.status;
 await screenshots(learner,'learner-dispute-locked');
 await tutor.goto('http://127.0.0.1:5173/tutor/wallet',{waitUntil:'domcontentloaded'});await tutor.getByText('Thu nhập đủ điều kiện rút:',{exact:false}).waitFor({timeout:30000});assert.equal(await tutor.getByRole('button',{name:'Quyết toán buổi đã hoàn tất'}).count(),0);await screenshots(tutor,'tutor-earnings-wallet');
 await tutor.goto('http://127.0.0.1:5173/tutor/income',{waitUntil:'domcontentloaded'});await tutor.getByRole('heading',{name:'Thu nhập từ buổi học đã xác nhận và quyết toán'}).waitFor({timeout:30000});await tutor.getByRole('heading',{name:'Đủ điều kiện rút',exact:true}).waitFor({timeout:30000});await tutor.locator('.income-table tbody tr').first().waitFor({timeout:30000});await screenshots(tutor,'tutor-confirmed-earnings');
 await learner.goto('http://127.0.0.1:5173/learner/wallet',{waitUntil:'domcontentloaded'});await learner.locator('.wallet-sandbox').waitFor({timeout:30000});await screenshots(learner,'learner-wallet');
 }
 const admin=await login('admin');await admin.goto('http://127.0.0.1:5173/admin/finance',{waitUntil:'domcontentloaded'});await admin.getByRole('heading',{name:'Tranh chấp học phí'}).waitFor({timeout:30000});record('Admin dispute screen loaded');
 const panel=admin.locator('.admin-section').filter({has:admin.getByRole('heading',{name:'Tranh chấp học phí'})});
 if(process.argv.includes('--resolve-first-open')){const response=await admin.context().request.get('http://127.0.0.1:5173/api/admin/finance/disputes?status=open&limit=1');assert.ok(response.ok());const first=(await response.json()).data[0];assert.ok(first);uiDispute=first.id;uiDisputeStatus='open';}
 if(uiDispute){
  await panel.getByLabel('Trạng thái').selectOption('open');
  const row=panel.locator('article').filter({hasText:uiDispute});
  if(uiDisputeStatus==='open'){
   await row.waitFor({state:'visible',timeout:30000});
   await row.getByRole('button',{name:'Xem bằng chứng và xử lý'}).click();await panel.getByRole('region',{name:'Xác nhận hoàn thành và minh chứng'}).getByRole('status').filter({hasText:'Đang tranh chấp'}).waitFor({timeout:30000});
   await panel.getByLabel('Lý do quyết định').fill('Synthetic UI Admin decision: inspected report and evidence; refund the learner in full.');await panel.getByRole('button',{name:'Xác nhận quyết định tài chính'}).click();await panel.getByRole('button',{name:'Xác nhận quyết định tài chính'}).waitFor({state:'hidden',timeout:30000});record('Admin UI: actual full-refund decision posts once through cookie/CSRF API');
   await admin.getByText(/Nghĩa vụ escrow.*: 0 VND$/).waitFor({timeout:30000});record('Admin finance summary refreshes authoritative escrow balance after resolution');
  }
  await panel.getByLabel('Trạng thái').selectOption('refund');await panel.locator('article').filter({hasText:uiDispute}).getByRole('button',{name:'Xem bằng chứng và xử lý'}).click();
 }else{await panel.getByLabel('Trạng thái').selectOption('release');await panel.getByRole('button',{name:'Xem bằng chứng và xử lý'}).first().click();}
 await panel.getByRole('region',{name:'Xác nhận hoàn thành và minh chứng'}).getByRole('status').filter({hasText:/Admin đã giải ngân|Admin đã hoàn tiền/}).waitFor({timeout:30000});await screenshots(admin,'admin-dispute-resolution');record('Admin UI: actual paginated decisions, private evidence detail, no mocked finance data');
}catch(e){record('Browser workflow unresolved failure','FAIL',{reason:e.name,...(e.name==='TypeError'?{detail:e.message}:{})});process.exitCode=1;}
finally{
 for(const {role,context} of contexts){try{const n=await context.request.get('http://127.0.0.1:5173/api/auth/csrf/session');if(n.ok()){const token=await n.json();const r=await context.request.post('http://127.0.0.1:5173/api/auth/logout',{headers:{Origin:'http://127.0.0.1:5173','X-CSRF-Token':token.csrfToken}});record(`${role}: browser test logout HTTP ${r.status()}`,r.status()===204?'PASS':'FAIL');if(r.status()!==204)process.exitCode=1;}}catch(e){record(`${role}: logout unconfirmed`,'FAIL',{reason:e.name});process.exitCode=1;}await context.close();}
 await browser.close();const result=JSON.stringify({project:manifest.projectRef,at:new Date().toISOString(),checks},null,2);fs.writeFileSync(new URL(`checks-${Date.now()}.json`,dir),result);fs.writeFileSync(new URL('checks.json',dir),result);
}
