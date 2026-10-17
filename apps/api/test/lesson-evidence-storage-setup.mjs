import fs from 'node:fs';import assert from 'node:assert/strict';import dotenv from 'dotenv';
const e=dotenv.parse(fs.readFileSync(new URL('../.env',import.meta.url)));
assert.equal(new URL(e.SUPABASE_URL).hostname,'axluynjbepziayabjlnv.supabase.co');
assert.ok(e.SUPABASE_SERVICE_ROLE_KEY,'Server-only Storage credential required');
const headers={apikey:e.SUPABASE_SERVICE_ROLE_KEY,Authorization:`Bearer ${e.SUPABASE_SERVICE_ROLE_KEY}`,'Content-Type':'application/json'};
const bucket='lesson-evidence-private',url=`${e.SUPABASE_URL}/storage/v1/bucket`;
let r=await fetch(`${url}/${bucket}`,{headers,signal:AbortSignal.timeout(15000)});
if(r.status===404||r.status===400){
 r=await fetch(url,{method:'POST',headers,body:JSON.stringify({id:bucket,name:bucket,public:false,file_size_limit:5242880,allowed_mime_types:['image/png']}),signal:AbortSignal.timeout(15000)});
 assert.ok(r.ok,`Private bucket creation HTTP ${r.status}`);
 r=await fetch(`${url}/${bucket}`,{headers,signal:AbortSignal.timeout(15000)});
}
assert.ok(r.ok,`Storage bucket preflight HTTP ${r.status}`);
const b=await r.json();assert.equal(b.public,false);assert.equal(Number(b.file_size_limit),5242880);
assert.deepEqual(b.allowed_mime_types,['image/png']);
console.log('PASS Staging private evidence bucket; 5 MiB; PNG only; no public access');
