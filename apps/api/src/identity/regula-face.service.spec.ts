import { describe, expect, it, vi } from 'vitest';
import { RegulaFaceService } from './regula-face.service.js';
import type { RegulaTransportService } from './regula-transport.service.js';
const id='44444444-4444-4444-8444-444444444444',nonce='55555555-5555-4555-8555-555555555555';
const image=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0,0,0,0,0]).toString('base64');
const live = () => ({code:0,status:0,tag:nonce,transactionId:id,type:0,portrait:`/storage/${nonce}/${id}/portrait.jpg`});
const match = (similarity:number,crop:unknown=image) => ({code:0,detections:[{imageIndex:0,status:0,faces:[{faceIndex:0,crop}]},{imageIndex:1,status:0,faces:[{faceIndex:0,crop}]}],
 results:[{firstIndex:0,secondIndex:1,firstFaceIndex:0,secondFaceIndex:0,first:2,second:3,similarity}]});
const setup = (liveness:unknown=live(),result:unknown=match(90))=>{
 const transport={request:vi.fn().mockResolvedValueOnce(liveness).mockResolvedValueOnce(result),image:vi.fn().mockResolvedValue({base64:image,mimeType:'image/png'})};
 return {transport,service:new RegulaFaceService(transport as unknown as RegulaTransportService)};
};
describe('Face provider adapter, offline official contract fixtures',()=>{
 it.each([0,0.9,74.99,75,89.99,90,100])('returns actual percentage %s without imposing decision thresholds',async(score)=>{
  const x=setup(live(),match(score));await expect(x.service.verify(id,nonce,image)).resolves.toMatchObject({similarity:score,selfieBase64:image,livenessPassed:true,bindingPassed:true});
  expect(x.transport.request.mock.calls[1][2]).toMatchObject({images:[{index:0,type:2,data:image},{index:1,type:3,livenessTransactionId:id}]});
  expect(x.transport.request.mock.calls[1][2].images[1]).not.toHaveProperty('data');
  expect(x.transport.image).not.toHaveBeenCalled();
 });
 it('uses the bound liveness transaction for filesystem storage without fetching the fs URI',async()=>{
  const result={...live(),portrait:`fs://faceapi-sessions/${nonce}/${id}/portrait.png`};
  const x=setup(result);
  await expect(x.service.verify(id,nonce,image)).resolves.toMatchObject({selfieBase64:image,selfieMimeType:'image/png'});
  expect(x.transport.image).not.toHaveBeenCalled();
 });
 it.each([undefined,'not-base64',Buffer.from('not an image').toString('base64')])('rejects missing or malformed server selfie crop',async(crop)=>{
  const result=match(90);result.detections[1].faces[0].crop=crop;
  await expect(setup(live(),result).service.verify(id,nonce,image)).rejects.toMatchObject({status:503,response:{code:'KYC_PROVIDER_SCHEMA_INVALID'}});
 });
 it.each(['tag','transaction','passive','status'])('rejects %s mismatch before fetching selfie',async(kind)=>{
  const result=live();if(kind==='tag')result.tag=id;if(kind==='transaction')result.transactionId=nonce;if(kind==='passive')result.type=1;if(kind==='status')result.status=1;
  const x=setup(result);await expect(x.service.verify(id,nonce,image)).rejects.toMatchObject({status:422});expect(x.transport.image).not.toHaveBeenCalled();expect(x.transport.request).toHaveBeenCalledTimes(1);
 });
 it('rejects multi-face or mismatched comparison indexes',async()=>{
  const result=match(99);result.detections[0].faces.push({faceIndex:1,crop:image});
  await expect(setup(live(),result).service.verify(id,nonce,image)).rejects.toMatchObject({status:422});
  const wrong=match(99);wrong.results[0].secondIndex=2;
  await expect(setup(live(),wrong).service.verify(id,nonce,image)).rejects.toMatchObject({status:422});
 });
 it.each([-1,101,NaN,Infinity])('rejects invalid percentage %s',async(score)=>{
  await expect(setup(live(),match(score)).service.verify(id,nonce,image)).rejects.toMatchObject({status:503});
 });
 it('never accepts distance score in place of similarity',async()=>{
  const result={...match(99),results:[{firstIndex:0,secondIndex:1,firstFaceIndex:0,secondFaceIndex:0,first:2,second:3,score:0}]};
  await expect(setup(live(),result).service.verify(id,nonce,image)).rejects.toMatchObject({status:503});
 });
});
