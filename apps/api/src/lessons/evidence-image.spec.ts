import { describe,it,expect } from 'vitest';
import { deflateSync } from 'node:zlib';
import { evidenceImage } from './evidence-image.js';
function crc32(bytes:Buffer){let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
function chunk(type:string,data:Buffer){const body=Buffer.concat([Buffer.from(type),data]),size=Buffer.alloc(4),crc=Buffer.alloc(4);size.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(body));return Buffer.concat([size,body,crc]);}
export function testPng(){const h=Buffer.alloc(13);h.writeUInt32BE(1,0);h.writeUInt32BE(1,4);h[8]=8;h[9]=6;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',h),chunk('IDAT',deflateSync(Buffer.from([0,20,40,60,255]))),chunk('IEND',Buffer.alloc(0))]);}
describe('Evidence trust boundary',()=>{
 it('validates pixel stream and hashes actual bytes',()=>{const p=testPng();expect(evidenceImage(p).buffer).toEqual(p);expect(evidenceImage(p).sha256).toMatch(/^[a-f0-9]{64}$/);});
 it('rejects spoofed MIME/signature',()=>{expect(()=>evidenceImage(Buffer.from('<svg onload="alert(1)"/>'))).toThrow();});
 it('rejects CRC damage and appended payloads',()=>{const p=testPng();p[45]^=1;expect(()=>evidenceImage(p)).toThrow();expect(()=>evidenceImage(Buffer.concat([testPng(),Buffer.from('payload')]))).toThrow();});
 it('bounds image upload size',()=>{expect(()=>evidenceImage(Buffer.alloc(5242881))).toThrow();});
});
