import { describe,expect,it } from 'vitest';
import { validateProductionDatabaseUrl } from './prisma.service.js';
describe('Production database transport boundary',()=>{
  it('accepts verified remote TLS and local loopback transport',()=>{
    expect(()=>validateProductionDatabaseUrl('postgresql://user:password@example.test/db?sslmode=verify-full')).not.toThrow();
    expect(()=>validateProductionDatabaseUrl('postgresql://user:password@127.0.0.1:5432/db')).not.toThrow();
  });
  it.each(['postgresql://user:password@example.test/db','postgresql://user:password@example.test/db?sslmode=disable',
    'postgresql://user:password@example.test/db?sslmode=require','http://example.test/db','invalid-password-canary',
    'postgresql://user:password@example.test/db?sslmode=verify-full&sslmode=disable',
    'postgresql://user:password@127.0.0.1/db?host=example.test&sslmode=disable',
    'postgresql://user:password@example.test/db?sslmode=verify-full&ssl=false',
    'postgresql://user:password@example.test/db?sslmode=verify-full&%73slmode=disable',
    'postgresql://user:password@127.0.0.1/db?HOST=example.test',
    'postgresql://user:password@example.test/db?sslmode=verify-full&options=-c%20role%3Dpostgres'])
    ('fails closed without disclosing credentials: %s',url=>{
      expect(()=>validateProductionDatabaseUrl(url)).toThrow(/configuration|verified TLS/);
      try{validateProductionDatabaseUrl(url);}catch(error){expect(String(error)).not.toContain('password-canary');}
    });
});
