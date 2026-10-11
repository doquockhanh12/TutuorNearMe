import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from '@babel/parser';

const source = readFileSync(new URL('../src/services/regulaDocument.js', import.meta.url), 'utf8');
const enumSource = readFileSync(new URL('../node_modules/@regulaforensics/document-reader/www/types/info/DocReaderException.d.ts', import.meta.url), 'utf8');
const ErrorCodes = Object.fromEntries([...enumSource.matchAll(/^\s+(\w+) = (-?\d+),/gm)].map(([, key, value]) => [key, Number(value)]));
const actionSource = readFileSync(new URL('../node_modules/@regulaforensics/document-reader/www/types/index.d.ts', import.meta.url), 'utf8').split('export declare enum DocReaderAction {')[1].split('}')[0];
const DocReaderAction = Object.fromEntries([...actionSource.matchAll(/^\s+(\w+) = (-?\d+),/gm)].map(([, key, value]) => [key, Number(value)]));

// Only callback protocol metadata is simulated; there are no CCCD, face or NFC data fixtures.
function harness() {
  let scanCallback, nfcCallback, imports = 0;
  const reader = {
    license: { isRfidAvailable: true }, isReady: async () => true,
    isRFIDAvailableForUse: async () => true,
    prepareDatabase: async () => [true, null], initialize: async () => [true, null],
    startScanner: (_config, callback) => { scanCallback = callback; },
    rfid: config => { nfcCallback = config.callback; },
  };
  const native = { RNDocumentReader: { exec() {} } }, platform = { OS: 'android' };
  const module = { DocumentReader: { instance: reader }, ErrorCodes, DocReaderAction,
    InitConfig: class {}, ScannerConfig: { withScenario: value => value }, Scenario: { FULL_PROCESS: 'FullProcess' },
    RFIDConfig: class { constructor(callback) { this.callback = callback; } } };
  const fs = { EncodingType: { Base64: 'base64' }, readAsStringAsync: async () => 'opaque-test-license' };
  const asset = { fromModule: () => ({ localUri: 'file://unit-test', downloadAsync: async () => {} }) };
  const code = source.replace(/^import .*;\r?$/gm, '').replace(/export /g, '')
    .replace("import('@regulaforensics/document-reader')", 'loadSdkModule()');
  const api = new Function('Asset', 'FileSystem', 'NativeModules', 'Platform', 'loadSdkModule', 'require',
    code + '\nreturn { initializeRegulaDocument, scanDocumentWithRegula, readNfcWithRegula, getRegulaDiagnosticState };')
    (asset, fs, native, platform, async () => { imports++; return module; }, () => 1);
  return { api, reader, fs, native, platform, imports: () => imports,
    scan: (...args) => scanCallback(...args), nfc: (...args) => nfcCallback(...args) };
}
const tick = () => new Promise(resolve => setImmediate(resolve));
async function scanDone(h) {
  const pending = h.api.scanDocumentWithRegula();
  await tick();
  h.scan(DocReaderAction.COMPLETE, {}, null);
  return pending;
}

