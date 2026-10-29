// Local Nginx routing only: no external exposure, login, database or payment-provider request.
import assert from 'node:assert/strict';
const origin='http://127.0.0.1:19091',results=[];
try {
  for(const [method,path,expected,body] of [
    ['GET','/payments/return?status=PAID&amount=999999',303],
    ['GET','/api/wallet/me',404],
    ['POST','/api/auth/login',404,'{}'],
    ['GET','/api/payments/webhooks/payos',403],
    ['POST','/api/payments/webhooks/payos',413,'x'.repeat(65537)],
  ]) {
    const response=await fetch(origin+path,{method,redirect:'manual',signal:AbortSignal.timeout(3000),
      ...(body?{body,headers:{'Content-Type':'application/json'}}:{})});
    assert.equal(response.status,expected);
    if(expected===303)assert.equal(response.headers.get('location'),'http://127.0.0.1:5173/payments/return');
    await response.arrayBuffer();
    results.push({method,path:path.split('?')[0],expected,actual:response.status,result:'PASS'});
  }
  console.log(JSON.stringify({source:'real loopback Nginx, no provider/financial action',results}));
} catch(error) {console.error(JSON.stringify({result:'FAIL',error:error.name,code:error.code??null}));process.exitCode=1;}
