import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = path.dirname(fileURLToPath(import.meta.url));
const prior = path.resolve(directory, '../v4');
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const expectedFiles = ['integration-manifest.json', 'checklist-template.json', 'TutorNearMe_Web_V4.3.md', 'TutorNearMe_Web_V4.3.docx',
  'TutorNearMe_Web_V4.3.xlsx', 'auth-contract.mjs', 'build-v4.3.mjs', 'track-v4.3.mjs', 'verify-v4.3.mjs'];

export function verifyFrozen() {
  const lock = read(path.join(directory, 'v4.3-baseline.lock.json'));
  assert.equal(lock.baseline, 'V4.3');
  assert.equal(lock.algorithm, 'SHA-256');
  assert.deepEqual(Object.keys(lock.files).sort(), [...expectedFiles].sort());
  for (const [file, expected] of Object.entries(lock.files)) assert.equal(sha(path.join(directory, file)), expected, file);
  const predecessor = path.join(prior, 'v4.2-baseline.lock.json');
  assert.deepEqual(lock.predecessor, { baseline: 'V4.2', lockSha256: sha(predecessor) });
  for (const [file, expected] of Object.entries(read(predecessor).files)) assert.equal(sha(path.join(prior, file)), expected, file);
  return lock;
}

function verifyManifest() {
  const manifest = read(path.join(directory, 'integration-manifest.json'));
  const template = read(path.join(directory, 'checklist-template.json'));
  const older = read(path.join(prior, 'integration-manifest.json'));
  assert.equal(manifest.meta.version, 'V4.3');
  assert.equal(template.manifestSha256, sha(path.join(directory, 'integration-manifest.json')));
  assert.equal(manifest.legacyWeb.filter(row => row.required).length, 290);
  assert.deepEqual(manifest.legacyWeb, older.legacyWeb);
  assert.deepEqual(manifest.e2eSuites, older.e2eSuites);
  assert.deepEqual(manifest.gates, older.gates);
  assert.deepEqual(manifest.slices.filter(s => s.id !== 'S1'), older.slices.filter(s => s.id !== 'S1'));
  for (const collection of ['apis', 'uiRoutes']) {
    const after = manifest[collection];
    assert.equal(new Set(after.map(value => value.id)).size, after.length);
    assert.deepEqual(after.filter(item => item.slice !== 'S1'), older[collection].filter(item => item.slice !== 'S1'));
  }
  assert.equal(manifest.meta.counts.apisTotal, manifest.apis.length);
  assert.equal(manifest.meta.counts.apiTestsTotal, manifest.apis.reduce((sum, api) => sum + api.testCases.length, 0));
  assert.equal(manifest.meta.counts.uiRoutesUnique, manifest.uiRoutes.length);
  const login = manifest.apis.find(row => row.id === 'API-200');
  assert.equal(login.isPublic, true);
  assert.match(login.testCases.find(row => row.testId === 'T-API-200-MUTATION').expect, /account_selection_required/);
  assert.equal(manifest.apis.find(row => row.id === 'API-307').path, '/api/auth/account/select/create-role');
  for (const stage of template.stages) {
    const apiItems = stage.items.filter(item => item.type === 'api');
    assert.equal(apiItems.length, manifest.apis.filter(api => api.slice === stage.id).length);
    assert.equal(new Set(stage.items.map(item => item.id)).size, stage.items.length);
    assert(stage.items.every(item => item.tests.length && item.acceptance && !item.done && !item.evidence));
    for (const item of apiItems) {
      const api = manifest.apis.find(candidate => candidate.id === item.id);
      assert.deepEqual(item.tests, api.testCases.map(test => test.testId));
    }
  }
  return manifest;
}

function verifyOOXML(manifest) {
  const script = `
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $dir = $env:TNM_V43_ARTIFACT_DIR
    $workbook = [IO.Compression.ZipFile]::OpenRead((Join-Path $dir 'TutorNearMe_Web_V4.3.xlsx'))
    $document = [IO.Compression.ZipFile]::OpenRead((Join-Path $dir 'TutorNearMe_Web_V4.3.docx'))
    function Xml($entry) {
      $stream = $entry.Open()
      try { $xml = [System.Xml.XmlDocument]::new(); $xml.Load($stream); return ,$xml }
      finally { $stream.Dispose() }
    }
    try {
      foreach ($archive in @($workbook, $document)) {
        foreach ($entry in $archive.Entries | Where-Object { $_.Name -match '\\.(xml|rels)$' }) { [void](Xml $entry) }
      }
      $sheets = @($workbook.Entries | Where-Object { $_.FullName -match '^xl/worksheets/sheet[0-9]+\\.xml$' })
      if ($sheets.Count -ne 16) { throw 'Workbook phải có 16 sheet' }
      $test = Xml ($workbook.GetEntry('xl/worksheets/sheet7.xml'))
      $legacy = Xml ($workbook.GetEntry('xl/worksheets/sheet14.xml'))
      $body = Xml ($document.GetEntry('word/document.xml'))
      $testCount = $test.SelectNodes('//*[local-name()="sheetData"]/*[local-name()="row"]').Count
      $legacyCount = $legacy.SelectNodes('//*[local-name()="sheetData"]/*[local-name()="row"]').Count
      if ($testCount -ne ${manifest.meta.counts.apiTestsTotal + 3} -or $legacyCount -ne 294) { throw 'Thiếu hàng trong workbook' }
      if ($test.DocumentElement.InnerText -notmatch 'T-API-307-WEB-SYNC' -or $body.DocumentElement.InnerText -notmatch 'V4\.3') { throw 'Thiếu nội dung V4.3' }
      Write-Output ('PASS OOXML ' + $sheets.Count + ' sheet, ' + ($testCount - 3) + ' test API, ' + ($legacyCount - 3) + ' dòng Legacy.')
    } finally { $workbook.Dispose(); $document.Dispose() }`;
  execFileSync('powershell.exe', ['-NoProfile', '-Command', `$ErrorActionPreference = 'Stop'; ${script}`], {
    env: { ...process.env, TNM_V43_ARTIFACT_DIR: directory }, stdio: 'inherit',
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const lock = verifyFrozen();
  verifyOOXML(verifyManifest());
  console.log(`PASS V4-ARTIFACTS V4.3. ${Object.keys(lock.files).length} SHA-256 và baseline V4.2.`);
}
