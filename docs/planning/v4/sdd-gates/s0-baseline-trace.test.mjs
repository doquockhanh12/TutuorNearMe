import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (relative) => readFileSync(new URL(relative, import.meta.url), 'utf8');
const manifest = JSON.parse(read('../../v4.3/integration-manifest.json'));
const openapi = JSON.parse(read('../../../api/openapi.json'));
const routeSource = read('../../../../apps/web/src/App.jsx');

test('BASE-01 — current Website routes and V4.3 requirements have owners and testcase references', () => {
  const liveRoutes = new Set(
    [...routeSource.matchAll(/<Route\s+path=(["'])(.*?)\1/g)].map((match) => match[2]),
  );
  assert.deepEqual(liveRoutes, new Set(manifest.uiRoutes.map(({ route }) => route)));

  const flowCodes = new Set(manifest.flows.map(({ code }) => code));
  const suiteCodes = new Set(manifest.e2eSuites.map(({ code }) => code));
  for (const route of manifest.uiRoutes) {
    assert(route.role && route.steps && route.acceptanceCriteria, `${route.id} is missing its role or acceptance`);
    assert(flowCodes.has(route.flow), `${route.id} has no owning flow`);
    const suites = Array.isArray(route.e2eSuites) ? route.e2eSuites : route.e2eSuites.split(',').map(code => code.trim());
    assert(suites.length && suites.every(code => suiteCodes.has(code)), `${route.id} has an unknown E2E reference`);
  }

  const traceIds = new Set([
    ...manifest.apis.map(({ id }) => id),
    ...manifest.legacyWeb.map(({ id }) => id),
    ...manifest.requirements.map(({ id }) => id),
    ...manifest.flowTestCases.map(({ testId }) => testId),
    ...manifest.e2eTestCases.map(({ testId }) => testId),
    ...manifest.crossCuttingTests.map(({ id }) => id),
  ]);
  for (const requirement of manifest.requirements) {
    const ids = requirement.relatedCasesOrApis.match(/(?:TE|TF)-[A-Z0-9]+-\d+|[A-Z]+-\d+/g) ?? [];
    assert(requirement.locator && requirement.flows && ids.length && ids.every((id) => traceIds.has(id)), `Unresolved trace: ${requirement.id}`);
  }

  for (const api of manifest.apis) {
    assert(flowCodes.has(api.flow), `${api.id} has no owning flow`);
    assert(api.scopeClass && api.testCases.length > 0, `${api.id} has no disposition or testcase`);
    assert(api.testCases.every((entry) => entry.apiId === api.id && entry.slice === api.slice), `${api.id} has an unowned testcase`);
  }
});

test('BASE-03 — every Web Core operation has a contract case and a boundary case', () => {
  const webCore = manifest.apis.filter((api) => api.scopeClass === 'WEB_CORE_V1');
  assert.equal(webCore.length, 267);
  for (const api of webCore) {
    const route = api.path.replace(/:([\w]+)/g, '{$1}');
    const operation = openapi.paths[route]?.[api.normalizedMethod.toLowerCase()];
    assert(operation?.responses && api.resolvedRole && api.guardShort, `${api.id} has no response or guard contract`);
    const cases = new Set(api.testCases.map(({ testId }) => testId.slice(api.id.length + 3)));
    if (api.guardOutcome) {
      assert(cases.has('GUARD') && cases.has('WEB-0CALL'), `${api.id} has incomplete guard cases`);
    } else if (api.id === 'API-306') {
      assert(cases.has('BALANCE') && cases.has('AUTH') && cases.has('ERROR'), 'API-306 has incomplete balance cases');
    } else if (api.isMutation) {
      assert(cases.has('MUTATION') && cases.has('DTO-400') && cases.has('AUTH-CSRF'), `${api.id} has incomplete write cases`);
    } else {
      assert(cases.has('CONTRACT') && cases.has('AUTH-RBAC'), `${api.id} has incomplete read cases`);
    }
  }
});
