import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { BadRequestException,PayloadTooLargeException } from '@nestjs/common';
const signature=Buffer.from([137,80,78,71,13,10,26,10]);
function crc32(bytes:Buffer){let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
// Accept only decoded, bounded RGB/RGBA PNGs; strip metadata and reject active/unknown chunks.
export function evidenceImage(input:Buffer){
 if(input.length>5242880)throw new PayloadTooLargeException({code:'EVIDENCE_TOO_LARGE',message:'Evidence exceeds 5 MiB'});
 const invalid=()=>new BadRequestException({code:'INVALID_EVIDENCE_IMAGE',message:'Use a valid non-interlaced RGB PNG image'});
 if(!input.subarray(0,8).equals(signature))throw invalid();
 let offset=8,width=0,height=0,channels=0,ended=false,idatEnded=false;
 const chunks:Buffer[]=[],data:Buffer[]=[];
 while(offset<input.length){
  if(offset+12>input.length)throw invalid();
  const size=input.readUInt32BE(offset),end=offset+12+size;if(end>input.length)throw invalid();
  const type=input.toString('ascii',offset+4,offset+8),body=input.subarray(offset+8,offset+8+size);
  if(crc32(input.subarray(offset+4,end-4))!==input.readUInt32BE(end-4))throw invalid();
  if(type==='IHDR'){
   if(offset!==8||size!==13)throw invalid();width=body.readUInt32BE(0);height=body.readUInt32BE(4);
   if(!width||!height||width>4096||height>4096||width*height>4000000||body[8]!==8||![2,6].includes(body[9])||body[10]||body[11]||body[12])throw invalid();
   channels=body[9]===6?4:3;chunks.push(input.subarray(offset,end));
  }else if(type==='IDAT'){
   if(!channels||idatEnded||!size)throw invalid();data.push(body);chunks.push(input.subarray(offset,end));
  }else if(type==='IEND'){
   if(size||!data.length||end!==input.length)throw invalid();ended=true;chunks.push(input.subarray(offset,end));
  }else{
   if(!channels||!['sRGB','gAMA','cHRM','pHYs'].includes(type))throw invalid();
   if(data.length)idatEnded=true;
  }
  offset=end;
 }
 if(!ended)throw invalid();
 const rowSize=width*channels+1,expected=rowSize*height;let pixels:Buffer;
 try{pixels=inflateSync(Buffer.concat(data),{maxOutputLength:expected});}catch{throw invalid();}
 if(pixels.length!==expected)throw invalid();for(let i=0;i<height;i++)if(pixels[i*rowSize]>4)throw invalid();
 const buffer=Buffer.concat([signature,...chunks]);
 return {buffer,sha256:createHash('sha256').update(buffer).digest('hex'),size:buffer.length,mime:'image/png' as const};
}
