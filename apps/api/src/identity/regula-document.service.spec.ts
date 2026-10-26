import { describe, expect, it, vi } from 'vitest';
import { parseOpticalDocumentResult, RegulaDocumentService } from './regula-document.service.js';
import type { RegulaTransportService } from './regula-transport.service.js';
const id = '33333333-3333-4333-8333-333333333333', nonce = '55555555-5555-4555-8555-555555555555';
// Synthetic bytes/PII-free schema contract fixture, never evidence of a real NFC session.
const image = Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0,0,0,0,0]).toString('base64');
const field = (fieldType: number, value: string) => ({ fieldType, status:1, validityStatus:1, comparisonStatus:1,
 valueList:[{source:'VISUAL',value},{source:'BARCODE',value}],
 validityList:[{source:'VISUAL',status:1},{source:'BARCODE',status:1}],
 comparisonList:[{sourceLeft:'VISUAL',sourceRight:'RFID',status:1}] });
const candidate = (page_idx?: number) => ({ result_type:9, ...(page_idx === undefined ? {} : {page_idx}),
 OneCandidate:{ID:123,RFID_Presence:1,FDSIDList:{ICAOCode:'VNM',dType:20,isDeprecated:false}} });
const fixture = () => {
 const status={result_type:33,Status:{overallStatus:1,optical:1,rfid:1,detailsOptical:{overallStatus:1,docType:1,security:1,text:1},detailsRFID:{overallStatus:1,PA:1,CA:1}}};
 const classification=candidate();
 const text={result_type:36,Text:{dateFormat:'yyyy-MM-dd',status:1,validityStatus:1,comparisonStatus:1,fieldList:[field(2,'000000000000'),field(5,'2000-01-01'),field(25,'SYNTHETIC HOLDER')]}};
 const images={result_type:37,Images:{fieldList:[{fieldType:207,valueList:[
  {source:'VISUAL',containerType:1,pageIndex:0,value:image},{source:'VISUAL',containerType:1,pageIndex:1,value:image}]}]}};
 const list: Array<{result_type:number;page_idx?:number;Status?:typeof status.Status;
  OneCandidate?:typeof classification.OneCandidate;Text?:typeof text.Text;Images?:typeof images.Images}> = [status,classification,text,images];
 return {ProcessingFinished:1,CoreLibResultCode:0,TransactionInfo:{TransactionID:id,Tag:nonce},ContainerList:{List:list}};
};
const setup = (result: unknown = fixture()) => {
 const transport = {request:vi.fn().mockResolvedValueOnce({transactionId:id,tag:nonce})
 .mockResolvedValueOnce({transactionId:id,tag:nonce}).mockResolvedValueOnce(result)};
 return {transport,service:new RegulaDocumentService(transport as unknown as RegulaTransportService)};
};
const pagedFixture = () => {
 const result = fixture();
 result.ContainerList.List.splice(1,1,candidate(1),candidate(0));
 const text = result.ContainerList.List.find(item=>item.result_type===36)!.Text!;
 text.fieldList[0] = field(7,'000000000000');
 text.fieldList[0].valueList.push({source:'MRZ',value:'000000000000'});
 text.fieldList.push({...field(2,'123456789'),valueList:[{source:'MRZ',value:'123456789'}]});
 const name = text.fieldList.find(item=>item.fieldType===25)!;
 name.validityStatus=2; name.validityList=[];
 name.comparisonList=[{sourceLeft:'VISUAL',sourceRight:'BARCODE',status:1}];
 return result;
};
describe('Document adapter pinned official schema, offline synthetic fixtures', () => {
 it('accepts bound optical evidence independently of chip proof and checks both captured pages', async () => {
  const x=setup(); await expect(x.service.verify(id,nonce)).resolves.toMatchObject({documentNumber:'000000000000',
   legalName:'SYNTHETIC HOLDER',dateOfBirth:'2000-01-01',frontMimeType:'image/png',backBase64:image,documentChecksPassed:true});
  expect(x.transport.request.mock.calls[1][2]).toMatchObject({processParam:{strictSecurityChecks:true,dateFormat:'yyyy-MM-dd'}});
 });
 it('rejects invalid transaction IDs before contacting provider', async () => {
  const x=setup();await expect(x.service.verify('fake',nonce)).rejects.toMatchObject({status:422});expect(x.transport.request).not.toHaveBeenCalled();
 });
 it('rejects tag mismatch and mismatched result binding',async()=>{
  const x=setup();await expect(x.service.verify(id,id)).rejects.toMatchObject({status:422});
  const result=fixture();result.TransactionInfo.Tag=id;
  await expect(setup(result).service.verify(id,nonce)).rejects.toMatchObject({status:422});
 });
 it('reports incomplete reprocessing distinctly', async()=>{
  const result=fixture();result.ProcessingFinished=0;
  await expect(setup(result).service.verify(id,nonce)).rejects.toMatchObject({status:409});
 });
 it.each(['crossSource','classification','back','front','clientShape'])('rejects missing or invalid %s optical evidence',async(kind)=>{
  const result=fixture();const list=result.ContainerList.List;
  if(kind==='crossSource') list[2].Text!.fieldList[0].valueList[1].value='different';
  if(kind==='classification') list[1].OneCandidate!.FDSIDList.dType=1;
  if(kind==='back') list[3].Images!.fieldList[0].valueList.pop();
  if(kind==='front') list[3].Images!.fieldList[0].valueList.shift();
  if(kind==='clientShape') result.ContainerList.List=[];
  await expect(setup(result).service.verify(id,nonce)).rejects.toMatchObject({status:422});
 });
 it('never claims a chip portrait or NFC authentication from optical processing',async()=>{
  const result=await setup().service.verify(id,nonce);
  expect(result).not.toHaveProperty('portraitBase64');
  expect(result).not.toHaveProperty('nfcAuthenticated');
 });
 it('does not promote an unperformed optical security check to passed',async()=>{
  const result=fixture();result.ContainerList.List[0].Status!.detailsOptical.security=2;
  expect((await setup(result).service.verify(id,nonce)).documentChecksPassed).toBe(false);
 });
 it('parses per-page classification and PERSONAL_NUMBER separately from the MRZ document serial', async()=>{
  await expect(setup(pagedFixture()).service.verify(id,nonce)).resolves.toMatchObject({documentNumber:'000000000000',
   legalName:'SYNTHETIC HOLDER',documentChecksPassed:true});
 });
 it.each(['duplicatePage','missingPage','wrongCountry','deprecated','mixedTypes'])('rejects %s instead of selecting an arbitrary page candidate', kind=>{
  const result=pagedFixture(), list=result.ContainerList.List;
  if(kind==='duplicatePage')list[1].page_idx=0;
  if(kind==='missingPage')list.splice(1,1);
  if(kind==='wrongCountry')list[1].OneCandidate!.FDSIDList.ICAOCode='USA';
  if(kind==='deprecated')list[1].OneCandidate!.FDSIDList.isDeprecated=true;
  if(kind==='mixedTypes')list[1].OneCandidate!.FDSIDList.dType=12;
  expect(()=>parseOpticalDocumentResult(result,id,nonce)).toThrow();
 });
 it.each(['failedValidity','failedComparison','failedSourceCheck','unknownValidity','noComparisonSources'])('rejects name %s despite an aggregate status of OK', kind=>{
  const result=pagedFixture(), name=result.ContainerList.List.find(item=>item.Text)!.Text!.fieldList.find(item=>item.fieldType===25)!;
  if(kind==='failedValidity')name.validityStatus=0;
  if(kind==='failedComparison')name.comparisonStatus=0;
  if(kind==='failedSourceCheck')name.validityList=[{source:'VISUAL',status:0}];
  if(kind==='unknownValidity')name.validityStatus=3;
  if(kind==='noComparisonSources')name.valueList=[{source:'VISUAL',value:'SYNTHETIC HOLDER'}];
  expect(()=>parseOpticalDocumentResult(result,id,nonce)).toThrow();
 });
 it('does not fall back to another identifier when PERSONAL_NUMBER is inconsistent or lacks visual evidence',()=>{
  for(const kind of ['mismatch','mrzOnly']){
   const result=pagedFixture(), number=result.ContainerList.List.find(item=>item.Text)!.Text!.fieldList.find(item=>item.fieldType===7)!;
   if(kind==='mismatch')number.valueList[2].value='000000000001';
   else number.valueList=[{source:'MRZ',value:'000000000000'}];
   expect(()=>parseOpticalDocumentResult(result,id,nonce)).toThrow();
  }
 });
 it('keeps unperformed security unverified in the per-page response and requires the original binding',()=>{
  const result=pagedFixture();result.ContainerList.List[0].Status!.detailsOptical.security=2;
  expect(parseOpticalDocumentResult(result,id,nonce)).toMatchObject({documentChecksPassed:false,opticalSecurity:'unverified'});
  expect(()=>parseOpticalDocumentResult(result,id,id)).toThrow();
 });
});
