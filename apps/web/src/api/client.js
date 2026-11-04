import { isApiMode } from './mode.js';
// Same-origin cookies only. No JWT/password persistence and no demo fallback.
let sessionCsrf = null;
let refreshInFlight = null;
export const clearApiSession = () => { sessionCsrf = null; };
export const setSessionCsrf = token => { sessionCsrf = typeof token === 'string' ? token : null; };

async function request(endpoint, options = {}) {
  try {
    const response = await fetch(endpoint, { ...options, credentials: 'include', headers: { Accept: 'application/json', ...options.headers } });
    const requestId = response.headers.get('X-Request-Id') || undefined;
    if (response.ok && options.responseType === 'blob') {
      const maximum = options.maxResponseBytes;
      if (!maximum) return { ok: true, data: await response.blob(), status: response.status, source: 'API' };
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
      return { ok: true, data: new Blob(parts, { type: response.headers.get('Content-Type') || '' }), status: response.status, source: 'API' };
    }
    const text = await response.text();
    let data = null;
    if (text) { try { data = JSON.parse(text); } catch { return { ok: false, status: response.status, requestId, error: 'Phản hồi API không đúng JSON.', code: 'INVALID_RESPONSE' }; } }
    return response.ok ? { ok: true, data, status: response.status, source: 'API' }
      : { ok: false, data, status: response.status, code: data?.code, requestId: data?.requestId || requestId,
        error: Array.isArray(data?.message) ? data.message.join(' · ') : data?.message || `HTTP ${response.status}` };
  } catch { return { ok: false, status: 0, code: 'NETWORK_ERROR', error: 'Không kết nối được API. Vui lòng thử lại.' }; }
}

async function csrf(anonymous) {
  if (!anonymous && sessionCsrf) return { ok: true, token: sessionCsrf };
  const result = await request(anonymous ? '/api/auth/csrf' : '/api/auth/csrf/session');
  if (!result.ok) return result;
  if (typeof result.data?.csrfToken !== 'string') return { ok: false, status: 502, error: 'API không trả CSRF token hợp lệ.' };
  if (!anonymous) setSessionCsrf(result.data.csrfToken);
  return { ok: true, token: result.data.csrfToken };
}

export async function refreshSession() {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    const nonce = await csrf(true);
    if (!nonce.ok) return nonce;
    const result = await request('/api/auth/refresh', { method: 'POST', headers: { 'X-CSRF-Token': nonce.token } });
    setSessionCsrf(result.ok ? result.data?.csrfToken : null);
    return result;
  })();
  try { return await refreshInFlight; } finally { refreshInFlight = null; }
}

export async function apiClient(endpoint, options = {}) {
  if (!isApiMode()) return { ok: false, status: 0, code: 'DEMO_MODE', error: 'API không hoạt động trong DEMO mode.' };
  if (typeof endpoint !== 'string' || !endpoint.startsWith('/api/') || endpoint.includes('\\') || !new URL(endpoint, 'http://local.test').pathname.startsWith('/api/')) return { ok: false, status: 0, code: 'INVALID_API_URL', error: 'API chỉ được gọi qua đường dẫn cùng nguồn /api/.' };
  const method = (options.method || 'GET').toUpperCase();
  const mutable = !['GET', 'HEAD', 'OPTIONS'].includes(method);
  const anonymous = /^\/api\/auth\/(?:login|refresh|password\/forgot|password\/reset|email\/verify)(?:[/?]|$)/.test(endpoint);
  let headers = { ...options.headers }, body = options.body;
  if (mutable) {
    let token = await csrf(anonymous);
    if (!token.ok && token.status === 401 && !anonymous && (await refreshSession()).ok) token = await csrf(false);
    if (!token.ok) {
      if (token.status === 401 && !anonymous) { clearApiSession(); if (typeof window !== 'undefined') window.dispatchEvent(new Event('tnm:unauthorized')); }
      return token;
    }
    headers['X-CSRF-Token'] = token.token;
    if (body !== undefined && typeof body === 'object' && !(body instanceof FormData)) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(body); }
  }
  let result = await request(endpoint, { ...options, method, headers, body });
  // Retry reads only; mutation outcomes must never be guessed or replayed here.
  if (result.status === 401 && !mutable && !options.signal?.aborted && options.refresh !== false && !endpoint.startsWith('/api/auth/csrf')) {
    if ((await refreshSession()).ok) result = await request(endpoint, { ...options, method, headers });
  }
  if (result.status === 403 && result.data?.message === 'Invalid CSRF token') sessionCsrf = null;
  if (result.ok && endpoint === '/api/auth/login') setSessionCsrf(result.data?.csrfToken);
  if (result.status === 401 && !anonymous) {
    clearApiSession(); if (typeof window !== 'undefined') window.dispatchEvent(new Event('tnm:unauthorized'));
  }
  return result;
}
