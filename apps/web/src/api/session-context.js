// Context identifiers are not credentials. Authority always remains in the backend session.
let current = null;
let generation = 0;
let stale = false;
let mutations = Promise.resolve();
const readRevision = () => {
  try { return globalThis.localStorage?.getItem('tnm-account-cookie-v5-revision') ?? null; }
  catch { return null; }
};
let observedRevision = readRevision();
function publishRevision() {
  try { globalThis.localStorage?.setItem('tnm-account-cookie-v5-revision', crypto.randomUUID()); }
  catch { /* Context headers still fail closed when browser storage is unavailable. */ }
  observedRevision = readRevision();
}
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const events = typeof window !== 'undefined' ? window : null;
const channel = events && typeof BroadcastChannel === 'function' ? new BroadcastChannel('tnm-account-context-v5') : null;
channel?.unref?.();

export const contextSnapshot = () => ({ generation, context: current && { ...current }, stale, revision: observedRevision });
export const snapshotCurrent = snapshot => snapshot.generation === generation && !stale && snapshot.revision === readRevision();
export const contextHeaders = snapshot => snapshot.context ? {
  'X-Account-Id': snapshot.context.accountId, 'X-Account-Context': snapshot.context.context,
} : {};

const emit = type => events?.dispatchEvent(new Event(type));

export function adoptAccountContext(value, broadcast = false) {
  if (!value || !uuid.test(value.accountId || '') || !uuid.test(value.context || '')) return false;
  if (current?.accountId === value.accountId && current?.context === value.context && !stale) return true;
  generation++;
  stale = false;
  current = { accountId: value.accountId, context: value.context };
  if (broadcast) publishRevision();
  else observedRevision = readRevision();
  emit('tnm:account-context');
  if (broadcast) channel?.postMessage({ type: 'changed' });
  return true;
}

export function clearAccountContext(broadcast = false) {
  generation++;
  current = null;
  stale = false;
  if (broadcast) publishRevision();
  else observedRevision = readRevision();
  emit('tnm:account-context');
  if (broadcast) channel?.postMessage({ type: 'changed' });
}

export function invalidateAccountContext() {
  generation++;
  current = null;
  stale = true;
  emit('tnm:context-stale');
}

channel?.addEventListener('message', event => {
  if (event.data?.type === 'changed') invalidateAccountContext();
});

export function serializeSessionMutation(operation) {
  // A per-tab promise cannot order Set-Cookie responses from different tabs.
  const run = () => globalThis.navigator?.locks?.request
    ? globalThis.navigator.locks.request('tnm-account-cookie-v5', { mode: 'exclusive' }, operation)
    : operation();
  const result = mutations.then(run, run);
  mutations = result.catch(() => {});
  return result;
}

export const contextError = () => ({
  ok: false,
  status: 409,
  code: 'AUTH_ACCOUNT_CONTEXT_CHANGED',
  error: 'Tài khoản đang mở đã thay đổi. Vui lòng đăng nhập lại hoặc tải lại trang.',
});
