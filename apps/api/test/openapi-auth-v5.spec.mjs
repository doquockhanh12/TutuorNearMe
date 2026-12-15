import test from 'node:test';
import assert from 'node:assert/strict';
import { addAuthV5Contracts } from './openapi-auth-v5.mjs';
await test('V5 OpenAPI distinguishes native tokens, HttpOnly browser sessions, flow proof and protected account context', () => {
  const operation = () => ({ responses: { 200: { description: 'OK' } }, security: [{ bearer: [] }] });
  const document = { components: { schemas: {} }, paths: {
    '/api/auth/signup': { post: operation() }, '/api/auth/login': { post: operation() }, '/api/auth/me': { get: operation() },
    '/api/auth/providers/{provider}/start': { post: operation() }, '/api/auth/account/switch': { post: operation() },
    '/api/auth/primary/verify': { post: operation() }, '/api/wallet/me': { get: operation() },
    '/api/auth/hooks/send-sms': { post: operation() },
  } };
  addAuthV5Contracts(document);
  assert.equal(document.paths['/api/auth/signup'].post.parameters, undefined);
  assert.equal(document.paths['/api/auth/primary/verify'].post.parameters, undefined);
  assert.equal(document.paths['/api/auth/me'].get.parameters, undefined);
  assert.equal(document.paths['/api/wallet/me'].get.parameters.length, 2);
  assert.equal(document.paths['/api/auth/account/switch'].post.parameters.length, 2);
  const login = document.paths['/api/auth/login'].post.responses[200].content['application/json'].schema;
  assert.deepEqual(login.anyOf.map(option => option.$ref).sort(), [
    '#/components/schemas/AuthV5AccountSelection',
    '#/components/schemas/AuthV5BrowserSession',
    '#/components/schemas/AuthV5NativeSession',
    '#/components/schemas/AuthV5WebSelection',
  ]);
  assert.equal(document.components.schemas.AuthV5BrowserSession.properties.tokens, undefined);
  assert.ok(document.components.schemas.AuthV5NativeSession.properties.tokens);
  assert.match(document.paths['/api/auth/providers/{provider}/start'].post.description, /intent=link/);
  assert.deepEqual(document.paths['/api/auth/hooks/send-sms'].post.security, [{ smsHookId: [], smsHookTimestamp: [], smsHookSignature: [] }]);
  assert.equal(document.paths['/api/auth/hooks/send-sms'].post.parameters, undefined);
});
