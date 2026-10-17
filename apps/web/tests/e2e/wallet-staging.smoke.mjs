// Standalone focused browser check against already-running Vite/NestJS. No trace/video/password screenshots.
import fs from 'node:fs';import assert from 'node:assert/strict';import {chromium} from '@playwright/test';
const manifest=JSON.parse(fs.readFileSync(new URL('../../../../artifacts/staging-test/full-run.local.json',import.meta.url)));
assert.equal(manifest.projectRef,'axluynjbepziayabjlnv');
const dir=new URL('../../../../artifacts/wallet-staging/browser/',import.meta.url);fs.mkdirSync(dir,{recursive:true});
const browser=await chromium.launch({headless:true}),checks=[];
try{
 for(const role of ['learner','tutor']){
  const account=manifest.accounts.find(a=>a.email===`tnm-stage-${role}02@example.test`),context=await browser.newContext({viewport:{width:1440,height:1050},timezoneId:'Asia/Ho_Chi_Minh'}),page=await context.newPage(),errors=[];
  page.on('pageerror',()=>errors.push('JavaScript runtime error'));page.on('response',r=>{if(/\/api\/(?:wallet|payments|payout-requests)(?:\/|$)/.test(r.url())&&r.status()>=400)errors.push(`HTTP ${r.status()} ${new URL(r.url()).pathname}`);});
  await page.goto('http://127.0.0.1:5173/login',{waitUntil:'domcontentloaded'});
  await page.getByPlaceholder('Nhập địa chỉ email').fill(account.email);await page.getByPlaceholder('Nhập mật khẩu',{exact:true}).fill(account.password);
  await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();await page.waitForURL(url=>!url.pathname.includes('/login'),{timeout:40000});
  await page.goto(`http://127.0.0.1:5173/${role}/wallet`,{waitUntil:'domcontentloaded'});
  const panel=page.locator('.wallet-sandbox');await panel.waitFor({state:'visible',timeout:30000});await panel.getByRole('button',{name:'Lệnh nạp',exact:true}).click();await page.getByRole('button',{name:'Nạp tiền sandbox',exact:true}).click();
  const form=page.getByRole('form',{name:'Nạp tiền sandbox'});await form.getByLabel('Số tiền VND').fill('10000');
  await form.getByRole('button',{name:'Gửi yêu cầu sandbox'}).click();await panel.getByRole('status').filter({hasText:'Máy chủ xác nhận: Đã nạp'}).waitFor({timeout:30000});
  checks.push({role,label:'UI top-up → signed provider → confirmed ledger refresh',result:'PASS'});
  if(role==='tutor'){
    await page.getByRole('button',{name:'Yêu cầu rút sandbox',exact:true}).click();const payout=page.getByRole('form',{name:'Yêu cầu rút sandbox'});await payout.getByLabel('Số tiền VND').fill('10000');await payout.getByRole('button',{name:'Gửi yêu cầu sandbox'}).click();await panel.getByRole('status').filter({hasText:'Máy chủ xác nhận: Đã chi sandbox'}).waitFor({timeout:30000});
    checks.push({role,label:'UI payout → reserve → signed provider → paid',result:'PASS'});
  }
  for(const width of [1440,1024,390,320]){
    await page.setViewportSize({width,height:1050});await page.screenshot({path:new URL(`${role}-wallet-${width}.png`,dir).pathname.replace(/^\/([A-Za-z]:)/,'$1'),fullPage:true});
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);checks.push({role,label:`viewport ${width}: horizontal overflow`,result:overflow?'FAIL':'PASS'});assert.equal(overflow,false);
  }
  if(errors.length)checks.push({role,label:'browser Wallet errors',result:'FAIL',errors});
  assert.deepEqual(errors,[]);checks.push({role,label:'no browser JS/Wallet API errors',result:'PASS'});
  const nonce=await context.request.get('http://127.0.0.1:5173/api/auth/csrf/session'),token=await nonce.json();
  const logout=await context.request.post('http://127.0.0.1:5173/api/auth/logout',{headers:{Origin:'http://127.0.0.1:5173','X-CSRF-Token':token.csrfToken}});
  assert.equal(logout.status(),204);checks.push({role,label:'browser test session revoked',result:'PASS'});await context.close();
 }
}catch(error){checks.push({label:'Browser stopped at unresolved failure',result:'FAIL',reason:error.name});process.exitCode=1;}
finally{await browser.close();const result=JSON.stringify({project:manifest.projectRef,checks},null,2);fs.writeFileSync(new URL(`checks-${Date.now()}.json`,dir),result);fs.writeFileSync(new URL('checks.json',dir),result);for(const check of checks)console.log(`${check.result} ${check.role??''} ${check.label}`);}
