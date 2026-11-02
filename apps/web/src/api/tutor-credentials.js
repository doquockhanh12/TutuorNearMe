import { apiClient } from './client.js';

const base = '/api/tutors/me/documents';
export const listCredentials = page => apiClient(`${base}?page=${page}&limit=20`, { cache: 'no-store' });
export const createCredentialIntent = body => apiClient(`${base}/upload-intents`, { method: 'POST', body });
export const confirmCredential = (id, operationId) => apiClient(`${base}/${encodeURIComponent(id)}/confirm`, { method: 'POST', body: { operationId } });
export const accessCredential = id => apiClient(`${base}/${encodeURIComponent(id)}/access`, { cache: 'no-store' });
export const removeCredential = (id, operationId) => apiClient(`${base}/${encodeURIComponent(id)}`, { method: 'DELETE', body: { operationId } });

export function validStorageUrl(value, kind, token) {
  try {
    const url = new URL(value);
    const prefix = kind === 'upload' ? '/storage/v1/object/upload/sign/tutor-credentials-private/' : '/storage/v1/object/sign/tutor-credentials-private/';
    return url.protocol === 'https:' && /^[a-z0-9-]+\.supabase\.co$/.test(url.hostname) && !url.port && !url.username && !url.password && !url.hash && url.pathname.startsWith(prefix) && (kind !== 'upload' || (typeof token === 'string' && token.length > 0 && url.searchParams.getAll('token').length === 1 && url.searchParams.get('token') === token));
  } catch { return false; }
}

export function uploadCredential(file, upload, onProgress, makeXhr = () => new XMLHttpRequest()) {
  if (!validStorageUrl(upload?.url, 'upload', upload?.token)) return Promise.reject(new Error('Địa chỉ tải lên không hợp lệ.'));
  return new Promise((resolve, reject) => {
    const xhr = makeXhr();
    xhr.open('PUT', upload.url);
    xhr.withCredentials = false;
    xhr.timeout = 60000;
    xhr.setRequestHeader('Content-Type', file.type);
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.upload.onprogress = event => { if (event.lengthComputable) onProgress(Math.round(event.loaded / event.total * 100)); };
    xhr.onload = () => xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Tải tệp thất bại (HTTP ${xhr.status}).`));
    xhr.onerror = () => reject(new Error('Không thể kết nối dịch vụ tải tệp.'));
    xhr.ontimeout = () => reject(new Error('Tải tệp hết thời gian. Vui lòng thử lại.'));
    xhr.onabort = () => reject(new Error('Tải tệp đã bị hủy.'));
    xhr.send(file);
  });
}

export async function uploadAndConfirm(job, intent, retry, onProgress, operations = { confirm: confirmCredential, upload: uploadCredential }) {
  if (retry && !job.uploaded) {
    const check = await operations.confirm(intent.id, job.confirmOp);
    if (check.ok) return check;
    if (check.code !== 'CREDENTIAL_OBJECT_MISSING') return check;
  }
  if (!job.uploaded) {
    await operations.upload(job.file, intent.upload, onProgress);
    job.uploaded = true;
  }
  return operations.confirm(intent.id, job.confirmOp);
}
