import { describe,it,expect } from 'vitest';
import { providerKey,providerSignature,sandboxEnvironment,verifyProviderSignature } from './sandbox-provider.js';
const auth='https://gxplhjprdiomwdrmjwge.supabase.co',db='postgresql://tnm_backend.gxplhjprdiomwdrmjwge:unused@aws-1-ap-southeast-1.pooler.supabase.com:6543/postgres';
describe('Staging sandbox trust boundary',()=>{
  it('cannot activate on production or mismatched Auth/database project',()=>{
    expect(sandboxEnvironment('development',auth,db)).toBe(true);
    expect(sandboxEnvironment('production',auth,db)).toBe(false);
    expect(sandboxEnvironment('development',auth.replace('gxplhjprdiomwdrmjwge','pwvvbcmdgepxetczlbvg'),db)).toBe(false);
    expect(sandboxEnvironment('development',auth,db.replace('gxplhjprdiomwdrmjwge','pwvvbcmdgepxetczlbvg'))).toBe(false);
    expect(sandboxEnvironment('development',auth,'postgresql://postgres:unused@localhost/postgres')).toBe(false);
    expect(sandboxEnvironment('development',auth,db+'?host=production.example')).toBe(false);
    expect(sandboxEnvironment('development',auth,db+'?user=postgres')).toBe(false);
    expect(sandboxEnvironment('development',auth,db+'?sslmode=require&sslmode=disable')).toBe(false);
  });
  it('verifies exact bytes and timestamp; rejects replay outside the signature window',()=>{
    const key=providerKey(Buffer.alloc(32,7).toString('base64url')),body=Buffer.from('{"amountMinor":"100000"}');
    const timestamp='1792230000',now=Number(timestamp)*1000,signature=providerSignature(key,timestamp,body);
    expect(verifyProviderSignature(key,timestamp,signature,body,now)).toBe(true);
    expect(verifyProviderSignature(key,timestamp,signature,Buffer.from('{"amountMinor":"999999"}'),now)).toBe(false);
    expect(verifyProviderSignature(key,timestamp,signature,body,now+301000)).toBe(false);
    expect(verifyProviderSignature(key,timestamp,'0'.repeat(64),body,now)).toBe(false);
    expect(verifyProviderSignature(key,timestamp,'broken',body,now)).toBe(false);
  });
});
