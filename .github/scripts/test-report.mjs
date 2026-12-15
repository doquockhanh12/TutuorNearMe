import { readFileSync, writeFileSync, readdirSync, mkdirSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { inventory } from './collect-tests.mjs';

export function aggregate(files, evidence, full) {
  const byFile = new Map(files.map(f=>[f,[]]));
  const problems=[], jobs=new Set();
  for (const part of evidence) {
    if (part.sha!==process.env.GITHUB_SHA || part.run!==process.env.GITHUB_RUN_ID || jobs.has(part.job)) {
      problems.push('Báo cáo trùng hoặc không đúng phiên bản');continue;
    }
    jobs.add(part.job);
    if (part.errors.length) problems.push(part.job+' thiếu dữ liệu hoặc có lỗi');
    for(const [file,name,status,ms] of part.rows) {
      const list=byFile.get(file);
      if(!list || typeof name!=='string'||!['passed','failed','skipped'].includes(status)){
        problems.push('Dữ liệu ca kiểm thử không hợp lệ');continue;
      }
      list.push({name,status,ms,job:part.job});
    }
  }
  const verdict=rows=>!rows.length?'missing':rows.some(t=>t.status==='failed')?'failed':
    rows.some(t=>t.status==='skipped')?'skipped':'passed';
  const results=files.map(file=>({file,rows:byFile.get(file),status:verdict(byFile.get(file))}));
  const count=status=>results.filter(f=>f.status===status).length;
  const passed=count('passed'),missing=count('missing'),failed=count('failed'),skipped=count('skipped');
  if(full){
    if(files.length<655 || passed!==files.length) problems.push('Chưa đạt toàn bộ tệp bắt buộc');
    for(const job of ['api','web','browser','auth','db','scan','cloud','extra',...Array.from({length:5},(_,i)=>'demo-'+(i+1)),...Array.from({length:10},(_,i)=>'live-'+i)])
      if(!jobs.has(job)) problems.push('Thiếu ' + job);
  }
  if(failed||skipped)problems.push('Có ca lỗi hoặc bị bỏ qua');
  return {results,passed,missing,failed,skipped,problems,full};
}

if(import.meta.main){
  const [input,out,mode]=process.argv.slice(2);
  mkdirSync(input,{recursive:true});mkdirSync(out,{recursive:true});
  const parts=[],bad=[];
  for(const file of readdirSync(input,{recursive:true}).filter(f=>f.endsWith('.json'))){
    try {parts.push(JSON.parse(readFileSync(join(input,file),'utf8')))}catch{bad.push('Không đọc được kết quả kiểm thử')}
  }
  const report=aggregate(inventory(),parts,mode==='full');
  report.problems.push(...bad);
  report.mode=mode;
  report.sha=process.env.GITHUB_SHA;
  report.workflow=process.env.GITHUB_SERVER_URL+'/'+process.env.GITHUB_REPOSITORY+'/actions/runs/'+process.env.GITHUB_RUN_ID;
  report.source=process.env.GITHUB_SERVER_URL+'/'+process.env.GITHUB_REPOSITORY+'/blob/'+report.sha+'/';
  report.date=new Date().toISOString();
  const outcomes=JSON.parse(process.env.TNM_OUTCOMES||'{}');
  if(Object.values(outcomes).some(v=>['cancelled','failure'].includes(v.result))) report.problems.push('Có công việc thất bại hoặc bị hủy');
  report.jobs=Object.entries(outcomes).map(([key,v])=>[key,v.result]);
  const template=readFileSync(new URL('./test-report.html',import.meta.url),'utf8');
  const data=JSON.stringify(report).replaceAll('<','\\u003c');
  writeFileSync(join(out,'TutorNearMe.html'),template.replace('__REPORT__',()=>data));
  const summary='### TutorNearMe · '+mode+'\n\n'+report.passed+'/'+report.results.length+' tệp đạt · '+
    report.failed+' tệp lỗi · '+report.skipped+' tệp có ca bỏ qua · '+report.missing+' tệp chưa có kết quả.\n\n'+
    'Tải báo cáo HTML trong Artifacts của lần chạy này.\n';
  console.log(summary);
  if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary);
  if(report.problems.length)process.exitCode=1;
}
