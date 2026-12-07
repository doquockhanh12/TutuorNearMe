import { isApiMode } from './mode.js';
import {
  adoptAccountContext,
  clearAccountContext,
  contextError,
  contextHeaders,
  contextSnapshot,
  invalidateAccountContext,
  serializeSessionMutation,
  snapshotCurrent,
} from './session-context.js';
// Same-origin cookies only. No JWT/password persistence and no demo fallback.
let sessionCsrf = null;
let refreshInFlight = null;
let refreshOperation = null;

export const clearApiSession = (broadcast = false) => {
  sessionCsrf = null;
  refreshOperation = null;
  clearAccountContext(broadcast);
};
export const setSessionCsrf = token => { sessionCsrf = typeof token === 'string' ? token : null; };
export { adoptAccountContext, contextSnapshot } from './session-context.js';

const sessionMutation = /^\/api\/auth\/(?:login|refresh|logout(?:-all)?|accounts|account\/(?:switch|select)|methods\/[^/]+(?:\/link)?|providers\/(?:callback|(?:google|facebook)\/start)|signup(?:\/(?:verify|phone|complete))?|email\/verify|flows\/[^/]+|password\/(?:forgot|change|reset)|primary\/(?:start|consent|verify))(?:[/?]|$)/;
const anonymousPath = /^\/api\/auth\/(?:login|refresh|signup(?:\/(?:verify|phone|complete))?|flows\/[^/]+|account\/select|password\/(?:forgot|reset)|primary\/verify|email\/verify|providers\/callback)(?:[/?]|$)/;
const explicitAuthentication = /^\/api\/auth\/(?:login|signup|email\/verify|providers\/callback|account\/select)(?:[/?]|$)/;
const credentialRejections = new Set(['AUTH_INVALID_CREDENTIALS', 'AUTH_REAUTHENTICATION_REQUIRED']);

if (typeof window !== 'undefined') {
  window.addEventListener('tnm:context-stale', () => { sessionCsrf = null; });
}

function normalizeHeaders(input) {
  if (!input) return {};
  if (input instanceof Headers) return Object.fromEntries(input.entries());
  return { ...input };
}

function stripContextHeaders(input) {
  const out = {};
  for (const [key, value] of Object.entries(normalizeHeaders(input))) {
    const lower = key.toLowerCase();
    if (lower !== 'x-account-id' && lower !== 'x-account-context') out[key] = value;
  }
  return out;
}

async function request(endpoint, options = {}) {
  try {
    const response = await fetch(endpoint, {
      ...options,
      credentials: 'include',
      headers: { Accept: 'application/json', ...normalizeHeaders(options.headers) },
    });
    const requestId = response.headers.get('X-Request-Id') || undefined;
    const rateLimited = response.status === 429;
    if (response.ok && options.responseType === 'blob') {
      const attachment = options.attachmentDisposition ? { attachmentDisposition: response.headers.get('Content-Disposition') } : {};
      const maximum = options.maxResponseBytes;
      if (!maximum) return { ok: true, data: await response.blob(), status: response.status, source: 'API', ...attachment };
      const length = response.headers.get('Content-Length');
      if (length && (!/^\d+$/.test(length) || Number(length) > maximum)) {
        await response.body?.cancel();
        return { ok: false, status: 502, code: 'FILE_TOO_LARGE', error: 'Tệp vượt giới hạn xem an toàn.' };
      }
      const reader = response.body?.getReader();
      if (!reader) return { ok: false, status: 502, code: 'INVALID_RESPONSE', error: 'Không nhận được nội dung tệp.' };
      const parts = [];
      let size = 0;
      try {
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          size += chunk.value.byteLength;
          if (size > maximum) {
            await reader.cancel();
            return { ok: false, status: 502, code: 'FILE_TOO_LARGE', error: 'Tệp vượt giới hạn xem an toàn.' };
          }
          parts.push(chunk.value);
        }
      } finally { reader.releaseLock(); }
      return { ok: true, data: new Blob(parts, { type: response.headers.get('Content-Type') || '' }), status: response.status, source: 'API', ...attachment };
    }
    const text = await response.text();
    let data = null;
    if (text) {
      try { data = JSON.parse(text); }
      catch { if (!rateLimited) return { ok: false, status: response.status, requestId, error: 'Phản hồi API không đúng JSON.', code: 'INVALID_RESPONSE' }; }
    }
    return response.ok ? { ok: true, data, status: response.status, source: 'API' }
      : {
        ok: false,
        data,
        status: response.status,
        code: data?.code || (rateLimited ? 'RATE_LIMITED' : undefined),
        requestId: data?.requestId || requestId,
        error: rateLimited ? 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng đợi rồi thử lại.' : Array.isArray(data?.message) ? data.message.join(' · ') : data?.message || `HTTP ${response.status}`,
      };
  } catch {
    return { ok: false, status: 0, code: 'NETWORK_ERROR', error: 'Không kết nối được API. Vui lòng thử lại.' };
  }
}

