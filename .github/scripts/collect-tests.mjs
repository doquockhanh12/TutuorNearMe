// Convert local test outputs to an allowlisted format before uploading evidence.
// Tests and worker output can contain private data. Never upload traces, error text or stdout.
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { join, relative, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = fileURLToPath(new URL('../../',import.meta.url));
const mandatory = JSON.parse(readFileSync(new URL('./staging-cases.json', import.meta.url)));
const special = new Set(Object.values(mandatory).flat());
export function inventory() {
  return execFileSync('git',['ls-files','-z'],{cwd:root, encoding:'utf8',maxBuffer:16*1024*1024})
    .split('\0').filter(f=>/\.(?:e2e-spec|spec|test)\.[cm]?[jt]sx?$/.test(f)).sort();
}
const clean = name => String(name)
  .replace(/(?:postgres(?:ql)?|https?):\/\/[^\s"']+/gi,'[URL]')
  .replace(/(?:eyJ|gh[pousr]_|sb_secret_)\S+/g,'[redacted]')
  .replace(/[\w.%+-]+@[\w.-]+\.[a-z]{2,}/ig,'[email]')
  .replace(/\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/ig,'[UUID]')
  .replace(/\b\d{10,13}\b/g,'[id]')
  .slice(0,500);
function normalizeFile(name) {
  return (isAbsolute(name)?relative(root,name):name).replaceAll('\\','/');
}
export function collect(dir,job) {
  const files = new Set(inventory());
  const rows = [], errors = [];
  const add = (file, name, status, ms) => {
    const path = normalizeFile(file);
    if (!files.has(path)) throw Error('Invalid test path');
    if (!name) throw Error('Missing test name');
    rows.push([path,clean(name),['passed','skipped','failed'].includes(status)?status:'failed',
      Number.isFinite(ms)?Math.max(0,Math.round(ms)):0]);
  };
  function vitest(data, source) {
    const profile = { 'auth.json':'auth','db.json':'db','security-v1-real-scan.json':'scan' }[source];
    if (!data.testResults?.length) throw Error('No Vitest results');
    if (data.numFailedTestSuites || data.numFailedTests || data.success === false) errors.push('Vitest reported failures');
    for (const suite of data.testResults) {
      if (!suite.assertionResults?.length || suite.status==='failed') errors.push('Empty or failed suite');
      for (const test of suite.assertionResults) {
        const key = normalizeFile(suite.name).split('/').at(-1)+' / '+test.fullName;
        if (source==='backend.json' && special.has(key) && ['pending','skipped'].includes(test.status)) continue;
        // Shared DB cases already contribute through the main backend suite.
        if (profile==='db' && !mandatory.db.includes(key) && test.status==='passed') continue;
        add(suite.name,test.fullName,test.status==='pending'?'skipped':test.status,test.duration);
      }
    }
  }
  function playwright(data) {
    if(!data.suites?.length || data.errors?.length) errors.push('Playwright suite error');
    const walk=(suite,parents=[])=>{
      for (const spec of suite.specs || []) {
        const name=spec.file || suite.file;
        const path=normalizeFile(name);
        const matches = files.has(path) ? [path] : [...files].filter(f=>f.startsWith('apps/web/') && f.endsWith('/'+path));
        if(matches.length!==1 || !spec.tests?.length) throw Error('Unmapped Playwright case');
        for (const test of spec.tests) {
          const result=test.results?.at(-1);
          const status=result?.status==='skipped'?'skipped':
            result?.status==='passed' && test.status==='expected' && test.expectedStatus==='passed'?'passed':'failed';
          add(matches[0],[...parents,spec.title,test.projectName].filter(Boolean).join(' › '),status,result?.duration);
        }
      }
      for(const sub of suite.suites||[]) walk(sub,[...parents,sub.title]);
    };
    for(const suite of data.suites) walk(suite);
  }
  for (const entry of readdirSync(dir,{withFileTypes:true})) {
    const name=entry.name;
    if(!entry.isFile()||!/\.(json|jsonl)$/.test(name)) continue;
    try {
      const input=readFileSync(join(dir,name),'utf8');
      if(name.endsWith('.jsonl')){
        for(const line of input.split('\n').filter(Boolean)){
          try {
            const item=JSON.parse(line);
            add(item.file,item.name,item.status,item.ms);
          } catch {
            errors.push('Unreadable or unmapped Node test event');
          }
        }
      } else if(name.endsWith('playwright.json')) playwright(JSON.parse(input));
      else vitest(JSON.parse(input),name);
    } catch { errors.push('Unreadable or unmapped test evidence'); }
  }
  if(!rows.length) errors.push('No results');
  return {job, sha:process.env.GITHUB_SHA, run:process.env.GITHUB_RUN_ID, rows, errors};
}
if (import.meta.main) {
  const [job, out]=process.argv.slice(2);
  const dir=resolve(process.env.TNM_REPORT_DIR);
  mkdirSync(dir,{recursive:true});mkdirSync(out,{recursive:true});
  const result=collect(dir,job);
  writeFileSync(join(out,job+'.json'),JSON.stringify(result));
  const failed=result.rows.filter(t=>t[2]!=='passed').length;
  console.log(job, result.rows.length,'cases,',failed,'failed or skipped,',result.errors.length,'report errors');
  if (failed || result.errors.length) process.exitCode=1;
}
