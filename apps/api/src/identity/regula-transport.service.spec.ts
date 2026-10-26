import { afterEach, describe, expect, it, vi } from 'vitest';
import { RegulaTransportService } from './regula-transport.service.js';
const tag='55555555-5555-4555-8555-555555555555',id='44444444-4444-4444-8444-444444444444';
const png=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0,0,0,0,0]);
afterEach(()=>{delete process.env.REGULA_FACE_URL;delete process.env.REGULA_DOCUMENT_URL;delete process.env.REGULA_FACE_STORAGE_ORIGINS;vi.unstubAllGlobals();vi.useRealTimers();});
const configured=()=>{process.env.REGULA_FACE_URL='http://127.0.0.1:41101';return new RegulaTransportService();};
const code=(message:string)=>({status:503,response:{message}});
describe('Regula transport completely offline',()=>{
 it('refuses missing configuration and insecure public HTTP',async()=>{
  await expect(new RegulaTransportService().request('REGULA_FACE_URL','/api/v2/liveness')).rejects.toMatchObject(code('KYC_PROVIDER_NOT_CONFIGURED'));
  process.env.REGULA_FACE_URL='http://example.com';
  await expect(new RegulaTransportService().request('REGULA_FACE_URL','/api/v2/liveness')).rejects.toMatchObject(code('KYC_PROVIDER_URL_INVALID'));
 });
 it('calls configured loopback JSON transport with redirects disabled',async()=>{
  const transport=configured();const mock=vi.fn().mockResolvedValue(new Response(JSON.stringify({code:0}),{headers:{'content-type':'application/json'}}));vi.stubGlobal('fetch',mock);
  await expect(transport.request('REGULA_FACE_URL','/api/healthz')).resolves.toEqual({code:0});
  expect(mock.mock.calls[0][1]).toMatchObject({redirect:'error',cache:'no-store'});
 });
 it.each([['http',new Response('',{status:500}),'KYC_PROVIDER_HTTP_ERROR'],
  ['content type',new Response('<html>'),'KYC_PROVIDER_SCHEMA_INVALID'],
  ['json',new Response('{bad',{headers:{'content-type':'application/json'}}),'KYC_PROVIDER_SCHEMA_INVALID']])('preserves distinct %s error',async(_name,response,error)=>{
  const transport=configured();vi.stubGlobal('fetch',vi.fn().mockResolvedValue(response));
  await expect(transport.request('REGULA_FACE_URL','/api/healthz')).rejects.toMatchObject(code(error as string));
 });
 it('separates network failure from timeout without leaking provider details',async()=>{
  const transport=configured();vi.stubGlobal('fetch',vi.fn().mockRejectedValue(new Error('secret URL')));
  await expect(transport.request('REGULA_FACE_URL','/api/healthz')).rejects.toMatchObject(code('KYC_PROVIDER_NETWORK_ERROR'));
  vi.useFakeTimers();vi.stubGlobal('fetch',vi.fn((_url,options)=>new Promise((_resolve,reject)=>options.signal.addEventListener('abort',()=>reject(new Error('aborted'))))));
  const promise=expect(transport.request('REGULA_FACE_URL','/api/healthz')).rejects.toMatchObject(code('KYC_PROVIDER_TIMEOUT'));
  await vi.advanceTimersByTimeAsync(20_001);await promise;
 });
 it('classifies metadata connection errors without retaining secret error messages, URLs or socket metadata', async () => {
  process.env.REGULA_DOCUMENT_URL='http://127.0.0.1:8080';
  const transport=new RegulaTransportService();
  vi.stubGlobal('fetch',vi.fn().mockRejectedValue(new Error('secret-url-canary', {cause:Object.assign(new Error('secret-socket-canary'),{code:'ECONNRESET',socket:{remoteAddress:'private-canary'}})})));
  await expect(transport.request('REGULA_DOCUMENT_URL',`/api/v2/transaction/${id}`)).rejects.toMatchObject({
    response:{code:'KYC_PROVIDER_NETWORK_ERROR',stage:'document_metadata'},cause:{code:'ECONNRESET',message:'Provider connection failed'},
  });
  try { await transport.request('REGULA_DOCUMENT_URL',`/api/v2/transaction/${id}`); } catch(error) {
    expect(JSON.stringify(error)).not.toMatch(/canary|remoteAddress|44444444/);
  }
 });
 it('enforces size while streaming even when Content-Length is absent',async()=>{
  const transport=configured();vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(new Uint8Array(12*1024*1024+1),{headers:{'content-type':'application/json'}})));
  await expect(transport.request('REGULA_FACE_URL','/api/healthz')).rejects.toMatchObject(code('KYC_PROVIDER_RESPONSE_TOO_LARGE'));
 });
 it('retrieves bound genuine server portrait, including explicit storage allowlist',async()=>{
  const transport=configured();vi.stubGlobal('fetch',vi.fn().mockImplementation(()=>Promise.resolve(new Response(png,{headers:{'content-type':'image/png'}}))));
  const path=`/faceapi-session/year=2026/month=10/day=23/hour=1/minute=2/${tag}/${id}/portrait.png`;
  await expect(transport.image('REGULA_FACE_URL',path,tag,id)).resolves.toMatchObject({mimeType:'image/png',base64:png.toString('base64')});
  process.env.REGULA_FACE_STORAGE_ORIGINS='https://private-storage.example.test';
  await expect(transport.image('REGULA_FACE_URL','https://private-storage.example.test'+path,tag,id)).resolves.toMatchObject({mimeType:'image/png'});
 });
 it.each([`https://attacker.test/${tag}/${id}/portrait.png`, `/storage/other/${id}/portrait.png`, `/storage/${tag}/other/portrait.png`,
  `http://user:secret@127.0.0.1:41101/${tag}/${id}/portrait.png`, `/storage/${tag}/${id}/%2fother.png`,
  `/storage/${tag}/${id}/%252fother.png`])('blocks SSRF or binding bypass %s before fetch',async(reference)=>{
  const transport=configured();const fetch=vi.fn();vi.stubGlobal('fetch',fetch);
  await expect(transport.image('REGULA_FACE_URL',reference,tag,id)).rejects.toMatchObject(code('KYC_PROVIDER_STORAGE_URL_INVALID'));
  expect(fetch).not.toHaveBeenCalled();
 });
 it('rejects non-image storage content even if provider returns image content type',async()=>{
  const transport=configured();vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response('pretend image',{headers:{'content-type':'image/png'}})));
  await expect(transport.image('REGULA_FACE_URL',`/storage/${tag}/${id}/portrait.png`,tag,id)).rejects.toMatchObject(code('KYC_PROVIDER_SCHEMA_INVALID'));
 });
});
