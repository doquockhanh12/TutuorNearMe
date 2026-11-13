import './cryptoPolyfill.js';
import { secureSessionStorage } from './secureSessionStorage.js';
import { createSessionStore, SessionStateError } from './sessionCore.js';

export const accountSession = createSessionStore(secureSessionStorage);
let refreshHandler = null;
export function registerSessionRefresh(handler) { refreshHandler = handler; }
export async function requestSession() {
  const captured = await accountSession.snapshot();
  if (!captured.session) throw new SessionStateError('AUTH_REQUIRED');
  if (captured.session.expiresAt <= Date.now() + 30000) {
    if (!refreshHandler) throw new SessionStateError('AUTH_SESSION_EXPIRED');
    await refreshHandler();
    if (!accountSession.isCurrent(captured.generation)) throw new SessionStateError('AUTH_ACCOUNT_CONTEXT_CHANGED');
    return accountSession.snapshot();
  }
  return captured;
}
