/** Native capture diagnostics only; a liveness transaction is not verified identity. */
import 'react-native-url-polyfill/auto';
import { NativeModules, Platform } from 'react-native';

export class RegulaFaceError extends Error {
  constructor(code, phase, sdkCode) {
    super(code);
    this.name = 'RegulaFaceError';
    this.code = code;
    this.phase = phase;
    this.sdkCode = sdkCode;
  }
}

let sdk;
let initialized = false;
let running = false;
const serviceUrl = process.env.EXPO_PUBLIC_REGULA_FACE_URL;

async function loadSdk() {
  if (!['android', 'ios'].includes(Platform.OS)) throw new RegulaFaceError('NATIVE_PLATFORM_REQUIRED');
  if (typeof NativeModules.RNFaceSDK?.exec !== 'function') throw new RegulaFaceError('FACE_NATIVE_SDK_UNAVAILABLE');
  // Import constructs a native event emitter, which cannot run in Expo Go.
  sdk ??= await import('@regulaforensics/face-sdk');
  return sdk.FaceSDK.instance;
}

function safeError(error, phase, fallback, codes) {
  if (error instanceof RegulaFaceError) return error;
  const number = Number.isInteger(error?.code) ? error.code : undefined;
  const symbol = Object.keys(codes || {}).find(key => /^[A-Za-z][A-Za-z0-9_]*$/.test(key) && codes[key] === number);
  return new RegulaFaceError(symbol ? `REGULA_FACE_${symbol}` : fallback, phase, number);
}

function configuredService() {
  if (typeof serviceUrl !== 'string' || !serviceUrl.trim()) throw new RegulaFaceError('FACE_SERVICE_NOT_CONFIGURED');
  let url;
  try { url = new URL(serviceUrl); } catch { throw new RegulaFaceError('FACE_SERVICE_INVALID'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new RegulaFaceError('FACE_SERVICE_INVALID');
  if (url.hostname === 'faceapi.regulaforensics.com') throw new RegulaFaceError('FACE_SERVICE_DEMO_NOT_ALLOWED');
  return url.toString();
}

/** Core Basic needs no mobile license. The configured service must have its own licensed, approved transport. */
export async function initializeRegulaFace() {
  if (running) throw new RegulaFaceError('FACE_SDK_BUSY');
  running = true;
  try {
    const url = configuredService();
    const reader = await loadSdk();
    initialized = false;
    if (await reader.isInitialized()) reader.deinitialize();
    reader.serviceUrl = url;
    const [success, error] = await reader.initialize();
    if (!success || error) throw safeError(error, 'initialize', 'FACE_INITIALIZATION_FAILED', sdk.InitErrorCode);
    if (!await reader.isInitialized()) throw new RegulaFaceError('FACE_NOT_INITIALIZED');
    initialized = true;
    return { initialized: true, verified: false };
  } catch (error) {
    initialized = false;
    throw safeError(error, 'initialize', 'FACE_INITIALIZATION_FAILED', sdk?.InitErrorCode);
  } finally {
    running = false;
  }
}

/** tag is correlation metadata only. NestJS must independently validate binding and provider results. */
export async function startRegulaLiveness({ tag, consentAcknowledged } = {}) {
  if (running) throw new RegulaFaceError('FACE_SDK_BUSY');
  if (!initialized) throw new RegulaFaceError('FACE_NOT_INITIALIZED');
  if (consentAcknowledged !== true) throw new RegulaFaceError('FACE_CONSENT_REQUIRED');
  if (typeof tag !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(tag)) throw new RegulaFaceError('FACE_SESSION_TAG_INVALID');
  running = true;
  try {
    const reader = await loadSdk();
    if (!await reader.isInitialized()) { initialized = false; throw new RegulaFaceError('FACE_NOT_INITIALIZED'); }
    const response = await reader.startLiveness({ config: new sdk.LivenessConfig({
      tag, locationTrackingEnabled: false, preventScreenRecording: true,
      livenessType: sdk.LivenessType.ACTIVE,
      recordingProcess: sdk.RecordingProcess.SYNCHRONOUS_UPLOAD,
    }) });
    if (response?.error) throw safeError(response.error, 'liveness', 'FACE_LIVENESS_FAILED', sdk.LivenessErrorCode);
    if (!response || response.liveness !== sdk.LivenessStatus.PASSED) throw new RegulaFaceError('FACE_LIVENESS_UNCONFIRMED', 'liveness');
    if (typeof response.transactionId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(response.transactionId) || response.tag !== tag) throw new RegulaFaceError('FACE_TRANSACTION_INVALID', 'liveness');
    // Do not expose the image, SDK score or raw error payload to UI/storage/logs.
    return { transactionId: response.transactionId, tag, captured: true, verified: false };
  } catch (error) {
    throw safeError(error, 'liveness', 'FACE_LIVENESS_FAILED', sdk?.LivenessErrorCode);
  } finally {
    running = false;
  }
}

export function getRegulaFaceState() {
  return { initialized, running, faceMatch: 'unverified', liveness: 'unverified' };
}
