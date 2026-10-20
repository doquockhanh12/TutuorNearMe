// One-time, fail-closed Staging Storage cleanup. No secrets or user content persisted.
const ref='axluynjbepziayabjlnv';
const bucket='lesson-evidence-private';
const base='https://'+ref+'.supabase.co/storage/v1';
const serviceKey=process.env.TNM_STAGING_SERVICE_ROLE_KEY;
if(!serviceKey)throw new Error('Missing staging service role key; refusing cleanup');
const headers={apikey:serviceKey,Authorization:'Bearer '+serviceKey,'Content-Type':'application/json'};
async function call(path,method,body){
 const res=await fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(25000)});
 const raw=await res.text();let data;try{data=raw?JSON.parse(raw):null}catch{data={message:'unparseable response'}}
 if(!res.ok)throw new Error(method+' Storage API HTTP '+res.status+': '+String(data?.message||data?.error||'error').slice(0,160));
 return data;
}
async function buckets(){
 const data=await call('/bucket','GET');
 if(!Array.isArray(data))throw new Error('Invalid Storage bucket listing');
 return data;
}
async function list(prefix=''){
 const data=await call('/object/list/'+bucket,'POST',{prefix,limit:100,offset:0,sortBy:{column:'name',order:'asc'}});
 if(!Array.isArray(data)||data.length>=100)throw new Error('Invalid or paginated Storage listing for '+(prefix?'nested':'root'));
 return data;
}
async function enumerate(prefix='',depth=0,acc=[]){
 if(depth>5)throw new Error('Unexpected deep Storage folders');
 const items=await list(prefix);
 for(const item of items){
  if(!item.name||item.name==='.'||item.name==='..'||item.name.includes('/'))throw new Error('Unexpected storage path');
  if(item.id)acc.push(prefix+item.name);
  else await enumerate(prefix+item.name+'/',depth+1,acc);
 }
 return acc;
}
const initialBuckets=await buckets();
if(initialBuckets.length!==1||initialBuckets[0]?.name!==bucket)throw new Error('Expected only the target Storage bucket; no changes performed.');
const files=await enumerate();
if(files.length!==19||new Set(files).size!==19)throw new Error('Expected 19 unique legacy evidence objects, found '+files.length+'. No changes performed.');
let deleted=0;
for(const file of files){
 const path=file.split('/').map(encodeURIComponent).join('/');
 await call('/object/'+encodeURIComponent(bucket)+'/'+path,'DELETE');
 deleted++;
}
const remaining=await enumerate();
if(remaining.length!==0)throw new Error('Storage cleanup incomplete: removed='+deleted+', remaining='+remaining.length);
await call('/bucket/'+encodeURIComponent(bucket),'DELETE');
const finalBuckets=await buckets();
if(finalBuckets.length!==0)throw new Error('Storage bucket cleanup incomplete: buckets_remaining='+finalBuckets.length);
console.log('STAGING_STORAGE_EVIDENCE_PURGE_VERIFIED objects_removed='+deleted+' objects_remaining=0 buckets_remaining=0 project='+ref);