async function scopedRequest(endpoint, options, snapshot) {
  const result = await request(endpoint, {
    ...options,
    headers: { ...stripContextHeaders(options?.headers), ...contextHeaders(snapshot) },
  });
  return snapshotCurrent(snapshot) ? result : contextError();
}

async function csrf(anonymous, snapshot) {
  if (!anonymous && sessionCsrf) return { ok: true, token: sessionCsrf };
  const result = await scopedRequest(anonymous ? '/api/auth/csrf' : '/api/auth/csrf/session', {}, snapshot);
  if (!result.ok) return result;
  if (typeof result.data?.csrfToken !== 'string') return { ok: false, status: 502, error: 'API không trả CSRF token hợp lệ.' };
  if (!anonymous) setSessionCsrf(result.data.csrfToken);
  return { ok: true, token: result.data.csrfToken };
}

export async function refreshSession(expected = contextSnapshot()) {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = serializeSessionMutation(async () => {
    if (!snapshotCurrent(expected)) return contextError();
    const nonce = await csrf(true, expected);
    if (!nonce.ok) return nonce;
    if (refreshOperation?.generation !== expected.generation) {
      refreshOperation = { generation: expected.generation, id: crypto.randomUUID() };
    }
    const result = await scopedRequest('/api/auth/refresh', {
      method: 'POST',
      headers: { 'X-CSRF-Token': nonce.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ operationId: refreshOperation.id }),
    }, expected);
    if (result.ok && expected.context && !result.data?.context) {
      setSessionCsrf(null);
      return { ok: false, status: 502, code: 'AUTH_SESSION_CONTRACT_INVALID' };
    }
    if (result.ok && result.data?.context && expected.context && (
      result.data.context.accountId !== expected.context.accountId
      || result.data.context.context !== expected.context.context
    )) {
      invalidateAccountContext();
      return contextError();
    }
    setSessionCsrf(result.ok ? result.data?.csrfToken : null);
    if (result.ok || result.status >= 400 && result.status < 500) refreshOperation = null;
    if (result.ok && expected.context && typeof window !== 'undefined') window.dispatchEvent(new Event('tnm:session-refreshed'));
    return result;
  });
  try { return await refreshInFlight; } finally { refreshInFlight = null; }
}

/**
 * Same-origin V5 API request with account-context pinning, CSRF injection, and custom options.headers merging.
 * Callers may pass custom headers (e.g. `options.headers['X-Capture-Nonce']`); `X-Account-Id` / `X-Account-Context` remain pinned.
 */
