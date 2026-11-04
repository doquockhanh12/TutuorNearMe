import { apiClient } from './client.js';

const base = '/api/tutors/me/documents';
export const listCredentials = (page, signal) => apiClient(`${base}?page=${page}&limit=20`, { cache: 'no-store', signal });
export const createCredentialIntent = body => apiClient(`${base}/upload-intents`, { method: 'POST', body });
export const confirmCredential = (id, operationId) => apiClient(`${base}/${encodeURIComponent(id)}/confirm`, { method: 'POST', body: { operationId } });
export const accessCredential = (id, signal) => apiClient(`${base}/${encodeURIComponent(id)}/access`, { cache: 'no-store', signal });
export const credentialContent = (id, signal) => apiClient(`${base}/${encodeURIComponent(id)}/content`, {
  responseType: 'blob', maxResponseBytes: 10 * 1024 * 1024, cache: 'no-store',
  signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000),
});
export const removeCredential = (id, operationId) => apiClient(`${base}/${encodeURIComponent(id)}`, { method: 'DELETE', body: { operationId } });

export function validStorageUrl(value, kind, token) {
  try {
    const url = new URL(value);
    const prefix = kind === 'upload' ? '/storage/v1/object/upload/sign/tutor-credentials-private/' : '/storage/v1/object/sign/tutor-credentials-private/';
    return url.protocol === 'https:' && /^[a-z0-9-]+\.supabase\.co$/.test(url.hostname) && !url.port && !url.username && !url.password && !url.hash && url.pathname.startsWith(prefix) && (kind !== 'upload' || (typeof token === 'string' && token.length > 0 && url.searchParams.getAll('token').length === 1 && url.searchParams.get('token') === token));
  } catch { return false; }
}

export function validCredentialContentUrl(value, id) {
  return typeof value === 'string' && value === `${base}/${encodeURIComponent(id)}/content`;
}

export function uploadCredential(file, upload, onProgress, makeXhr = () => new XMLHttpRequest(), signal) {
  if (!validStorageUrl(upload?.url, 'upload', upload?.token)) return Promise.reject(new Error('Địa chỉ tải lên không hợp lệ.'));
  return new Promise((resolve, reject) => {
    const xhr = makeXhr();
    if (signal?.aborted) { reject(new Error('Tải tệp đã bị hủy.')); return; }
    const cancel = () => xhr.abort();
    const cleanup = () => signal?.removeEventListener('abort', cancel);
    signal?.addEventListener('abort', cancel, { once: true });
    xhr.open('PUT', upload.url);
    xhr.withCredentials = false;
    xhr.timeout = 60000;
    xhr.setRequestHeader('Content-Type', file.type);
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.upload.onprogress = event => { if (event.lengthComputable) onProgress(Math.round(event.loaded / event.total * 100)); };
    xhr.onload = () => { cleanup(); xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Tải tệp thất bại (HTTP ${xhr.status}).`)); };
    xhr.onerror = () => { cleanup(); reject(new Error('Không thể kết nối dịch vụ tải tệp.')); };
    xhr.ontimeout = () => { cleanup(); reject(new Error('Tải tệp hết thời gian. Vui lòng thử lại.')); };
    xhr.onabort = () => { cleanup(); reject(new Error('Tải tệp đã bị hủy.')); };
    try { xhr.send(file); }
    catch (error) { cleanup(); reject(error); }
  });
}

export async function uploadAndConfirm(job, intent, retry, onProgress, operations = { confirm: confirmCredential, upload: uploadCredential }) {
  const checkCancellation = () => { if (job.signal?.aborted) throw new Error('Tải tệp đã bị hủy.'); };
  checkCancellation();
  if (retry && !job.uploaded) {
    const check = await operations.confirm(intent.id, job.confirmOp);
    if (check.ok) return check;
    if (check.code !== 'CREDENTIAL_OBJECT_MISSING') return check;
  }
  checkCancellation();
  if (!job.uploaded) {
    await operations.upload(job.file, intent.upload, onProgress, undefined, job.signal);
    job.uploaded = true;
  }
  checkCancellation();
  return operations.confirm(intent.id, job.confirmOp);
}
