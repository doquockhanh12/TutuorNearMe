/**
 * Android native diagnostics only. SDK results remain local and never grant identity verification.
 * Requires an Expo Development Build containing Regula; Expo Go cannot load the native bridge.
 */
import { Asset } from 'expo-asset';
import * as FileSystem from 'expo-file-system/legacy';
import { NativeModules, Platform } from 'react-native';

export class RegulaDiagnosticError extends Error {
  constructor(code, phase, sdkCode) {
    super(code);
    this.name = 'RegulaDiagnosticError';
    this.code = code;
    this.phase = phase;
    this.sdkCode = sdkCode;
  }
}

let sdk;
let initialized = false;
let opticalScanCompleted = false;
let running = false;

async function loadSdk() {
  if (Platform.OS !== 'android') throw new RegulaDiagnosticError('ANDROID_REQUIRED');
  if (typeof NativeModules.RNDocumentReader?.exec !== 'function') {
    throw new RegulaDiagnosticError('NATIVE_SDK_UNAVAILABLE');
  }
  // Import only after checking the bridge: SDK import constructs a native event emitter.
  sdk ??= await import('@regulaforensics/document-reader');
  return sdk.DocumentReader.instance;
}

function sdkError(error, phase, fallback) {
  if (error instanceof RegulaDiagnosticError) return error;
  // RFIDConfig's default UI callback returns DocReaderException, not RFIDException.
  const codes = sdk?.ErrorCodes;
  const number = Number.isInteger(error?.code) ? error.code : undefined;
  const symbol = Object.keys(codes || {}).find(key => /^[A-Za-z][A-Za-z0-9_]*$/.test(key) && codes[key] === number);
  return new RegulaDiagnosticError(symbol ? `REGULA_${symbol}` : fallback, phase, number);
}

async function readLicenseBase64() {
  try {
    const asset = Asset.fromModule(require('../../assets/licenses/regula.license'));
    await asset.downloadAsync();
    const uri = asset.localUri || asset.uri;
    if (!uri) throw new RegulaDiagnosticError('LICENSE_NOT_FOUND');
    const data = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
    if (!data) throw new RegulaDiagnosticError('LICENSE_EMPTY');
    return data;
  } catch (error) {
    if (error instanceof RegulaDiagnosticError) throw error;
    throw new RegulaDiagnosticError('LICENSE_READ_FAILED');
  }
}

export async function initializeRegulaDocument() {
  if (running) throw new RegulaDiagnosticError('SDK_BUSY');
  running = true;
  try {
    const reader = await loadSdk();
    if (initialized && await reader.isReady()) return { status: 'ready', capabilities: getRegulaDiagnosticState().capabilities };
    initialized = false;
    opticalScanCompleted = false;
    const license = await readLicenseBase64();
    const [dbReady, dbError] = await reader.prepareDatabase('Full');
    if (!dbReady) throw sdkError(dbError, 'database', 'DOCUMENT_DB_FAILED');
    const [success, error] = await reader.initialize(new sdk.InitConfig(license));
    if (!success) throw sdkError(error, 'initialize', 'REGULA_INITIALIZATION_FAILED');
    if (!await reader.isReady()) throw new RegulaDiagnosticError('NOT_INITIALIZED');
    initialized = true;
    return { status: 'ready', capabilities: getRegulaDiagnosticState().capabilities };
  } catch (error) {
    initialized = false;
    opticalScanCompleted = false;
    throw sdkError(error, 'initialize', 'REGULA_INITIALIZATION_FAILED');
  } finally {
    running = false;
  }
}

function completion(phase, start) {
  return new Promise((resolve, reject) => {
    try {
      start((action, results, error) => {
        if (error) return reject(sdkError(error, phase, phase === 'nfc' ? 'NFC_READ_ERROR' : 'DOCUMENT_SCAN_ERROR'));
        if (action === sdk.DocReaderAction.CANCEL) return reject(new RegulaDiagnosticError('OPERATION_CANCELLED', phase));
        if (action === sdk.DocReaderAction.TIMEOUT) return reject(new RegulaDiagnosticError('OPERATION_TIMEOUT', phase));
        if (action === sdk.DocReaderAction.ERROR) return reject(new RegulaDiagnosticError('OPERATION_FAILED', phase));
        // Intermediate pages and progress never count as a complete scan.
        if (action === sdk.DocReaderAction.COMPLETE) {
          if (!results) return reject(new RegulaDiagnosticError('EMPTY_RESULT', phase));
          resolve();
        }
      });
    } catch (error) {
      reject(sdkError(error, phase, 'OPERATION_FAILED'));
    }
  });
}

export async function scanDocumentWithRegula() {
  if (running) throw new RegulaDiagnosticError('SDK_BUSY');
  if (!initialized) throw new RegulaDiagnosticError('NOT_INITIALIZED');
  running = true;
  opticalScanCompleted = false;
  try {
    const reader = await loadSdk();
    if (!await reader.isReady()) { initialized = false; throw new RegulaDiagnosticError('NOT_INITIALIZED'); }
    await completion('scan', callback => reader.startScanner(sdk.ScannerConfig.withScenario(sdk.Scenario.FULL_PROCESS), callback));
    opticalScanCompleted = true;
    return { scanned: true, verified: false, note: 'SDK đã hoàn tất quét; chưa xác minh CCCD hoặc danh tính.' };
  } catch (error) {
    throw sdkError(error, 'scan', 'DOCUMENT_SCAN_ERROR');
  } finally {
    running = false;
  }
}

export async function readNfcWithRegula() {
  if (running) throw new RegulaDiagnosticError('SDK_BUSY');
  if (!initialized) throw new RegulaDiagnosticError('NOT_INITIALIZED');
  if (!opticalScanCompleted) throw new RegulaDiagnosticError('SCAN_REQUIRED_BEFORE_NFC');
  running = true;
  try {
    const reader = await loadSdk();
    if (!await reader.isReady()) { initialized = false; opticalScanCompleted = false; throw new RegulaDiagnosticError('NOT_INITIALIZED'); }
    if (reader.license?.isRfidAvailable === false) throw new RegulaDiagnosticError('NFC_NOT_LICENSED');
    if (!await reader.isRFIDAvailableForUse()) throw new RegulaDiagnosticError('NFC_UNAVAILABLE');
    await completion('nfc', callback => reader.rfid(new sdk.RFIDConfig(callback)));
    return { read: true, verified: false, note: 'SDK đã hoàn tất đọc chip; chữ ký, chứng thư và danh tính chưa được server xác thực.' };
  } catch (error) {
    throw sdkError(error, 'nfc', 'NFC_READ_ERROR');
  } finally {
    running = false;
  }
}

export function getRegulaDiagnosticState() {
  const licensed = initialized ? sdk?.DocumentReader.instance.license?.isRfidAvailable : undefined;
  return { initialized, opticalScanCompleted, running, capabilities: {
    vietnameseCccd: 'unverified',
    nfcLicense: typeof licensed === 'boolean' ? (licensed ? 'licensed' : 'not_licensed') : 'unverified',
    nfcCryptography: 'unverified',
    faceMatching: 'unverified',
    liveness: 'unverified',
  } };
}
