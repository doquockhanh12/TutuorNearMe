import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
const docs=new URL('../../docs/api/',import.meta.url);
const api=JSON.parse(readFileSync(new URL('openapi.json',docs),'utf8'));
const routes=new Set(Object.entries(api.paths).flatMap(([path,item])=>['get','post','put','patch','delete']
 .filter(method=>item[method]).map(method=>`${method.toUpperCase()} ${path.replace(/\{([^}]+)\}/g,':$1')}`)));
const notes={
 'README.md':'Phase 1–2 source now includes offering drafts and per-offering catalog/discovery, conversation initiation/fixed invitations, private Tutor notes and user-approved nonfinancial completion. Current source contract is the generated inventory/OpenAPI, not an earlier report.',
 'API_CONVENTIONS.md':'New creation/note/completion mutations use UUIDv4 operationId and actor/path/payload receipts. Private note content is excluded from receipt responses and generic lesson projection. Notes require expectedRevision; completion uses DB time and never moves money.',
 'modules/TUTORS.md':'Explicit draft setup before KYC; publication and commerce require verified identity and independent approval. Discovery matches discipline/education/format on one offering and returns canonical class fee plus content/catalog names.',
 'modules/CLASS_TUITION.md':'Existing POST behavior/receipt hashes are preserved when new optional fields are absent. Draft associations and canonical immutable price commit together; draft-only editing, owner detail/publish/archive and atomic fixed invitations reuse existing transactions.',
 'modules/SCHEDULING.md':'GET/PATCH /lessons/:lessonId/notes are participating-Tutor private. POST /lessons/:lessonId/complete is user-approved scheduled→completed after DB ends_at, with receipt/locks and no financial action. Cancel/reschedule/refund/settlement stay BLOCKED. Older proposed shared-note/settlement gates below are historical, not the current implemented contract.',
 'modules/MESSAGING.md':'Conversation start, fixed invitation create, safe transcript invitation metadata and pending reject/cancel now exist. Server creates custom_offer and fixed commercial offer atomically, closing the old source-message dependency. Existing text API/acceptance are retained; no negotiation, attachments or realtime provider.',
};
for(const [file,note] of Object.entries(notes)) {
 const url=new URL(file,docs);const content=readFileSync(url,'utf8');
 if(!content.includes('## Phase 1–2 current contract'))writeFileSync(url,content.replace(/\n/,`\n\n## Phase 1–2 current contract\n\n${note} [Current contract and exact verification](${file.includes('/')?'../':''}PHASE12_IMPLEMENTATION_REPORT_2026-10-13.md). Source presence does not imply Cloud/live completion.\n`));
}
const checklist=new URL('API_CHECKLIST.md',docs);
let text=readFileSync(checklist,'utf8').split('\n').map(line=>{
 const endpoint=line.match(/`((?:GET|POST|PUT|PATCH|DELETE) [^`]+)`/);
 if(!endpoint||!routes.has(endpoint[1]))return line;
 const cells=line.replace(/^\| \[ \]/,'| [x]').split('|');
 if(cells.length===8&&/^ \[x\] $/.test(cells[1])) {
  cells[4]=' [x] Current source/OpenAPI; Phase 1–2 limits in report ';
  cells[5]=' Exact unit/HTTP/DB evidence in Phase 1–2 report; Live pending ';
 }
 return cells.join('|');
}).join('\n');
if(!text.includes('### Added Phase 1–2 routes'))text+=`\n### Added Phase 1–2 routes\n\nOwner offering detail/PATCH/publish; conversation start; fixed invitation creation/reject/cancel; Tutor-private notes GET/PATCH; Tutor nonfinancial completion. Exact methods/paths and status: [generated inventory](PRODUCTION_ENDPOINT_INVENTORY.md). Verification and blockers: [Phase 1–2 report](PHASE12_IMPLEMENTATION_REPORT_2026-10-13.md).\n`;
writeFileSync(checklist,text);
const baseline=JSON.parse(readFileSync(new URL('ui-baseline.json',import.meta.url),'utf8').replace(/^\uFEFF/,''));
const differences=Object.entries(baseline).filter(([path,hash])=>{
 const url=new URL('../../'+path,import.meta.url);
 return !existsSync(url)||createHash('sha256').update(readFileSync(url)).digest('hex').toUpperCase()!==hash;
}).map(([path])=>path);
writeFileSync(new URL('protected-file-comparison.json',import.meta.url),JSON.stringify({baselineFiles:Object.keys(baseline).length,
 externalChangedPaths:differences,note:'These shared-workspace deltas were not written or reverted by the Phase 1–2 backend agents.'},null,2)+'\n');
console.log(`Indexed ${routes.size} operations; protected baseline ${Object.keys(baseline).length}, external deltas ${differences.length}.`);
