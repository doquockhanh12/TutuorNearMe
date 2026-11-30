// Source-derived coverage inventory. Presence of source or OpenAPI never implies runtime PASS.
import ts from 'typescript';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../../..');
const rel=p=>relative(root,p).replaceAll('\\','/');
const read=p=>readFileSync(p,'utf8');
function files(dir,predicate){return readdirSync(dir,{withFileTypes:true}).flatMap(x=>x.isDirectory()?['node_modules','generated','dist'].includes(x.name)?[]:files(resolve(dir,x.name),predicate):predicate(x.name)?[resolve(dir,x.name)]:[]);}
const output=resolve(root,'docs/api/full-api-conformance.json');
const outputArgument=process.argv.find(arg=>arg.startsWith('--output='))?.slice('--output='.length);
const architectureOnly=process.argv.includes('--architecture-only');
const previous=architectureOnly?JSON.parse(read(output)):null;
const architectureDirs=['auth','lessons','payments','post-settlement-support'];
const architectureOperations=new Set([
 'AuthController_getMe','AuthController_login','AuthController_refresh','AuthOnboardingController_activate','AuthRealtimeController_stream',
 'PaymentsController_create','PaymentsController_list','PaymentsController_detail','PaymentsController_process','PaymentsController_payosWebhook',
 'PostSettlementSupportController_detail','AdminPostSettlementSupportController_detail',
 'AdminPostSettlementSupportController_proposeLegal','AdminPostSettlementSupportController_reviewLegal',
 'LessonMaterialsController_submitHomework','LessonMaterialsController_listHomework','LessonMaterialsController_downloadHomework',
 'LessonMaterialsController_list','LessonMaterialsController_upload',
 'LessonMaterialsController_saveHomeworkGrade',
]);
const codeDirs=architectureOnly?architectureDirs.map(dir=>resolve(root,'apps/api/src',dir)):[resolve(root,'apps/api/src')];
const source=codeDirs.flatMap(dir=>files(dir,n=>n.endsWith('.ts')&&!n.endsWith('.spec.ts')));
const testDirs=architectureOnly?codeDirs:[...codeDirs,resolve(root,'apps/api/test')];
const tests=testDirs.flatMap(dir=>files(dir,n=>n.endsWith('.spec.ts')));
const frontend=architectureOnly?[]:files(resolve(root,'apps/web/src'),n=>/\.(jsx?|tsx?)$/.test(n));
const openapi=JSON.parse(read(resolve(root,'docs/api/openapi.json')));
const classes=new Map(), controllers=[], jobs=[];
const decorators=node=>(ts.getDecorators(node)||[]).map(d=>({name:ts.isCallExpression(d.expression)?d.expression.expression.getText():d.expression.getText(),args:ts.isCallExpression(d.expression)?d.expression.arguments.map(x=>ts.isStringLiteral(x)?x.text:x.getText()):[]}));
const name=node=>node.name?.getText();
const key=(c,m)=>`${c}.${m}`;
for(const file of source){const ast=ts.createSourceFile(file,read(file),ts.ScriptTarget.Latest,true);
 for(const node of ast.statements)if(ts.isClassDeclaration(node)&&node.name){
  const ctor=node.members.find(ts.isConstructorDeclaration), dependencies=new Map(ctor?.parameters.map(p=>[p.name.getText(),p.type?.getText()])||[]);
  const methods=new Map(node.members.filter(ts.isMethodDeclaration).map(m=>[name(m),{body:m.body?.getText()||'',node:m,file,deps:dependencies}]));
  classes.set(node.name.text,{file,methods,deps:dependencies});
  if(decorators(node).some(d=>d.name==='Controller'))controllers.push({node,file,methods,deps:dependencies});
  for(const [method,m]of methods)if(/setInterval\(|startWorker\(|\.unref\(|onModuleInit/.test(m.body)||method==='onModuleInit')jobs.push({handler:key(node.name.text,method),file:rel(file),calls:[],kind:'BACKGROUND_REVIEW_REQUIRED'});
 }
}
function trace(className,method,seen=new Set()){const id=key(className,method);if(seen.has(id)||seen.size>120)return [];seen.add(id);
 const c=classes.get(className),m=c?.methods.get(method);if(!m)return [];
 const result=[{id,file:rel(m.file),body:m.body}];
 for(const match of m.body.matchAll(/this\.([\w]+)(?:\.([\w]+))?\s*\(/g)){
  const targetClass=match[2]?c.deps.get(match[1]):className,targetMethod=match[2]||match[1];
  if(targetClass)result.push(...trace(targetClass,targetMethod,seen));
 }return result;
}
const normal=p=>('/'+p.replace(/^\/api\/?/,'').replace(/\$\{[^}]*\}|\{[^}]*\}|:[\w]+/g,'{}')).replace(/\/{2,}/g,'/').replace(/\/$/,'');
const frontendRefs=new Map();
for(const file of frontend){const ast=ts.createSourceFile(file,read(file),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 function walk(node){let value;if(ts.isStringLiteralLike(node))value=node.text;else if(ts.isTemplateExpression(node))value=node.head.text+node.templateSpans.map(s=>'${param}'+s.literal.text).join('');
  if(value?.startsWith('/')){const path=normal(value.split('?')[0]);if(!frontendRefs.has(path))frontendRefs.set(path,new Set());frontendRefs.get(path).add(rel(file));}ts.forEachChild(node,walk);}
 walk(ast);
}
const evidence=tests.map(file=>({file:rel(file),text:read(file)}));
const specFor=(module,route)=>module==='post-settlement-support'?'4.10 / 4.14 / 4.15 / 4.19 (separate post-settlement support intake)':module==='auth'?'Existing Auth contract; spec has no dedicated Auth policy':route.includes('tutors')?'1.1–1.3 / 2.2–2.4':module==='classes'||module==='requests'||module==='offerings'?'1.5–1.10 / 2.5–2.8':module==='lessons'?'1.10 / 2.3':module==='wallet'||module==='payments'?'1.11 / 2.9 / 3.8':module==='messaging'?'1.12 / 2.10':module==='admin'||module==='super-admin'||module==='appeals'?'3.1–3.9 (headings only; preserve evidenced domain)':module==='learners'||module==='users'?'1.4': 'Existing auxiliary contract; no new policy inferred';
const endpoints=[];
for(const {node,file,methods}of controllers){const dec=decorators(node),prefix=dec.find(d=>d.name==='Controller')?.args[0]||'',cName=node.name.text;
 for(const [handler,m]of methods){const ds=decorators(m.node);
  for(const route of ds.filter(d=>['Get','Post','Put','Patch','Delete','Head','Options','All','Sse'].includes(d.name))){
   const path=('/api/'+prefix+'/'+(route.args[0]||'')).replace(/\/{2,}/g,'/').replace(/\/$/,'').replace(/:([\w]+)/g,'{$1}');
   const method=route.name==='Sse'?'GET':route.name.toUpperCase(),operation=openapi.paths[path]?.[method.toLowerCase()];
   if(architectureOnly&&!architectureOperations.has(operation?.operationId))continue;
   const old=previous?.endpoints.find(e=>e.method===method&&e.route===path);
   const chain=trace(cName,handler),body=chain.map(x=>x.body).join('\n');
   const module=rel(file).split('/')[3],kyc=module==='identity'||rel(file).includes('/admin/identity/');
   const roles=ds.find(d=>d.name==='Roles')?.args??dec.find(d=>d.name==='Roles')?.args??operation?.['x-roles']??[];
   const sql=[...new Set([...body.matchAll(/\b(?:tnm_private|public)\.[a-z_][a-z_0-9]*(?=\s*\()/g)].map(x=>x[0]))];
   const tables=[...new Set([...body.matchAll(/\b(?:prisma|tx|db)\.([a-z_][a-z_0-9]*)\.(?:find\w+|create\w*|update\w*|delete\w*|count|aggregate|groupBy)\b/g)].map(x=>x[1]))];
   const testCandidates=evidence.filter(t=>t.text.includes(cName)||chain.some(x=>t.text.includes(x.id.split('.')[0]))||t.text.includes(path)).map(t=>t.file);
   endpoints.push({method,route:path,module,controller:cName,handler,source:rel(file),services:chain.filter(x=>x.id!==key(cName,handler)).map(x=>({handler:x.id,file:x.file})),
    dto:m.node.parameters.map(p=>({name:p.name.getText(),type:p.type?.getText()||'inferred',decorators:decorators(p)})),
    auth:{roles,guards:ds.filter(d=>d.name==='UseGuards').concat(dec.filter(d=>d.name==='UseGuards')),global:'AuthModule global JWT/session/Roles/CSRF/Throttle; endpoint runtime verification pending',ownership:'Service/query/SQL manual review required; not established by decorator'},
    db:{tables,functions:sql,rlsGrants:'Live metadata and restricted-role execution required'},businessRule:
      architectureOnly&&module==='auth'?'4.15 / 4.19 (Auth V5 role, grant and session binding)':
        architectureOnly&&module==='payments'?'4.13.2 (payment admission and reconciliation)':specFor(module,path),
    frontendCallers:old?.frontendCallers??[...(frontendRefs.get(normal(path))||[])],
    dataContract:{parameters:operation?.parameters||[],requestBody:operation?.requestBody||null,success:Object.fromEntries(Object.entries(operation?.responses||{}).filter(([s])=>s.startsWith('2')))},
    errorContract:Object.keys(operation?.responses||{}).filter(s=>s.startsWith('4')||s.startsWith('5')),
    performance:{boundedQueries:/pagination\(|\btake\s*:|\bLIMIT\s+[\d$]/i.test(body),transaction:/\$transaction|withMutationReceipt/.test(body),review:'Static hints only; representative-data query count/plan pending'},
    security:{review:'Not established by schema presence; auth/IDOR/CSRF evidence required'},
    tests:{candidates:testCandidates,coverage:'Candidate files, not proof of execution or individual endpoint coverage'},
    openapi:operation?.operationId||null,status:kyc?'EXCLUDED_KYC':'BLOCKED',blockers:kyc?[]:['Runtime DB and HTTP evidence not yet established'],deprecated:operation?.deprecated||false});
  }
 }
}
endpoints.sort((a,b)=>a.route.localeCompare(b.route)||a.method.localeCompare(b.method));
const migrations=files(resolve(root,'supabase/migrations'),n=>n.endsWith('.sql')&&(!architectureOnly||/^(?:202611291(?:33000|34000|35000|36000)|2026113009(?:00|10|20|30)00)_/.test(n))).sort().map(file=>({version:file.split(/[\\/]/).at(-1).split('_')[0],file:rel(file),sha256:createHash('sha256').update(readFileSync(file)).digest('hex'),
 functions:[...read(file).matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+([\w.]+)\s*\(/gi)].map(m=>m[1]),
 dependencies:[...new Set([...read(file).matchAll(/\b(?:tnm_private|public)\.[a-z_][a-z_0-9]*\s*\(/g)].map(m=>m[0].replace(/\s*\($/,'')))],
 kycSpecific:/identity|idv01/.test(file.split(/[\\/]/).at(-1))}));
const protectedKyc=source.filter(file=>rel(file).includes('/identity/')||rel(file).includes('/authorization/')).map(file=>({file:rel(file),sha256:createHash('sha256').update(readFileSync(file)).digest('hex')}));
const finalEvidence=resolve(root,'docs/api/conformance-final-results.json');
const evidenceFile=existsSync(finalEvidence)?finalEvidence:resolve(root,'docs/api/conformance-unit-results.json');
const unitResults=existsSync(evidenceFile)?JSON.parse(read(evidenceFile)):null;
const boundaryFile=resolve(root,'docs/api/conformance-auth-boundaries.json');
const boundaryResults=existsSync(boundaryFile)?JSON.parse(read(boundaryFile)):unitResults;
const boundary=boundaryResults?.testResults?.find(r=>r.name.replaceAll('\\','/').endsWith('/auth-admin-conformance.http.spec.ts'));
for(const endpoint of endpoints){
 const path=endpoint.route.replace(/\{[^}]+\}/g,'22222222-2222-4222-8222-222222222222');
 const test=boundary?.assertionResults?.find(t=>t.title.startsWith(`${endpoint.method.toLowerCase()} ${path} `)||t.title.startsWith(`'${endpoint.method.toLowerCase()}' '${path}' `));
 endpoint.implementationStatus='SOURCE_PRESENT';
 endpoint.verificationLayers={openapi:endpoint.openapi?'RECONCILED':'MISSING',
  localAuthBoundary:endpoint.status==='EXCLUDED_KYC'?'EXCLUDED_KYC':test?.status==='passed'?'TEST_VERIFIED_MOCKED_ADAPTERS':'NOT_VERIFIED',
  businessHttp:'NOT_VERIFIED_AS_COMPLETE',stagingBusiness:'NOT_RUN',production:'NOT_VERIFIED'};
 if(test?.status==='passed')endpoint.tests.authBoundary={file:'apps/api/test/auth-admin-conformance.http.spec.ts',name:test.fullName,result:'PASS',
  scope:'Real guards with injected JWT/session/account adapters; no successful DB-backed business action is established'};
}
const merge=(base,updates,id)=>[...new Map([...base,...updates].map(entry=>[id(entry),entry])).values()];
const endpointKey=e=>`${e.method} ${e.route}`;
const current=previous?merge(previous.endpoints,endpoints,endpointKey):endpoints;
const sourceKeys=new Set(current.map(endpointKey));
assert(current.length>0&&controllers.length>0,'No controllers discovered');
if(architectureOnly)assert.equal(endpoints.length,architectureOperations.size,'Incomplete architecture inventory');
assert.equal(sourceKeys.size,current.length,'Duplicate method/route in controller inventory');
assert(current.every(e=>(e.route==='/api'||e.route.startsWith('/api/'))&&e.source&&e.controller&&e.handler),'Incomplete endpoint inventory');
const metadataOnly=Object.entries(openapi.paths).flatMap(([path,item])=>Object.keys(item).filter(m=>['get','post','put','patch','delete','head','options'].includes(m)).map(m=>`${m.toUpperCase()} ${path}`)).filter(k=>!sourceKeys.has(k));
const currentMigrations=previous?merge(previous.migrations,migrations,m=>m.version):migrations;
const result={generatedAt:new Date().toISOString(),basis:previous?.basis??'Current controllers + recursive class call graph + OpenAPI + frontend syntax; every inference requires domain review. No arbitrary PASS.',
 counts:{controllers:previous?new Set(current.map(e=>e.controller)).size:controllers.length,endpoints:current.length,excludedKyc:current.filter(e=>e.status==='EXCLUDED_KYC').length,metadataOnly:metadataOnly.length,migrations:currentMigrations.length},
 reconciliation:{metadataOnly,missingOpenapi:current.filter(e=>!e.openapi).map(endpointKey),duplicates:[]},
 endpoints:current.sort((a,b)=>a.route.localeCompare(b.route)||a.method.localeCompare(b.method)),
 jobs:previous?merge(previous.jobs,jobs,j=>j.handler):jobs,migrations:currentMigrations,protectedKyc:previous?.protectedKyc??protectedKyc};
const destination=outputArgument?resolve(outputArgument):output;
writeFileSync(destination,JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({output:destination,...result.counts,reconciliation:result.reconciliation}));
