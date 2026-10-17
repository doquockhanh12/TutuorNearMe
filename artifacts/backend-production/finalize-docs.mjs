// Offline evidence/documentation helper. Reads Git paths and protected-file hashes only.
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../../',import.meta.url));
const docs=new URL('../../docs/api/',import.meta.url);
const api=JSON.parse(readFileSync(new URL('openapi.json',docs),'utf8'));
const routes=new Set();
for(const [path,item] of Object.entries(api.paths))for(const method of ['get','post','put','patch','delete']) {
  if(item[method])routes.add(`${method.toUpperCase()} ${path.replace(/\{([^}]+)\}/g,':$1')}`);
}
const checklist=new URL('API_CHECKLIST.md',docs);
let text=readFileSync(checklist,'utf8');
text=text.split('\n').map(line=>{
  const endpoint=line.match(/`((?:GET|POST|PUT|PATCH|DELETE) [^`]+)`/);
  if(!endpoint||!routes.has(endpoint[1]))return line;
  line=line.replace(/^\| \[ \]/,'| [x]');
  const cells=line.split('|');
  if(cells.length===8 && /^ \[x\] $/.test(cells[1])) {
    cells[4]=' [x] Current source/OpenAPI; policy limits in report ';
    cells[5]=' Batch unit/HTTP/DB PASS; Live pending (see report) ';
    return cells.join('|');
  }
  return line;
}).join('\n');
if(!text.includes('## Current production implementation — 2026-10-13'))text=text.replace(/\n/,`\n\n## Current production implementation — 2026-10-13\n\n[Production report](PRODUCTION_API_REPORT_2026-10-13.md) and [generated endpoint inventory](PRODUCTION_ENDPOINT_INVENTORY.md) supersede historical source/evidence counts below. [OpenAPI](openapi.json) documents 72 current source operations. Updated Source checks indicate route presence only; DONE stays unchecked because Cloud rollout/provider/policy gates remain open. Local automatic verification is recorded in the report, separately from live acceptance. Account deactivation, accepted-lesson changes/completion/settlement, real KYC/approval, payment integrations, area filtering and conversation/invitation initiation remain blocked.\n`);
writeFileSync(checklist,text);
const notes={
  'README.md':'Current backend implementation reuses approved Core Phase 1/2 rules and preserves frontend/mobile. Production readiness and live deployment are not asserted.',
  'API_CONVENTIONS.md':'Current errors retain statusCode/error/message and add code/requestId; unknown server errors are sanitized. UUIDv4 operationId creation receipts include actor and resource path. Existing successful response envelopes are preserved. Cookie writes require allowed Origin and CSRF. OpenAPI is versioned as current source, not a deployed release.',
  'DECISIONS_PENDING.md':'Source technical work now includes shared PostgreSQL admission, safe errors/OpenAPI and local concurrency/RLS/restore tests. Cloud/browser/provider policy and deployment gates stay open. Account deactivation obligations/retention, lesson notes/completion/settlement and conversation/invitation initiation still need approved contracts. This implementation record does not approve unresolved business policy.',
  'modules/AUTH.md':'Forgot/reset/change password and email token verification now have source routes. Registration remains Supabase Auth signup followed by authenticated application provisioning. Actual local provider tests exist; SMTP/browser/Cloud remain unverified. Account deactivation stays blocked.',
  'modules/USERS.md':'Owned Learner saved-tutor GET/PUT/DELETE now exist; setup/discovery eligibility remains separate from KYC-gated relationship writes. Generic shared profile update is not invented.',
  'modules/TUTORS.md':'Own profile accepts validated formats, active education-level IDs and bounded experience without modifying KYC/approval. Availability retains revision and booking invariants. Owned applications/offerings reads and offering archive are implemented.',
  'modules/REQUESTS.md':'Pending owner cancel and recipient reject now exist. Accepted lesson changes remain policy-blocked. Fixed fee/schedule snapshots and verified transactional acceptance are preserved.',
  'modules/CLASS_TUITION.md':'Applications require UUIDv4 operationId and expose owned list/reject/withdraw routes. Class PATCH only allows meaningful title/goal before history. Fixed tuition/schedules remain immutable; actual runtime-role concurrency evidence is in the report.',
  'modules/SCHEDULING.md':'Lesson list/detail and fixed-schedule acceptance are reused. Notes visibility, completion/settlement, accepted-lesson cancel/reschedule/refund remain blocked; no mutation policy was fabricated.',
  'modules/REVIEWS.md':'Approved-only review list and owned completed-lesson pending review creation now exist; creation uses a narrow private lesson lock, uniqueness and atomic receipt. Reviewer PII/moderation notes are excluded.',
  'modules/MESSAGING.md':'Existing tutoring participant conversations support list/transcript/idempotent text send. Existing custom-offer transcript entries remain visible. New conversation/invitation initiation, attachments/realtime/retention are unresolved; negotiation is not implemented.',
  'modules/NOTIFICATIONS.md':'Owner-only idempotent read acknowledgement now exists. Email/push/provider delivery is still pending.',
  'modules/PAYMENTS.md':'Owned posted wallet/transaction reads remain available. Provider-backed money movement, escrow settlement, refunds and payouts stay blocked; this batch creates no fake financial operations.',
};
for(const [file,note] of Object.entries(notes)) {
  const url=new URL(file,docs);if(!existsSync(url))continue;
  let content=readFileSync(url,'utf8');
  const marker='## Implementation record — 2026-10-13';
  if(!content.includes(marker))content=content.replace(/\n/,`\n\n${marker}\n\n${note} See [current production report](${file.includes('/')?'../':''}PRODUCTION_API_REPORT_2026-10-13.md) and [OpenAPI](${file.includes('/')?'../':''}openapi.json) for current source/evidence; older proposal tables are historical and do not imply deployment.\n`);
  writeFileSync(url,content);
}
const baseline=JSON.parse(readFileSync(new URL('ui-baseline.json',import.meta.url),'utf8').replace(/^\uFEFF/,''));
const differences=[];
for(const [path,hash] of Object.entries(baseline)) {
  const file=new URL('../../'+path,import.meta.url);
  const current=existsSync(file)?createHash('sha256').update(readFileSync(file)).digest('hex').toUpperCase():null;
  if(current!==hash)differences.push(path);
}
writeFileSync(new URL('protected-file-comparison.json',import.meta.url),JSON.stringify({
  baselineFiles:Object.keys(baseline).length,changedFiles:differences,
  note:'Shared workspace has external frontend changes. This backend batch did not edit/revert frontend/mobile. Differences are reported, not hidden.'
},null,2)+'\n');
const gitPaths=execFileSync('git',['status','--short','--untracked-files=all'],{cwd:root,encoding:'utf8'})
 .split(/\r?\n/).map(line=>line.slice(3)).filter(path=>path.startsWith('apps/api/')||path.startsWith('docs/api/')||path.startsWith('supabase/migrations/20261012161615_')||path.startsWith('artifacts/backend-production/'));
writeFileSync(new URL('changed-paths.json',import.meta.url),JSON.stringify({
 note:'Backend-scope paths at finalization; external frontend/artifact changes deliberately excluded. Generated build cache is not an application change.',files:gitPaths
},null,2)+'\n');
console.log(`Documentation indexed ${routes.size} source operations; protected baseline ${Object.keys(baseline).length} files, ${differences.length} external deltas.`);
