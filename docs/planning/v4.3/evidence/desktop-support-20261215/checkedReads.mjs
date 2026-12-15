import {test,before} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
const f=await import(pathToFileURL(resolve('apps/web/tests/v4/s4-e07-fixture.mjs')))
let admin,guest
test('isolated profile setup on loopback',async()=>{await f.prepare();admin=await f.openAdmin();guest=await admin.context.browser().newContext({baseURL:f.live.origin})})
async function guard(path) {
 const anon=await guest.request.get(path)
 assert.equal(anon.status(),401)
 for(const actor of [f.learner,f.tutor])await f.get(actor,path,403)
}
async function outage(actor,ui,api,action) {
 const requestId='qa-'+randomUUID().slice(0,8),page=actor.page
 const target=u=>u.pathname===api
 let intercepted=0
 await page.route(target,route=>{intercepted++;return route.fulfill({status:500,json:{code:'INTERNAL_ERROR',message:'Temporary issue',requestId}})})
 try{
 await page.goto(ui)
 if(action)await action(page)
 await page.getByText(requestId,{exact:false}).first().waitFor({state:'visible',timeout:7500})
 assert(intercepted>0)
 assert(!/Chế độ Demo|Dữ liệu mẫu|Dữ liệu demo|TEST MONEY|INTERNAL_DRAFT_NOTICE/i.test(await page.locator('body').innerText()))
 }finally{await page.unroute(target)}
}
test('API-019 dashboard SQL counts and months, RBAC, UI 500, request identifier',async()=>{
 const path='/api/admin/dashboard',p=admin.page
 await guard(path)
 const r=f.responseFor(p,'GET',path);await p.goto('/admin/dashboard')
 const res=await r;assert.equal(res.status(),200);assert.match(res.headers()['content-type'],/application\/json/)
 const b=await res.json();assert.equal(b.source,'database');assert.equal(b.timezone,'UTC')
 assert(Array.isArray(b.months)&&b.months.length>0)
 const {rows:[row]}=await f.db.query("select count(*) filter(where role='tutor')::int tutors, count(*) filter(where role='learner')::int learners, count(*) filter(where role in ('tutor','learner') and status='active')::int active from public.users")
 for(const k of Object.keys(row))assert.equal(b.counts[k],row[k])
 await p.locator('.admin-summary .stat-item strong').first().waitFor()
 assert.deepEqual(await p.locator('.admin-summary .stat-item strong').allTextContents(),Object.values(b.counts).map(String))
 await outage(admin,'/admin/dashboard',path)
})
for(const [id,root,url,owner] of [
 ['057','/api/admin/users','/admin/users','admin'],['041','/api/admin/post-settlement-support','/admin/appeals','admin'],['104','/api/post-settlement-support','/appeals','learner']
]){
 test('API-'+id+' GET contract, auth, filter boundaries and 500 UI recovery',async()=>{
 const a=owner==='admin'?admin:f.learner
 if(owner==='admin')await guard(root);else {assert.equal((await guest.request.get(root)).status(),401);await f.get(admin,root,403)}
 const bad=['page=0','page=10001','limit=0','limit=51','order=invalid','from=not-date','to=2026-01-01','unknown=z','from=2020-01-01T00:00:00Z&to=2035-01-01T00:00:00Z','from=2026-01-10T00:00:00Z&to=2026-01-09T00:00:00Z']
 if(id==='057')bad.push('status=unknown','role=admin','search='+'a'.repeat(101))
 for(const query of bad)await f.get(a,root+'?'+query,400)
 for(const [page,limit,order] of [[1,1,'asc'],[10000,50,'desc']]){
 const body=await f.get(a,root+'?page='+page+'&limit='+limit+'&order='+order+'&from='+new Date(Date.now()-86400000).toISOString()+'&to='+new Date(Date.now()+86400000).toISOString()+(id==='057'?'&role=learner&status=active&search='+encodeURIComponent('Học viên'):''))
 assert.equal(body.meta.page,page);assert.equal(body.meta.limit,limit);assert(Array.isArray(body.data)&&body.data.length<=limit)
 if(page===10000)assert.equal(body.data.length,0)
 }
 await outage(a,url,root,id==='104'?page=>page.getByTestId('user-support-panel').getByRole('button',{name:'Mở hỗ trợ sau quyết toán',exact:true}).click({timeout:7000}):undefined)
 })
}
test('API-058 detail returns correct account, missing ID 404, role denial, UI 500',async()=>{
 const path='/api/admin/users/'+f.learner.id
 await guard(path);await f.get(admin,'/api/admin/users/'+randomUUID(),404)
 const b=await f.get(admin,path);assert.equal(b.id,f.learner.id);assert.equal(b.role,'learner')
 await outage(admin,'/admin/users',path,p=>p.locator('tbody tr').filter({hasText:f.learner.id}).getByRole('button',{name:'Xem',exact:true}).click({timeout:5000}))
})
test('API-042 and API-105 absent IDs are private, missing session 401',async()=>{
 for(const [actor,path] of [[admin,'/api/admin/post-settlement-support/'],[f.learner,'/api/post-settlement-support/']]){
 const target=path+randomUUID()
 assert.equal((await guest.request.get(target)).status(),401)
 await f.get(actor,target,404)
 }
 await guest.close()
})
