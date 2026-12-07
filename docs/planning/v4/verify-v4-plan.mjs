import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { ACCEPTANCE_CASES } from './v4-domain-knowledge.mjs';

const V4_DIR = path.dirname(fileURLToPath(import.meta.url));
const MANIFEST_PATH = path.join(V4_DIR, 'integration-manifest.json');
const MD_PATH = path.join(V4_DIR, 'TutorNearMe_vNext_Ke_hoach_Tich_hop_Web_V4.md');
const XLSX_PATH = path.join(V4_DIR, 'TutorNearMe_vNext_Testcase_Web_V4.xlsx');
const DOCX_PATH = path.join(V4_DIR, 'TutorNearMe_vNext_Ke_hoach_Tich_hop_Web_V4.docx');

function assert(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exitCode = 1;
    throw new Error(msg);
  }
}

function main() {
  console.log('=== 1. Verifying SSOT integration-manifest.json ===');
  assert(fs.existsSync(MANIFEST_PATH), 'Missing integration-manifest.json');
  const m = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const sliceIds = new Set(m.slices.map(s => s.id));
  const flowIds = new Set(m.flows.map(f => f.code));
  const suiteIds = new Set(m.e2eSuites.map(s => s.code));
  const tests = [...m.apis.flatMap(a => a.testCases), ...m.flowTestCases, ...m.e2eTestCases, ...m.crossCuttingTests];
  assert(new Set(tests.map(t => t.testId || t.id)).size === tests.length, 'Test IDs must be unique across layers');
  assert(tests.every(t => sliceIds.has(t.slice) && t.steps && t.expect), 'Testcase without owner, steps or expected result');

  // APIs
  assert(m.apis.length === 306, `Expected 306 APIs, got ${m.apis.length}`);
  const apiIds = new Set(m.apis.map(a => a.id));
  assert(apiIds.size === m.apis.length, 'Duplicate API IDs found');
  const mountedApis = m.apis.filter(a => a.mountedInCodebase);
  assert(mountedApis.length === 300, `Expected 300 mounted APIs, got ${mountedApis.length}`);
  const coreApis = m.apis.filter(a => a.scopeClass === 'WEB_CORE_V1');
  assert(coreApis.length === 266, `Expected 266 WEB_CORE_V1 APIs, got ${coreApis.length}`);

  assert(new Set(m.apis.map(a => a.normalizedKey)).size === m.apis.length, 'Duplicated API method and path');
  assert(m.meta.extraMountedNotInV3.length === 0, 'Mounted route missing from inventory');
  assert(coreApis.every(a => a.inMainOpenApi && (a.contract.success.length || a.guardOutcome)), 'Web Core API has no main OpenAPI contract or classified boundary');
  assert(m.meta.counts.apiTestsTotal === m.apis.reduce((count, api) => count + api.testCases.length, 0), 'API test count does not match test rows');
  for (const a of m.apis) {
    assert(flowIds.has(a.flow), `Missing owner flow for ${a.id}`);
    assert(a.testCases.every(t => t.apiId === a.id && t.slice === a.slice && t.flow === a.flow), `Invalid testcase ownership for ${a.id}`);
    if (a.guardOutcome && a.mountedInCodebase) {
      assert(!a.expectedSuccessCode && a.testCases.some(t => t.expect === a.guardOutcome), `Missing exact guard outcome for ${a.id}`);
    }
    assert(a.slice && /^S[0-6]$/.test(a.slice), `Invalid slice on ${a.id}: ${a.slice}`);
    assert(a.acceptanceCriteria && a.acceptanceCriteria.length > 20, `Missing acceptanceCriteria on ${a.id}`);
    assert(Array.isArray(a.testCases) && a.testCases.length >= 1, `No testCases on ${a.id}`);
    if (a.mountedInCodebase) {
      assert(!a.guardShort.includes('cần đối chiếu'), `Mounted ${a.id} still has unresolved guardShort`);
      assert(!a.resolvedRole.includes('cần khóa'), `Mounted ${a.id} still has unresolved role`);
    }
  }
  const charity = m.apis.find(a => a.id === 'API-306');
  assert(charity?.mountedInCodebase && !charity.isPublic && charity.path === '/api/charity-fund/balance' &&
    charity.inMainOpenApi && charity.testCases.length === 5, 'Missing authenticated charity API, OpenAPI contract or cases');
  assert(m.scopeDecisions?.length === 3 && m.apis.find(a => a.id === 'API-241')?.scopeClass === 'OUT_OF_WEB_NATIVE_KYC',
    'Missing V4 scope decisions or eKYC start boundary');
  console.log(`  PASS: ${m.apis.length} APIs verified (${mountedApis.length} mounted, ${coreApis.length} WEB_CORE_V1, ${m.meta.counts.apiTestsTotal} API test cases).`);

  // Flows & Flow Tests
  assert(m.flows.length === 33, `Expected 33 Flows, got ${m.flows.length}`);
  assert(m.flowTestCases.length === m.flows.length * 4 + ACCEPTANCE_CASES.length, 'Incorrect number of base/supplemental flow tests');
  for (const [id, source, , e2e] of ACCEPTANCE_CASES) {
    const test = m.flowTestCases.find(x => x.testId === id);
    assert(test?.sourceRef === source && e2e.split('/').every(code => suiteIds.has(code)), `Missing source/E2E links for ${id}`);
  }
  for (const fl of m.flows) {
    assert(fl.flowAcceptanceCriteria && fl.flowAcceptanceCriteria.length > 15, `Missing flow AC on ${fl.code}`);
    const tcs = m.flowTestCases.filter(x => x.flow === fl.code);
    assert([1, 2, 3, 4].every(i => tcs.some(t => t.testId === `TF-${fl.code}-0${i}`)), `Missing base flow case in ${fl.code}`);
    assert(tcs.length === fl.testCaseIds.length && tcs.every(t => fl.testCaseIds.includes(t.testId)), `Flow-to-case reference drift on ${fl.code}`);
    assert(fl.apiIds.every(id => apiIds.has(id)), `Invalid API reference on ${fl.code}`);
    assert(fl.e2eSuites.split(', ').every(code => m.e2eSuites.some(s => s.code === code && s.flows.split(', ').includes(fl.code))), `Broken E2E link on ${fl.code}`);
    const sigs = new Set(tcs.map(x => `${x.steps}|||${x.expect}`));
    assert(sigs.size === tcs.length, `Duplicate test case content inside flow ${fl.code}`);
  }
  const rewardsFlow = m.flows.find(f => f.code === 'REWARDS');
  assert(rewardsFlow?.flowAcceptanceCriteria?.includes('6/6 API REWARDS'), 'REWARDS flowAcceptanceCriteria must reflect 6/6 APIs');
  assert(m.requirements.find(r => r.id === 'REQ-078')?.status === 'ĐÃ CHỐT PHẠM VI V4', 'REQ-078 must be closed in V4');
  assert(m.requirements.find(r => r.id === 'REQ-110')?.status === 'ĐÃ CHỐT PHẠM VI V4', 'REQ-110 must be closed in V4');
  console.log(`  PASS: ${m.flows.length} flows + ${m.flowTestCases.length} unique base/supplemental flow cases.`);

  // E2E Suites & Tests
  assert(m.e2eSuites.length === 12, `Expected 12 E2E suites, got ${m.e2eSuites.length}`);
  assert(m.e2eTestCases.length === 48, `Expected 48 E2E tests, got ${m.e2eTestCases.length}`);
  for (const suite of m.e2eSuites) {
    const cases = m.e2eTestCases.filter(t => t.suiteCode === suite.code);
    assert(cases.length === suite.caseCount && cases.every(t => suite.caseIds.split(', ').includes(t.testId)), `E2E case IDs drifted for ${suite.code}`);
    assert(suite.flows.split(', ').every(code => flowIds.has(code)), `Invalid flow reference on ${suite.code}`);
  }
  for (const [slice, ids] of Object.entries({
    S2: ['TE-E03-02', 'TE-E04-02', 'TE-E04-03'],
    S3: ['TE-E03-01', 'TE-E03-03', 'TE-E03-04', 'TE-E04-01'],
    S6: ['TE-E04-04', 'TE-E12-01'],
  })) {
    assert(ids.every(id => m.e2eTestCases.some(t => t.testId === id && t.slice === slice)), `Invalid BIND/Admin/Release allocation to ${slice}`);
  }
  const e2eSigs = new Set(m.e2eTestCases.map(x => `${x.steps}|||${x.expect}`));
  assert(e2eSigs.size === 48, `Expected 48 unique E2E cases, found duplicates (${e2eSigs.size})`);
  console.log('  PASS: 12 E2E suites + 48 non-duplicate E2E test cases verified.');

  // UI, Calls, Legacy, Req, Sources, Gates, Slices
  assert(m.uiRoutes.length === 68, `Expected 68 UI routes, got ${m.uiRoutes.length}`);
  assert(m.uiCalls.length === 173, `Expected 173 UI calls, got ${m.uiCalls.length}`);
  const refactorCalls = m.uiCalls.filter(c => c.needsRefactor);
  assert(refactorCalls.length === 48, `Expected 48 UI calls needing refactor, got ${refactorCalls.length}`);
  assert(refactorCalls.every(c => c.refactorTarget && c.refactorTarget.length > 15), 'Missing refactorTarget on dynamic UI call');
  assert(m.legacyWeb.length === 291 && m.legacyWeb.filter(t => t.required).length === 290 &&
    m.legacyWeb.find(t => t.id === 'TUT-22')?.required === false, 'Legacy Web relevance drifted');
  assert(m.crossCuttingTests?.length === 16, `Expected 16 Cross-Cutting tests, got ${m.crossCuttingTests?.length}`);
  for (const g of ['429-Throttle', 'Security', 'A11y']) {
    assert(m.crossCuttingTests.some(cc => cc.group === g), `Missing Cross-Cutting group ${g}`);
  }
  assert(m.crossCuttingTests.find(c => c.id === 'CC-429-01')?.target.includes('5 req / 60s'), 'CC-429-01 must assert 5 req / 60s on login');
  assert(m.flowTestCases.find(f => f.testId === 'TF-APPEAL-01')?.steps.includes('classCloseoutAt'), 'TF-APPEAL-01 must anchor 24h to classCloseoutAt');
  assert(m.e2eTestCases.find(e => e.testId === 'TE-E04-04')?.expect.includes('/api/classes/:classId/reports'), 'TE-E04-04 must wire real class post report API');
  assert(!m.e2eTestCases.find(e => e.testId === 'TE-E04-04')?.expect.includes('BLOCKED'), 'TE-E04-04 must not claim class report is BLOCKED');
  assert(m.e2eTestCases.find(e => e.testId === 'TE-E07-03')?.slice === 'S5', 'TE-E07-03 must belong to S5');
  for (const id of ['TE-E07-01', 'TE-E07-02', 'TE-E07-04', 'TE-E11-04']) {
    assert(m.e2eTestCases.find(e => e.testId === id)?.slice === 'S4', `${id} must belong to S4`);
  }
  for (const id of ['TE-E11-01', 'TE-E11-02', 'TE-E11-03']) {
    assert(m.e2eTestCases.find(e => e.testId === id)?.slice === 'S6', `${id} must belong to S6`);
  }
  const e0701 = m.e2eTestCases.find(e => e.testId === 'TE-E07-01');
  assert(e0701?.steps.includes('classCloseoutAt + 24h') && e0701?.expect.includes('đủ điều kiện quyết toán') && e0701?.expect.includes('ghi sổ'), 'TE-E07-01 must enforce settlement & posted earnings check before payout');
  const appeal01 = m.flowTestCases.find(f => f.testId === 'TF-APPEAL-01');
  assert(appeal01?.expect.includes('đủ điều kiện quyết toán') && appeal01?.expect.includes('confirmed earnings'), 'TF-APPEAL-01 must require closed case + settlement eligibility before releasing HOLD');
  assert(Array.isArray(m.sddWorkflow) && m.sddWorkflow.length === 3, 'Missing 3-phase SDD workflow');
  for (const s of m.slices) {
    assert(s.legacyWebCount > 0, `Slice ${s.id} must have >= 1 Legacy Web case, got ${s.legacyWebCount}`);
  }
  assert(m.requirements.length === 162 && m.requirements.every(r => r.locator && r.relatedCasesOrApis && r.flows), 'Incomplete requirement traceability');
  const traceIds = new Set([...m.apis, ...m.legacyWeb, ...tests, ...m.requirements].map(row => row.testId || row.id));
  for (const req of m.requirements) {
    const refs = req.relatedCasesOrApis.match(/(?:TE|TF)-[A-Z0-9]+-\d+|[A-Z]+-\d+/g) || [];
    assert(refs.length > 0 && refs.every(id => traceIds.has(id)), `Missing referenced case/API for ${req.id}`);
  }
  assert(m.sources.length === 13, `Expected 13 Sources, got ${m.sources.length}`);
  assert(m.gates.length === 15, `Expected 15 Gates, got ${m.gates.length}`);
  assert(m.slices.length === 7, `Expected 7 Slices, got ${m.slices.length}`);
  console.log('  PASS: 68 UI routes, 173 UI calls (48 refactor), 16 Cross-Cutting, 291 Legacy Web (distributed S0..S6), 162 Reqs, 13 Sources, 15 Gates, 7 Slices verified.');

  // 2. Markdown check
  console.log('=== 2. Verifying Markdown Plan ===');
  assert(fs.existsSync(MD_PATH), 'Missing Markdown plan');
  const md = fs.readFileSync(MD_PATH, 'utf8');
  for (const s of m.slices) assert(md.includes(`**${s.id}**`), `MD missing slice ${s.id}`);
  for (const g of m.gates) assert(md.includes(`**${g.id}**`), `MD missing gate ${g.id}`);
  for (const fl of m.flows) assert(md.includes(`**${fl.code}**`), `MD missing flow ${fl.code}`);
  assert(!md.includes('5/5 API REWARDS'), 'MD still contains stale 5/5 API REWARDS text');
  assert(!md.includes('54 controller'), 'MD still contains stale 54 controller text');
  assert(md.includes('6/6 API REWARDS') && md.includes(`${m.meta.counts.mountedControllerFiles} file controller`), 'MD missing updated REWARDS/controller counts');
  assert(md.includes('## 10.') && md.includes('CC-429-01') && md.includes('## 11.'), 'MD missing Cross-Cutting & SDD sections');
  console.log(`  PASS: Markdown verified (${Buffer.byteLength(md, 'utf8')} bytes, all Slices/Gates/Flows present).`);

  // 3. Reverse-parse XLSX & DOCX via .NET ZipFile + [xml]
  console.log('=== 3. Verifying XLSX & DOCX OOXML/ZIP integrity via .NET ===');
  const psScript = `
Add-Type -AssemblyName System.IO.Compression.FileSystem
$ErrorActionPreference = 'Stop'

function Test-OoxmlPackage($zipPath) {
  if (-not (Test-Path $zipPath)) { throw "Missing $zipPath" }
  $z = [System.IO.Compression.ZipFile]::OpenRead($zipPath)
  $xmlCount = 0
  foreach ($e in $z.Entries) {
    if ($e.FullName.Contains('\\')) { throw "Backslash entry in ZIP: $($e.FullName)" }
    if ($e.FullName.EndsWith('.xml') -or $e.FullName.EndsWith('.rels')) {
      $sr = New-Object System.IO.StreamReader($e.Open(), [System.Text.Encoding]::UTF8)
      $txt = $sr.ReadToEnd(); $sr.Close()
      $x = [xml]$txt
      $xmlCount++
    }
  }
  $z.Dispose()
  return $xmlCount
}

$xXml = Test-OoxmlPackage '${XLSX_PATH}'
$dXml = Test-OoxmlPackage '${DOCX_PATH}'

# Verify workbook sheets and report their row counts.
$zx = [System.IO.Compression.ZipFile]::OpenRead('${XLSX_PATH}')
$wbSr = New-Object System.IO.StreamReader($zx.GetEntry('xl/workbook.xml').Open(), [System.Text.Encoding]::UTF8)
[xml]$wb = $wbSr.ReadToEnd(); $wbSr.Close()
$relsSr = New-Object System.IO.StreamReader($zx.GetEntry('xl/_rels/workbook.xml.rels').Open(), [System.Text.Encoding]::UTF8)
[xml]$rels = $relsSr.ReadToEnd(); $relsSr.Close()
$relMap = @{}
foreach ($r in $rels.Relationships.Relationship) { $relMap[$r.Id] = 'xl/' + $r.Target }
$sheetCounts = @()
foreach ($sh in $wb.workbook.sheets.sheet) {
  $rid = $sh.GetAttribute('id', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships')
  $sSr = New-Object System.IO.StreamReader($zx.GetEntry($relMap[$rid]).Open(), [System.Text.Encoding]::UTF8)
  [xml]$sXml = $sSr.ReadToEnd(); $sSr.Close()
  $rc = @($sXml.worksheet.sheetData.row).Count
  $sheetCounts += "$($sh.name)=$rc"
}
$zx.Dispose()

# Verify DOCX contains each API ID and E2E suite prefix.
$zd = [System.IO.Compression.ZipFile]::OpenRead('${DOCX_PATH}')
$docSr = New-Object System.IO.StreamReader($zd.GetEntry('word/document.xml').Open(), [System.Text.Encoding]::UTF8)
$docText = $docSr.ReadToEnd(); $docSr.Close()
$zd.Dispose()
for ($i = 1; $i -le ${m.apis.length}; $i++) {
  $code = ('API-{0:D3}' -f $i)
  if (-not $docText.Contains($code)) { throw "DOCX missing $code" }
}
foreach ($e in 1..12) {
  $ec = ('E{0:D2}' -f $e)
  if (-not $docText.Contains($ec)) { throw "DOCX missing $ec" }
}

Write-Output "XLSX_XML_OK=$xXml"
Write-Output "DOCX_XML_OK=$dXml"
Write-Output ("SHEETS(" + $sheetCounts.Count + "): " + ($sheetCounts -join '; '))
`;

  const out = execFileSync('powershell', ['-NoProfile', '-Command', psScript], { encoding: 'utf8' });
  console.log(out.trim());
  assert(out.includes('SHEETS(16):') && out.includes('Quyết định V4=6') && out.includes('Cross-Cutting & SDD=19') &&
    out.includes(`Test API V4=${m.meta.counts.apiTestsTotal + 3}`) && out.includes(`Test Luồng V4=${m.flowTestCases.length + 3}`) &&
    out.includes(`Test E2E V4=${m.e2eTestCases.length + 3}`), 'Workbook row counts differ from manifest');
  console.log('V4 planning artifacts passed structural validation.');
}

main();
