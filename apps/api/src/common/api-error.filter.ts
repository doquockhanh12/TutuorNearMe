import { Catch, ConflictException, HttpException, Logger, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { STATUS_CODES } from 'node:http';
import type { Response } from 'express';
import { databaseErrorCode } from './database-error.js';
import { isUUID } from 'class-validator';
import { PayoutRemainderConsentRequired } from '../payments/payout-remainder.js';

const codes: Record<number, string> = {400:'INVALID_INPUT',401:'UNAUTHENTICATED',403:'FORBIDDEN',404:'NOT_FOUND',
  409:'CONFLICT',413:'PAYLOAD_TOO_LARGE',422:'EVIDENCE_INVALID',429:'RATE_LIMITED',500:'INTERNAL_ERROR',502:'UPSTREAM_UNAVAILABLE',503:'SERVICE_UNAVAILABLE'};
const educationLaw = 'Article 4, VBHN 04/VBHN-BGDĐT, https://chinhphu.vn/?classid=2629&docid=217950&pageid=27160';
const classConflicts: Record<string,{code:string;message:string}> = {
  TE004: { code: 'LEARNER_NEW_CLASSES_RESTRICTED', message: 'Learner cannot take this new class obligation' },
  TE005: { code: 'SCHOOL_CONFLICT', message: `TutorNearMe school conflict policy prevents matching. Reference: Clause 2, ${educationLaw}` },
  TE006: { code: 'PRIMARY_CURRICULUM_NOT_ALLOWED', message: `TutorNearMe does not allow tutoring general curriculum content for primary school. Reference: ${educationLaw}` },
  TE007: { code: 'EDUCATION_COMPLIANCE_REQUIRED', message: `This content requires an approved primary school classification. Reference: ${educationLaw}` },
  TE008: { code: 'EDUCATION_COMPLIANCE_REQUIRED', message: 'Required class declarations and current role document acceptances must be complete' },
};

// Only classifications are logged, never provider messages, SQL, stack traces or credentials.
function diagnostics(error: unknown, depth = 0): Array<{ code?: string; stage?: string }> {
  if (!error || typeof error !== 'object' || depth > 4) return [];
  const body = error instanceof HttpException ? error.getResponse() : undefined;
  const detail = body && typeof body === 'object' ? body : {};
  const candidate = 'code' in detail ? detail.code : databaseErrorCode(error);
  const code = typeof candidate === 'string' && /^[A-Z0-9_]{2,64}$/.test(candidate) ? candidate : undefined;
  const stage = 'stage' in detail && typeof detail.stage === 'string' && /^[a-z_]{2,40}$/.test(detail.stage) ? detail.stage : undefined;
  const nested = error instanceof AggregateError ? error.errors : 'cause' in error ? [error.cause] : [];
  return [{ code, stage }, ...nested.slice(0, 3).flatMap(cause => diagnostics(cause, depth + 1))];
}

@Catch()
export class ApiErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('ApiError');
  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    const raw = exception && typeof exception === 'object' ? exception : {};
    const dbCode=databaseErrorCode(exception);
    const conflict = typeof dbCode === 'string' && ['23505','23P01','40001','40P01','P2002','P2034'].includes(dbCode);
    const parserStatus = 'type' in raw && raw.type==='entity.parse.failed' ? 400 : 'type' in raw && raw.type==='entity.too.large' ? 413 : undefined;
    const classConflict = dbCode && classConflicts[dbCode];
    const publicException = classConflict ? new ConflictException(classConflict) : exception;
    const status = publicException instanceof HttpException ? publicException.getStatus() : parserStatus ?? (conflict ? 409 : 500);
    const value = publicException instanceof HttpException ? publicException.getResponse() : undefined;
    const payload = value && typeof value === 'object' ? value : {};
    let message = status >= 500 ? 'Service temporarily unavailable' : conflict ? 'Resource changed; reload before retrying' : typeof value === 'string' ? value
      : 'message' in payload && (typeof payload.message === 'string'
        || Array.isArray(payload.message) && payload.message.every(item=>typeof item==='string')) ? payload.message : 'Request failed';
    const suppliedCode = 'code' in payload && typeof payload.code === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(payload.code)
      ? payload.code : undefined;
    // Only known, intentionally public 5xx classifications may override the generic status code.
    const safeServerCodes = ['FRACTIONAL_PAYOUT_UNAVAILABLE', 'AUTH_SESSION_CLEANUP_UNCONFIRMED', 'ADMIN_PROVISIONING_RECONCILIATION_REQUIRED', 'SANDBOX_PROVIDER_DELIVERY_PENDING',
      'EXTERNAL_PAYOUT_BLOCKED', 'PAYOS_DEPOSITS_BLOCKED', 'PAYOS_RESULT_UNCONFIRMED',
      'VIDEO_PROCESSING_PENDING', 'VIDEO_PROCESSING_FAILED', 'VIDEO_PLAYBACK_CAPACITY',
      'KYC_PROVIDER_TIMEOUT','KYC_PROVIDER_NETWORK_ERROR','KYC_PROVIDER_HTTP_ERROR','KYC_PROVIDER_SCHEMA_INVALID',
      'KYC_PROVIDER_NOT_CONFIGURED','KYC_PROVIDER_URL_INVALID','KYC_PROVIDER_PATH_INVALID','KYC_PROVIDER_RESPONSE_TOO_LARGE',
      'KYC_PROVIDER_STORAGE_URL_INVALID','KYC_STORAGE_UNAVAILABLE','KYC_ENCRYPTION_UNAVAILABLE','KYC_POLICY_UNAVAILABLE',
      'KYC_DATABASE_UNAVAILABLE','KYC_MOBILE_GATEWAY_NOT_CONFIGURED','KYC_UPLOAD_AUTH_NOT_CONFIGURED','KYC_FINALIZATION_DISABLED','KYC_SDK_PROTOCOL_UNVERIFIED',
      'KYC_NFC_TRUST_NOT_CONFIGURED','KYC_NFC_VERIFIER_UNAVAILABLE','KYC_NFC_VERIFIER_TIMEOUT','KYC_NFC_VERIFIER_BUSY',
      'KYC_NFC_VERIFIER_INVALID_OUTPUT','KYC_NFC_STORAGE_INTEGRITY'];
    const code = status === 503 && (suppliedCode === 'FILE_SCAN_UNAVAILABLE' || suppliedCode === 'FILE_SCAN_CAPACITY') ? suppliedCode : status >= 500
      ? (suppliedCode && safeServerCodes.includes(suppliedCode) ? suppliedCode : codes[status] ?? 'REQUEST_FAILED')
      : suppliedCode ?? codes[status] ?? 'REQUEST_FAILED';
    response.locals.apiErrorCode = code;
    if(code==='AUTH_SESSION_CLEANUP_UNCONFIRMED') message='Authentication operation may have completed; temporary session revocation was not confirmed';
    if(code==='ADMIN_PROVISIONING_RECONCILIATION_REQUIRED') message='Provisioning state requires administrator review and reconciliation before retrying';
    if(code==='SANDBOX_PROVIDER_DELIVERY_PENDING') message='Provider result is not confirmed; reload or retry processing the same payment';
    if(code==='EXTERNAL_PAYOUT_BLOCKED') message='External payout requires verified bank destinations and attributable teaching earnings';
    if(code==='PAYOS_DEPOSITS_BLOCKED') message='External deposits are unavailable for this environment or wallet configuration';
    if(code==='PAYOS_RESULT_UNCONFIRMED') message='Payment result is unconfirmed. Reuse the same operationId before retrying';
    if(code==='VIDEO_PROCESSING_PENDING') { message='Video processing is pending; retry confirmation with the same operationId'; response.setHeader('Retry-After','2'); }
    if(code==='VIDEO_PLAYBACK_CAPACITY') { message='Video playback is temporarily at capacity; retry shortly'; response.setHeader('Retry-After','2'); }
    if(code==='FILE_SCAN_UNAVAILABLE' || code==='FILE_SCAN_CAPACITY') response.setHeader('Retry-After','5');
    if(code==='VIDEO_PROCESSING_FAILED') message='Video processing could not be completed after bounded retries';
    const retryable = ['ADMIN_PROVISIONING_RECONCILIATION_REQUIRED', 'EXTERNAL_PAYOUT_BLOCKED', 'PAYOS_DEPOSITS_BLOCKED'].includes(code) ? false : undefined;
    const localRevocation = 'localRevocation' in payload && ['committed','not_enabled'].includes(String(payload.localRevocation)) ? payload.localRevocation : undefined;
    const upstream = 'upstreamRevocation' in payload && payload.upstreamRevocation && typeof payload.upstreamRevocation === 'object' ? payload.upstreamRevocation : {};
    const upstreamRevocation = 'status' in upstream && upstream.status==='not_confirmed' && 'reason' in upstream
      && typeof upstream.reason==='string' && ['upstream_unavailable','credentials_rejected','missing_credentials','bounded_revocation_unsupported'].includes(upstream.reason)
      ? {status:'not_confirmed',reason:upstream.reason} : undefined;
    const passwordUpdate = 'passwordUpdate' in payload && ['not_started','rejected','confirmed','unknown'].includes(String(payload.passwordUpdate))
      ? payload.passwordUpdate : undefined;
    const cleanup = 'sessionCleanup' in payload && payload.sessionCleanup && typeof payload.sessionCleanup === 'object' ? payload.sessionCleanup : {};
    const sessionCleanup = 'local' in cleanup && ['confirmed','not_enabled','not_confirmed'].includes(String(cleanup.local))
      && 'upstream' in cleanup && ['confirmed','not_confirmed'].includes(String(cleanup.upstream))
      ? { local: cleanup.local, upstream: cleanup.upstream } : undefined;
    const operationErrorCode = 'operationErrorCode' in payload && typeof payload.operationErrorCode === 'string'
      && /^[A-Z][A-Z0-9_]{0,63}$/.test(payload.operationErrorCode) ? payload.operationErrorCode : undefined;
    response.setHeader('Cache-Control','no-store');
    const headerId = response.getHeader('X-Request-Id');
    const requestId = typeof headerId === 'string' && isUUID(headerId, '4') ? headerId : randomUUID();
    response.setHeader('X-Request-Id', requestId);
    if (status >= 500) this.logger.error(JSON.stringify({ requestId, statusCode: status, code,
      diagnostics: diagnostics(exception), passwordUpdate, sessionCleanup,
      upstreamStatus: 'upstreamStatus' in payload && Number.isInteger(payload.upstreamStatus) ? payload.upstreamStatus : undefined }));
    response.status(status).json({statusCode:status, error:STATUS_CODES[status] ?? 'Request failed', message, code, requestId,
      ...(exception instanceof PayoutRemainderConsentRequired ? {
        requestedVnd: exception.quote.requestedVnd, wholeVnd: exception.quote.wholeVnd,
        remainderVnd: exception.quote.remainderVnd, currency: exception.quote.currency,
      } : {}),
      ...(localRevocation ? {localRevocation} : {}),...(upstreamRevocation ? {upstreamRevocation} : {}),
      ...(passwordUpdate ? {passwordUpdate} : {}), ...(sessionCleanup ? {sessionCleanup} : {}),
      ...(operationErrorCode ? {operationErrorCode} : {}), ...(retryable !== undefined ? {retryable} : {})});
  }
}