test('service and diagnostics parse as JavaScript/JSX (not a native build)', () => {
  for (const filename of ['src/services/regulaDocument.js', 'src/screens/RegulaDiagnostics.jsx']) {
    const file = new URL('../' + filename, import.meta.url);
    assert.ok(parse(readFileSync(file, 'utf8'), { sourceType: 'module', plugins: ['jsx'] }));
  }
});
test('Expo Go / absent bridge fails before SDK import, unsupported platform is distinct', async () => {
  const h = harness(); delete h.native.RNDocumentReader;
  await assert.rejects(h.api.initializeRegulaDocument(), { code: 'NATIVE_SDK_UNAVAILABLE' });
  assert.equal(h.imports(), 0);
  h.platform.OS = 'ios';
  await assert.rejects(h.api.initializeRegulaDocument(), { code: 'ANDROID_REQUIRED' });
});
test('license/database failures retain precise codes and do not disclose raw messages', async () => {
  const h = harness();
  h.reader.prepareDatabase = async () => [false, { code: ErrorCodes.FETCHING_DATABASE, message: 'private-data' }];
  await assert.rejects(h.api.initializeRegulaDocument(), e => e.code === 'REGULA_FETCHING_DATABASE' && e.sdkCode === 5 && !e.message.includes('private'));
  assert.equal(h.api.getRegulaDiagnosticState().initialized, false);
  h.reader.prepareDatabase = async () => [true, null];
  h.reader.initialize = async () => [false, { code: ErrorCodes.LICENSE_INVALID_DATE }];
  await assert.rejects(h.api.initializeRegulaDocument(), { code: 'REGULA_LICENSE_INVALID_DATE' });
  assert.equal(h.api.getRegulaDiagnosticState().running, false);
});
test('empty or unreadable license never initializes', async () => {
  const h = harness(); h.fs.readAsStringAsync = async () => '';
  await assert.rejects(h.api.initializeRegulaDocument(), { code: 'LICENSE_EMPTY' });
  h.fs.readAsStringAsync = async () => { throw Error('private-path'); };
  await assert.rejects(h.api.initializeRegulaDocument(), { code: 'LICENSE_READ_FAILED' });
});
test('CCCD, Face, Liveness and NFC authenticity remain unverified after initialization', async () => {
  const h = harness(); await h.api.initializeRegulaDocument();
  assert.deepEqual(h.api.getRegulaDiagnosticState().capabilities, { vietnameseCccd: 'unverified', nfcLicense: 'licensed',
    nfcCryptography: 'unverified', faceMatching: 'unverified', liveness: 'unverified' });
  await assert.rejects(h.api.readNfcWithRegula(), { code: 'SCAN_REQUIRED_BEFORE_NFC' });
});
for (const [action, code] of [[DocReaderAction.CANCEL, 'OPERATION_CANCELLED'], [DocReaderAction.TIMEOUT, 'OPERATION_TIMEOUT'], [DocReaderAction.ERROR, 'OPERATION_FAILED']]) {
  test('scan terminates safely for ' + code, async () => {
    const h = harness(); await h.api.initializeRegulaDocument();
    const pending = h.api.scanDocumentWithRegula(); const check = assert.rejects(pending, { code });
    await tick(); h.scan(action, {}, null); await check;
    assert.equal(h.api.getRegulaDiagnosticState().opticalScanCompleted, false);
    assert.equal(h.api.getRegulaDiagnosticState().running, false);
  });
}
test('partial pages do not finish; busy operations are rejected; complete scan leaks no results', async () => {
  const h = harness(); await h.api.initializeRegulaDocument();
  const pending = h.api.scanDocumentWithRegula(); await tick();
  h.scan(DocReaderAction.MORE_PAGES_AVAILABLE, {}, null);
  assert.equal(h.api.getRegulaDiagnosticState().running, true);
  await assert.rejects(h.api.readNfcWithRegula(), { code: 'SDK_BUSY' });
  h.scan(DocReaderAction.COMPLETE, {}, null);
  assert.deepEqual(Object.keys(await pending).sort(), ['note', 'scanned', 'verified']);
  const retry = h.api.scanDocumentWithRegula(); const check = assert.rejects(retry, { code: 'EMPTY_RESULT' });
  await tick(); h.scan(DocReaderAction.COMPLETE, null, null); await check;
  await assert.rejects(h.api.readNfcWithRegula(), { code: 'SCAN_REQUIRED_BEFORE_NFC' });
});
test('NFC distinguishes license from device usability and uses the default UI DocumentReader error namespace', async () => {
  const h = harness(); await h.api.initializeRegulaDocument(); await scanDone(h);
  h.reader.license.isRfidAvailable = false;
  await assert.rejects(h.api.readNfcWithRegula(), { code: 'NFC_NOT_LICENSED' });
  h.reader.license.isRfidAvailable = true; h.reader.isRFIDAvailableForUse = async () => false;
  await assert.rejects(h.api.readNfcWithRegula(), { code: 'NFC_UNAVAILABLE' });
  h.reader.isRFIDAvailableForUse = async () => true;
  const pending = h.api.readNfcWithRegula(); const check = assert.rejects(pending, { code: 'REGULA_RFID_ERROR', sdkCode: 12, phase: 'nfc' });
  await tick(); h.nfc(DocReaderAction.ERROR, null, { code: ErrorCodes.RFID_ERROR, message: 'private-data' }); await check;
});
test('NFC cancel/timeout are not chip authentication; no provider payload leaves diagnostics', async () => {
  const h = harness(); await h.api.initializeRegulaDocument(); await scanDone(h);
  for (const [action, code] of [[DocReaderAction.CANCEL, 'OPERATION_CANCELLED'], [DocReaderAction.TIMEOUT, 'OPERATION_TIMEOUT']]) {
    const pending = h.api.readNfcWithRegula(); const check = assert.rejects(pending, { code });
    await tick(); h.nfc(action, {}, null); await check;
  }
  const pending = h.api.readNfcWithRegula(); await tick(); h.nfc(DocReaderAction.COMPLETE, {}, null);
  assert.equal((await pending).verified, false);
  assert.equal(h.api.getRegulaDiagnosticState().capabilities.nfcCryptography, 'unverified');
});
