import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const config = readFileSync(new URL('./regula-document-gateway.conf.template', import.meta.url), 'utf8');

test('Upload allows POST and authorizes original POST rather than the GET auth subrequest', () => {
  assert.match(config, /if \(\$request_method != POST\) \{ return 405; \}/);
  assert.match(config, /auth_request \/_ekyc_document_auth;/);
  assert.match(config, /proxy_set_header X-Upload-Method POST;/);
  assert.doesNotMatch(config, /proxy_set_header X-Upload-Method \$request_method;/);
});

test('Opaque Document body does not go through NestJS and app credentials are stripped', () => {
  assert.match(config, /proxy_request_buffering off;/);
  assert.match(config, /proxy_pass_request_headers off;/);
  assert.match(config, /proxy_set_header Authorization "";/);
  assert.match(config, /proxy_set_header Cookie "";/);
  assert.match(config, /proxy_set_header X-Kyc-Verification-Id "";/);
  assert.match(config, /proxy_pass http:\/\/docreader_private;/);
  assert.match(config, /proxy_next_upstream off;/);
});

test('access logs contain route patterns, never transaction IDs or signature queries', () => {
  const log = /log_format ekyc_safe[\s\S]*?;/.exec(config)[0];
  assert.match(log, /\$ekyc_log_route/);
  assert.doesNotMatch(log, /\$(?:uri|request_uri|request|args)\b/);
  assert.match(config, /"\/api\/v2\/transaction\/:transactionId";/);
});

test('rate limits return 429 and internal auth is a bodyless header-allowlisted GET', () => {
  assert.match(config, /limit_req_status 429;/);
  const internal = config.slice(config.indexOf('location = /_ekyc_document_auth'), config.indexOf('location @ekyc_auth_deny'));
  assert.match(internal, /internal;/);
  assert.match(internal, /proxy_method GET;/);
  assert.match(internal, /proxy_pass_request_headers off;/);
  assert.match(internal, /proxy_pass_request_body off;/);
  assert.match(config, /add_header X-Request-Id \$request_id always;/);
});

test('Face proxy preserves separate upload grant authorization',()=>{
 assert.match(config,/upstream face_private/);
 assert.match(config,/auth_request \/_ekyc_face_auth;/);
 assert.match(config,/proxy_pass http:\/\/face_private;/);
 assert.match(config,/\/api\/internal\/ekyc\/upload\/face\/authorize/);
});