export async function apiClient(endpoint, options = {}) {
  if (!isApiMode()) return { ok: false, status: 0, code: 'DEMO_MODE', error: 'API không hoạt động trong DEMO mode.' };
  if (typeof endpoint !== 'string' || !endpoint.startsWith('/api/') || endpoint.includes('\\') || !new URL(endpoint, 'http://local.test').pathname.startsWith('/api/')) {
    return { ok: false, status: 0, code: 'INVALID_API_URL', error: 'API chỉ được gọi qua đường dẫn cùng nguồn /api/.' };
  }
  const method = (options.method || 'GET').toUpperCase();
  const snapshot = options._snapshot || contextSnapshot();
  if (snapshot.stale && !explicitAuthentication.test(endpoint)) return contextError();
  if (sessionMutation.test(endpoint) && (method !== 'GET' || endpoint.startsWith('/api/auth/flows/')) && !options._serialized) {
    return serializeSessionMutation(() => apiClient(endpoint, { ...options, _serialized: true, _snapshot: snapshot }));
  }
  if (!snapshotCurrent(snapshot) && !explicitAuthentication.test(endpoint)) return contextError();
  // Explicit credentials/flow proof may replace a stale session; ordinary reads never may.
  const activeSnapshot = (snapshot.stale || !snapshotCurrent(snapshot)) && explicitAuthentication.test(endpoint)
    ? (clearApiSession(), contextSnapshot())
    : snapshot;
  const mutable = !['GET', 'HEAD', 'OPTIONS'].includes(method);
  const anonymous = anonymousPath.test(endpoint)
    || /^\/api\/auth\/providers\/(?:google|facebook)\/start$/.test(endpoint) && options.body?.intent !== 'link';
  let headers = normalizeHeaders(options.headers);
  let body = options.body;
  if (mutable) {
    let token = await csrf(anonymous, activeSnapshot);
    if (!token.ok && token.status === 401 && !anonymous && !sessionMutation.test(endpoint)) {
      const refreshed = await refreshSession(activeSnapshot);
      token = refreshed.ok ? await csrf(false, activeSnapshot) : refreshed;
    }
    if (!token.ok) {
      if (token.status === 401 && !anonymous) {
        clearApiSession();
        if (typeof window !== 'undefined') window.dispatchEvent(new Event('tnm:unauthorized'));
      }
      return token;
    }
    headers['X-CSRF-Token'] = token.token;
    if (body !== undefined && typeof body === 'object' && !(body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(body);
    }
  }
  if (!snapshotCurrent(activeSnapshot)) return contextError();
  let result = await scopedRequest(endpoint, { ...options, method, headers, body }, activeSnapshot);
  // Retry reads only; mutation outcomes must never be guessed or replayed here.
  if (result.status === 401 && !anonymous && !mutable && !options.signal?.aborted && options.refresh !== false && !endpoint.startsWith('/api/auth/csrf')) {
    const refreshed = await refreshSession(activeSnapshot);
    if (refreshed.ok && snapshotCurrent(activeSnapshot)) {
      result = await scopedRequest(endpoint, { ...options, method, headers }, activeSnapshot);
    } else if (!refreshed.ok) {
      result = refreshed;
    }
  }
  if (result.status === 403 && result.data?.message === 'Invalid CSRF token') sessionCsrf = null;
  if (result.code === 'AUTH_ACCOUNT_CONTEXT_CHANGED' && snapshotCurrent(activeSnapshot)) invalidateAccountContext();
  if (result.ok && result.data?.context && (endpoint === '/api/auth/me' || sessionMutation.test(endpoint))) {
    if (endpoint === '/api/auth/me' && activeSnapshot.context && (
      activeSnapshot.context.accountId !== result.data.context.accountId
      || activeSnapshot.context.context !== result.data.context.context
    )) {
      invalidateAccountContext();
      return contextError();
    }
    if (!adoptAccountContext(result.data.context, endpoint !== '/api/auth/me' && endpoint !== '/api/auth/refresh')) return contextError();
  }
  if (result.ok && sessionMutation.test(endpoint) && typeof result.data?.csrfToken === 'string') setSessionCsrf(result.data.csrfToken);
  if (result.ok && result.data?.state === 'reauthentication_required') {
    clearApiSession(true);
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('tnm:unauthorized'));
  }
  if (result.status === 401 && !anonymous && !credentialRejections.has(result.code)) {
    clearApiSession();
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('tnm:unauthorized'));
  }
  return result;
}
