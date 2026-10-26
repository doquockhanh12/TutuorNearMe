import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { addResponseContracts } from './openapi-responses.mjs';
const api = JSON.parse(readFileSync(new URL('../../../docs/api/openapi.json', import.meta.url), 'utf8'));
const mobile = ['start','challenge','status','document/start','document/transport-grant','document/complete','face/start','face/complete','submit-provider'];
const reviews = ['claim-next','current','current/evidence/{kind}','current/approve','current/reject'];
describe('Generated eKYC contract, including blocked native transport', () => {
  it.each(mobile)('documents owned verification %s with authentication and strict response contracts', suffix => {
    const method = ['status','challenge'].includes(suffix) ? 'get' : 'post';
    const operation = api.paths['/api/identity/verification/' + suffix][method];
    expect(operation['x-roles']).toEqual(['learner','tutor']);
    expect(operation.security).toContainEqual({ bearer: [] });
    expect(operation.responses[method === 'post' && suffix === 'start' ? '201' : '200'].content['application/json'].schema.$ref).toMatch(/^#\/components\/schemas\/Identity/);
    expect(operation.responses['422'].content['application/json'].schema.$ref).toBe('#/components/schemas/ApiError');
  });
  it.each(reviews)('documents assignment-only Admin operation %s', suffix => {
    const method = suffix === 'current' || suffix.includes('/evidence/') ? 'get' : 'post';
    const operation = api.paths['/api/admin/identity/reviews/' + suffix][method];
    expect(operation['x-roles']).toEqual(['admin']);
    expect(operation.security).toContainEqual({ bearer: [] });
    expect(operation.responses['200'].content).toBeTruthy();
  });
  it('does not expose the retired Face SDK upload proxy through NestJS', () => {
    for (const suffix of ['', '/start', '/video']) expect(api.paths['/api/v2/liveness' + suffix]).toBeUndefined();
  });
  it('retires all arbitrary Admin decisions, including array-route operation IDs', () => {
    for (const action of ['approve','reject']) {
      const operation = api.paths[`/api/admin/identity/{id}/${action}`].post;
      expect(operation['x-roles']).toEqual(['admin']);
      expect(Object.keys(operation.responses).some(key => key.startsWith('2'))).toBe(false);
      expect(operation.responses['410']).toBeTruthy();
    }
  });
  it('roundtrips contract generation and keeps private storage/document/biometric fields out of JSON responses', () => {
    const rebuilt = structuredClone(api); addResponseContracts(rebuilt);
    for (const name of ['IdentityStart','IdentityStatus','IdentityReview','IdentityReviewDecision','IdentityDecision']) {
      expect(api.components.schemas[name]).toEqual(rebuilt.components.schemas[name]);
      expect(JSON.stringify(api.components.schemas[name])).not.toMatch(/storageKey|numberCiphertext|documentNumber|Base64|selfieBase64/);
    }
    expect(api.components.schemas.IdentityReviewApproveDto.properties.evidenceReviewed.enum).toEqual([true]);
  });
  it('documents scoped grant expiry and headers without exposing internal authorization or the retired Document gateway', () => {
    for (const suffix of ['start','transport-grant']) {
      expect(api.paths['/api/identity/verification/document/' + suffix].post.responses['200'].content['application/json'].schema.$ref)
        .toBe('#/components/schemas/IdentityDocumentCapture');
    }
    expect(api.components.schemas.IdentityDocumentCapture.required).toContain('grantExpiresAt');
    expect(api.components.schemas.IdentityDocumentCapture.properties.httpHeaders.required).toContain('Authorization');
    expect(api.paths['/api/internal/ekyc/upload/authorize']).toBeUndefined();
    expect(api.paths['/api/v2/transaction/start']).toBeUndefined();
  });
});
