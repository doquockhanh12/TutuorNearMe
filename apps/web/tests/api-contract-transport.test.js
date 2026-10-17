import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { apiClient, clearApiSession, setSessionCsrf } from '../src/api/client.js';

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; clearApiSession(); });
const response = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('transport preserves support request ID from headers even on invalid JSON', async () => {
  const requestId = '11111111-1111-4111-8111-111111111111';
  globalThis.fetch = async () => new Response('unavailable', { status: 503, headers: { 'X-Request-Id': requestId } });
  assert.equal((await apiClient('/api/auth/me', { refresh: false })).requestId, requestId);
});

test('transport rejects external and normalized non-API paths before network access', async () => {
  globalThis.fetch = () => { throw new Error('network must not be called'); };
  for (const path of ['https://cloud.example/api/wallet/me', '//cloud.example/api', '/api/../wallet', '/api/%2e%2e/wallet', '/api/\\evil']) {
    assert.equal((await apiClient(path)).code, 'INVALID_API_URL');
  }
});

test('login obtains anonymous CSRF and sends credentials only to same-origin API', async () => {
  const calls = [];
  globalThis.fetch = async (path, options) => { calls.push({path, options}); return response(200, path.endsWith('/csrf') ? { csrfToken: 'anonymous' } : { csrfToken: 'session' }); };
  assert.equal((await apiClient('/api/auth/login', { method:'POST', body:{email:'synthetic@example.test',password:'unit-test-only'} })).ok, true);
  assert.deepEqual(calls.map(row=>row.path), ['/api/auth/csrf', '/api/auth/login']);
  assert.equal(calls[1].options.credentials, 'include');
  assert.equal(calls[1].options.headers['X-CSRF-Token'], 'anonymous');
  assert.equal(JSON.parse(calls[1].options.body).email, 'synthetic@example.test');
  await apiClient('/api/requests/id/accept', {method:'POST',body:{}});
  assert.equal(calls[2].options.headers['X-CSRF-Token'], 'session');
});

test('an invalid public recovery credential never clears an existing session CSRF or replays the reset', async () => {
  const calls = [];
  setSessionCsrf('existing-session');
  globalThis.fetch = async (path, options) => {
    calls.push({ path, options });
    if (path === '/api/auth/csrf') return response(200, { csrfToken: 'anonymous' });
    if (path === '/api/auth/password/reset') return response(401, { code: 'AUTH_RECOVERY_LINK_INVALID' });
    return response(200, {});
  };
  await apiClient('/api/auth/password/reset', { method: 'POST', body: { tokenHash: 'a'.repeat(64), newPassword: 'new-password' } });
  await apiClient('/api/requests/id/accept', { method: 'POST', body: {} });
  assert.deepEqual(calls.map(call => call.path), ['/api/auth/csrf', '/api/auth/password/reset', '/api/requests/id/accept']);
  assert.equal(calls[2].options.headers['X-CSRF-Token'], 'existing-session');
});

test('concurrent expired reads refresh once using anonymous CSRF and then retry reads', async () => {
  let refreshed = false; const calls = [];
  globalThis.fetch = async (path, options) => {
    calls.push({path, options});
    if(path === '/api/auth/csrf') return response(200,{csrfToken:'anonymous'});
    if(path === '/api/auth/refresh') { await new Promise(resolve=>setTimeout(resolve,5)); refreshed=true; return response(200,{csrfToken:'rotated'}); }
    return response(refreshed ? 200 : 401, refreshed ? {source:'server'} : {code:'SESSION_EXPIRED'});
  };
  const results = await Promise.all([apiClient('/api/wallet/me'),apiClient('/api/lessons')]);
  assert.ok(results.every(row=>row.ok));
  assert.equal(calls.filter(row=>row.path === '/api/auth/refresh').length,1);
  assert.equal(calls.find(row=>row.path === '/api/auth/refresh').options.headers['X-CSRF-Token'],'anonymous');
});

test('failed mutations preserve HTTP error contracts and are never replayed or refreshed', async () => {
  setSessionCsrf('session'); const calls=[];
  globalThis.fetch=async(path,options)=>{calls.push({path,options});return response(409,{code:'BOOKING_CONFLICT',message:'Slot occupied',requestId:'synthetic-request'});};
  const result=await apiClient('/api/requests/id/accept',{method:'POST',body:{}});
  assert.equal(result.status,409);assert.equal(result.code,'BOOKING_CONFLICT');assert.equal(result.requestId,'synthetic-request');assert.equal(calls.length,1);
  globalThis.fetch=async()=>response(401,{code:'SESSION_REVOKED',message:'Revoked'});
  assert.equal((await apiClient('/api/requests/id/accept',{method:'POST',body:{}})).status,401);
});

test('network, invalid JSON and server failures fail closed without demo data', async()=>{
  globalThis.fetch=async()=>{throw new Error('offline');};
  assert.equal((await apiClient('/api/wallet/me')).code,'NETWORK_ERROR');
  globalThis.fetch=async()=>new Response('<html>SPA fallback</html>',{status:200});
  const invalid=await apiClient('/api/wallet/me');assert.equal(invalid.ok,false);assert.equal(invalid.code,'INVALID_RESPONSE');
  globalThis.fetch=async()=>response(503,{message:'Unavailable',code:'SERVICE_UNAVAILABLE'});
  const down=await apiClient('/api/wallet/me');assert.equal(down.ok,false);assert.equal(down.status,503);assert.equal(down.data.balance,undefined);
});


test('expired authenticated CSRF and failed refresh notify auth without sending a mutation',async()=>{
  const originalWindow=globalThis.window;const events=[],paths=[];
  globalThis.window={dispatchEvent:event=>events.push(event.type)};
  globalThis.fetch=async path=>{paths.push(path);return path==='/api/auth/csrf'?response(200,{csrfToken:'anonymous'}):response(401,{code:'SESSION_REVOKED',message:'Revoked'});};
  try{
    const result=await apiClient('/api/requests/id/accept',{method:'POST',body:{}});
    assert.equal(result.status,401);assert.deepEqual(events,['tnm:unauthorized']);
    assert.ok(!paths.includes('/api/requests/id/accept'));
  }finally{if(originalWindow===undefined)delete globalThis.window;else globalThis.window=originalWindow;}
});
