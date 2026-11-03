// Synthetic loopback Storage and mocked authorization reference; not Cloud or user-capacity proof.
import http from 'node:http';
import fs from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createHash } from 'node:crypto';
import { performance, monitorEventLoopDelay } from 'node:perf_hooks';
import { ConfigService } from '@nestjs/config';
import { TutorVideosService } from '../dist/tutors/tutor-videos.service.js';
const size=16*1024*1024,block=Buffer.alloc(64*1024,71),hash=createHash('sha256');
for(let n=0;n<size;n+=block.length)hash.update(block);
const reference={video:{id:'11111111-1111-4111-8111-111111111111',status:'pending_review',mimeType:'video/mp4',sizeBytes:size},state:'pending_review',storageKey:'22222222-2222-4222-8222-222222222222/33333333-3333-4333-8333-333333333333',sha256:hash.digest('hex'),storageEtag:'"immutable-fixture"'};
let transferred=0,upstreamRequests=0,upstreamClosed=0;
const server=http.createServer(async(req,res)=>{
 upstreamRequests++;let start=0,end=size-1;
 const m=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'');
 if(m){start=Number(m[1]);end=m[2]?Math.min(Number(m[2]),end):end;res.statusCode=206;res.setHeader('Content-Range',`bytes ${start}-${end}/${size}`);}
 res.setHeader('Content-Length',end-start+1);res.setHeader('Content-Type','video/mp4');res.setHeader('ETag','"immutable-fixture"');
 res.on('close',()=>upstreamClosed++);
 try{await pipeline(Readable.from((function*(){for(let pos=start;pos<=end;pos+=block.length){const b=block.subarray(0,Math.min(block.length,end-pos+1));transferred+=b.length;yield b;}})(),{objectMode:false}),res);}catch{res.destroy();}
});
server.keepAliveTimeout=60_000;
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const tx={$executeRaw:async()=>0,$queryRaw:async()=>[{data:reference}]};
const service=new TutorVideosService({$transaction:async work=>work(tx)},new ConfigService({}));
service.assertPrivateBucket=async()=>{};
service.request=async(_path,init={})=>fetch(`http://127.0.0.1:${server.address().port}/object`,init);
const rows=[];const loop=monitorEventLoopDelay({resolution:10});loop.enable();
try{
 for(const concurrency of [1,2,4,8]){
  global.gc?.();let peakRss=process.memoryUsage().rss;let peakArray=process.memoryUsage().arrayBuffers;
  const sample=setInterval(()=>{const m=process.memoryUsage();peakRss=Math.max(peakRss,m.rss);peakArray=Math.max(peakArray,m.arrayBuffers);},5);
  const baseMemory=process.memoryUsage(),before=transferred,cpu=process.cpuUsage(),started=performance.now(),latencies=[];
  for(let round=0;round<2;round++)await Promise.all(Array.from({length:concurrency},async()=>{
   const begin=performance.now();const result=await service.access('owner',reference.video.id,undefined,'bytes=0-65535');
   let received=0;if(result.stream){for await(const chunk of result.stream)received+=chunk.length;}else received=result.buffer.length;
   if(result.status!==206||received!==65536)throw Error('Range contract changed');latencies.push(performance.now()-begin);
  }));
  clearInterval(sample);const elapsed=performance.now()-started,used=process.cpuUsage(cpu);latencies.sort((a,b)=>a-b);
  const q=n=>latencies[Math.min(latencies.length-1,Math.ceil(latencies.length*n)-1)];
  rows.push({concurrency,requests:latencies.length,elapsedMs:elapsed,requestsPerSecond:latencies.length/(elapsed/1000),p50Ms:q(.5),p95Ms:q(.95),p99Ms:q(.99),storageBytes:transferred-before,peakRssDelta:Math.max(0,peakRss-baseMemory.rss),peakArrayBufferDelta:Math.max(0,peakArray-baseMemory.arrayBuffers),cpuMs:(used.user+used.system)/1000});
 }
 const label=process.env.TNM_PERF_LABEL||'baseline';if(!/^[a-z0-9-]+$/.test(label))throw Error('Invalid label');
 const evidence={label,kind:'synthetic-loopback-not-staging',node:process.version,objectBytes:size,rangeBytes:65536,rows,upstreamRequests,upstreamClosed,eventLoopP99Ms:loop.percentile(99)/1e6};
 fs.mkdirSync('../../artifacts/staging-test/performance',{recursive:true});fs.writeFileSync(`../../artifacts/staging-test/performance/video-${label}.local.json`,JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));
}finally{loop.disable();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
