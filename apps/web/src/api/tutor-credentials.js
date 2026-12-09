import { apiClient } from './client.js';

const base = '/api/tutors/me/documents';
const videoBase = '/api/tutors/me/videos';
const avatarBase = '/api/users/me/avatar';
const PRIVATE_BUCKETS = new Set(['tutor-credentials-private', 'tutor-videos-private', 'user-avatars-private']);

export const CREDENTIAL_MAX_BYTES = 10 * 1024 * 1024;
export const VIDEO_ALLOWED_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];
export const VIDEO_PLAYBACK_TYPES = ['video/mp4', 'video/webm'];
export const VIDEO_MAX_BYTES = 50_000_000;
export const AVATAR_ALLOWED_TYPES = ['image/png', 'image/jpeg'];
export const AVATAR_MAX_BYTES = 10 * 1024 * 1024;
export const OWN_AVATAR_CHANGED = 'tnm:own-avatar-changed';

function boundedBlobRequest(path, maxResponseBytes, signal) {
  return apiClient(path, {
    responseType: 'blob',
    maxResponseBytes,
    cache: 'no-store',
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000),
  });
}

// --- Tutor credentials (/api/tutors/me/documents) ---
export const listCredentials = (page = 1, signal) => apiClient(`${base}?page=${page}&limit=20`, { cache: 'no-store', signal });
export const createCredentialIntent = body => apiClient(`${base}/upload-intents`, { method: 'POST', body });
export const confirmCredential = (id, operationId) => apiClient(`${base}/${encodeURIComponent(id)}/confirm`, { method: 'POST', body: { operationId } });
export const accessCredential = (id, signal) => apiClient(`${base}/${encodeURIComponent(id)}/access`, { cache: 'no-store', signal });
export const credentialContent = (id, signal) => boundedBlobRequest(`${base}/${encodeURIComponent(id)}/content`, CREDENTIAL_MAX_BYTES, signal);
export const publishCredential = (id, operationId, published) => apiClient(`${base}/${encodeURIComponent(id)}/publication`, { method: 'POST', body: { operationId, published: Boolean(published) } });
export const removeCredential = (id, operationId) => apiClient(`${base}/${encodeURIComponent(id)}`, { method: 'DELETE', body: { operationId } });

// --- Tutor intro videos (/api/tutors/me/videos) ---
export const listVideos = (page = 1, signal) => apiClient(`${videoBase}?page=${page}&limit=20`, { cache: 'no-store', signal });
export const createVideoIntent = body => apiClient(`${videoBase}/upload-intents`, { method: 'POST', body });
export const confirmVideo = (id, operationId) => apiClient(`${videoBase}/${encodeURIComponent(id)}/confirm`, { method: 'POST', body: { operationId } });
export const publishVideo = (id, operationId, published) => apiClient(`${videoBase}/${encodeURIComponent(id)}/publication`, { method: 'POST', body: { operationId, published: Boolean(published) } });
export const removeVideo = (id, operationId) => apiClient(`${videoBase}/${encodeURIComponent(id)}`, { method: 'DELETE', body: { operationId } });
export const videoAccessUrl = id => `${videoBase}/${encodeURIComponent(id)}/access`;

const publishedBase = tutorId => `/api/tutors/${encodeURIComponent(tutorId)}`;
export const listPublishedCredentials = (tutorId, page, signal) =>
  apiClient(`${publishedBase(tutorId)}/documents?page=${page}&limit=20`, { cache: 'no-store', signal });
export const listPublishedVideos = (tutorId, page, signal) =>
  apiClient(`${publishedBase(tutorId)}/videos?page=${page}&limit=20`, { cache: 'no-store', signal });
export const publishedCredentialContent = (tutorId, id, signal) =>
  boundedBlobRequest(`${publishedBase(tutorId)}/documents/${encodeURIComponent(id)}/content`, CREDENTIAL_MAX_BYTES, signal);

export const ownVideoContent = (video, signal) => readVideoContent(videoAccessUrl(video.id), video, signal);
export const publishedVideoContent = (tutorId, video, signal) =>
  readVideoContent(`${publishedBase(tutorId)}/videos/${encodeURIComponent(video.id)}/access`, video, signal);
export const reviewVideoContent = ({ taskId, leaseToken, video }, signal) =>
  readVideoContent(`/api/admin/tutor-videos/reviews/${encodeURIComponent(taskId)}/access?leaseToken=${encodeURIComponent(leaseToken)}`, video || {}, signal);

async function readVideoContent(path, { sizeBytes, mimeType }, signal) {
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > VIDEO_MAX_BYTES || !VIDEO_PLAYBACK_TYPES.includes(mimeType)) return { ok: false };
  const result = await apiClient(path, {
    headers: { Range: 'bytes=0-' }, responseType: 'blob', cache: 'no-store', maxResponseBytes: sizeBytes,
    signal: AbortSignal.any([signal, AbortSignal.timeout(90_000)]),
  });
  if (!result.ok) return result;
  if (result.status !== 206 || result.data.size !== sizeBytes || result.data.type !== mimeType) return { ok: false };
  return result;
}

