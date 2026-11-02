// Portable decoder smoke test; synthetic media only, no database/provider calls.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { videoContent } from '../dist/tutors/video-content.js';
const execute=promisify(execFile);
const binaryDirectory=path.resolve(process.env.TNM_FFMPEG_BIN || '../../artifacts/staging-test/tools/ffmpeg/bin');
const options={ffmpegPath:path.join(binaryDirectory,'ffmpeg.exe'),ffprobePath:path.join(binaryDirectory,'ffprobe.exe')};
const directory=path.resolve('../../artifacts/staging-test',`real-video-${Date.now()}`);await fs.mkdir(directory,{recursive:true});
const evidence={directory,checks:[],fixtures:[],processorVersion:(await execute(options.ffmpegPath,['-version'],{windowsHide:true})).stdout.split('\n')[0]};
for(const [name,duration,mime]of [['mp4-short',2,'video/mp4'],['webm-short',2,'video/webm'],['mp4-exact-five-minutes',300,'video/mp4'],['mp4-over-five-minutes',301,'video/mp4']]){
 const file=path.join(directory,`${name}.${mime==='video/mp4'?'mp4':'webm'}`);
 await execute(options.ffmpegPath,['-nostdin','-v','error','-f','lavfi','-i','color=c=teal:s=128x72:r=1','-t',String(duration),'-an','-c:v',mime==='video/mp4'?'libx264':'libvpx-vp9','-threads','1','-pix_fmt','yuv420p',...(mime==='video/mp4'?['-movflags','+faststart']:[]),file],{timeout:60000,maxBuffer:65536,windowsHide:true});
 const bytes=await fs.readFile(file);let actual;
 try{actual=await videoContent(bytes,mime,bytes.length,options);}catch(error){actual={status:error.getStatus?.(),code:error.getResponse?.().code};}
 const expected=duration>300?422:200;
 const status=actual.status??200;
 evidence.checks.push({name,expected,status,result:status===expected?'PASS':'FAIL',durationSeconds:actual.durationSeconds});
 evidence.fixtures.push({name,file,mimeType:mime,sizeBytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),expectedStatus:expected});
 await fs.writeFile(path.join(directory,'manifest.local.json'),JSON.stringify(evidence,null,2));assert.equal(status,expected,name);
}
const fake=Buffer.concat([Buffer.from([0,0,0,24]),Buffer.from('ftypisom'),Buffer.alloc(100)]);
try{await videoContent(fake,'video/mp4',fake.length,options);assert.fail('False MP4 accepted');}
catch(error){assert.equal(error.getStatus?.(),422);evidence.checks.push({name:'forged MP4 rejected',status:422,result:'PASS'});}
const mp4=await fs.readFile(evidence.fixtures[0].file);
await assert.rejects(()=>videoContent(mp4,'video/webm',mp4.length,options),error=>error.getStatus?.()===422);
evidence.checks.push({name:'MIME spoof rejected',status:422,result:'PASS'});
await fs.writeFile(path.join(directory,'manifest.local.json'),JSON.stringify(evidence,null,2));
console.log(JSON.stringify({pass:evidence.checks.length,manifest:path.join(directory,'manifest.local.json'),processorVersion:evidence.processorVersion}));