// --- User avatars (/api/users/me/avatar & /api/users/:userId/avatar) ---
export const getOwnAvatar = signal => apiClient(avatarBase, { cache: 'no-store', signal });
export const getUserAvatar = (userId, signal) => apiClient(`/api/users/${encodeURIComponent(userId)}/avatar`, { cache: 'no-store', signal });
export const createAvatarIntent = body => apiClient(`${avatarBase}/upload-intents`, { method: 'POST', body });
export const confirmAvatar = (id, operationId) => changeOwnAvatar(`${avatarBase}/${encodeURIComponent(id)}/confirm`, 'POST', operationId);
export const removeAvatar = operationId => changeOwnAvatar(avatarBase, 'DELETE', operationId);
export const ownAvatarContent = signal => boundedBlobRequest(`${avatarBase}/content`, AVATAR_MAX_BYTES, signal);
export const userAvatarContent = (userId, signal) => boundedBlobRequest(`/api/users/${encodeURIComponent(userId)}/avatar/content`, AVATAR_MAX_BYTES, signal);

async function changeOwnAvatar(path, method, operationId) {
  const result = await apiClient(path, { method, body: { operationId } });
  if (result.ok && typeof window !== 'undefined') window.dispatchEvent(new Event(OWN_AVATAR_CHANGED));
  return result;
}

export function validStorageUrl(value, kind, token, bucket = 'tutor-credentials-private') {
  if (!PRIVATE_BUCKETS.has(bucket)) return false;
  try {
    const url = new URL(value);
    const prefix = kind === 'upload' ? `/storage/v1/object/upload/sign/${bucket}/` : `/storage/v1/object/sign/${bucket}/`;
    return url.protocol === 'https:' && /^[a-z0-9-]+\.supabase\.co$/.test(url.hostname) && !url.port && !url.username && !url.password && !url.hash && url.pathname.startsWith(prefix) && (kind !== 'upload' || (typeof token === 'string' && token.length > 0 && url.searchParams.getAll('token').length === 1 && url.searchParams.get('token') === token));
  } catch { return false; }
}

export function validCredentialContentUrl(value, id) {
  return typeof value === 'string' && value === `${base}/${encodeURIComponent(id)}/content`;
}

export function validVideoAccessUrl(value, id) {
  return typeof value === 'string' && value === videoAccessUrl(id);
}

export function validAvatarContentUrl(value, userId = 'me') {
  if (typeof value !== 'string') return false;
  if (value === `${avatarBase}/content`) return true;
  return typeof userId === 'string' && userId.length > 0 && value === `/api/users/${encodeURIComponent(userId)}/avatar/content`;
}

function uploadToSignedStorage(file, upload, onProgress, makeXhr = () => new XMLHttpRequest(), signal, bucket = 'tutor-credentials-private', timeoutMs = 60000) {
  if (!validStorageUrl(upload?.url, 'upload', upload?.token, bucket)) return Promise.reject(new Error('Địa chỉ tải lên không hợp lệ.'));
  return new Promise((resolve, reject) => {
    const xhr = makeXhr();
    if (signal?.aborted) { reject(new Error('Tải tệp đã bị hủy.')); return; }
    const cancel = () => xhr.abort();
    const cleanup = () => signal?.removeEventListener('abort', cancel);
    signal?.addEventListener('abort', cancel, { once: true });
    xhr.open('PUT', upload.url);
    xhr.withCredentials = false;
    xhr.timeout = timeoutMs;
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

export function uploadCredential(file, upload, onProgress, makeXhr = () => new XMLHttpRequest(), signal) {
  return uploadToSignedStorage(file, upload, onProgress, makeXhr, signal, 'tutor-credentials-private', 60000);
}

export function uploadVideoFile(file, upload, onProgress, makeXhr = () => new XMLHttpRequest(), signal) {
  return uploadToSignedStorage(file, upload, onProgress, makeXhr, signal, 'tutor-videos-private', 300000);
}

export function uploadAvatarFile(file, upload, onProgress, makeXhr = () => new XMLHttpRequest(), signal) {
  return uploadToSignedStorage(file, upload, onProgress, makeXhr, signal, 'user-avatars-private', 60000);
}

export async function uploadAndConfirm(job, intent, retry, onProgress, operations = { confirm: confirmCredential, upload: uploadCredential }) {
  const missingCode = operations.missingCode || 'CREDENTIAL_OBJECT_MISSING';
  const checkCancellation = () => { if (job.signal?.aborted) throw new Error('Tải tệp đã bị hủy.'); };
  checkCancellation();
  if (retry && !job.uploaded) {
    const check = await operations.confirm(intent.id, job.confirmOp);
    if (check.ok) return check;
    if (check.code !== missingCode) return check;
  }
  checkCancellation();
  if (!job.uploaded) {
    await operations.upload(job.file, intent.upload, onProgress, undefined, job.signal);
    job.uploaded = true;
  }
  checkCancellation();
  return operations.confirm(intent.id, job.confirmOp);
}

export function uploadAndConfirmVideo(job, intent, retry, onProgress, operations = {}) {
  return uploadAndConfirm(job, intent, retry, onProgress, {
    confirm: confirmVideo,
    upload: uploadVideoFile,
    missingCode: 'VIDEO_OBJECT_MISSING',
    ...operations,
  });
}

export function uploadAndConfirmAvatar(job, intent, retry, onProgress, operations = {}) {
  return uploadAndConfirm(job, intent, retry, onProgress, {
    confirm: confirmAvatar,
    upload: uploadAvatarFile,
    missingCode: 'AVATAR_OBJECT_MISSING',
    ...operations,
  });
}
