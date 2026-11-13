const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const SESSION_KEY = 'tnm.auth.v5.account';
const FLOW_KEY = 'tnm.auth.v5.flow';
const LEGACY_KEY = 'tnm.auth.session';
const roles = new Set(['learner', 'tutor', 'admin', 'super_admin']);

export class SessionStateError extends Error {
  constructor(code) { super(code); this.name = 'SessionStateError'; this.code = code; }
}

function sessionRecord(response, now) {
  if (response?.state !== 'authenticated' || !UUID.test(response?.user?.id || '') || !roles.has(response.user.role)
    || response.context?.accountId !== response.user.id || !UUID.test(response.context?.context || '')
    || typeof response.tokens?.accessToken !== 'string' || !response.tokens.accessToken || response.tokens.accessToken.length > 8192
    || typeof response.tokens?.refreshToken !== 'string' || !response.tokens.refreshToken || response.tokens.refreshToken.length > 8192
    || !Number.isSafeInteger(response.tokens?.expiresIn) || response.tokens.expiresIn < 1 || response.tokens.expiresIn > 900) {
    throw new SessionStateError('AUTH_RESPONSE_INVALID');
  }
  return { v: 5, user: { id: response.user.id, role: response.user.role },
    context: { accountId: response.context.accountId, context: response.context.context },
    tokens: { ...response.tokens }, expiresAt: now + response.tokens.expiresIn * 1000, pendingRefresh: null };
}

/** SecureStore persistence is a cache; only a successful NestJS response establishes authority. */
export function createSessionStore(storage, { now = () => Date.now() } = {}) {
  let current = null, loaded = false, loading = null, generation = 0, transitioning = false, validated = false;
  let mutationQueue = Promise.resolve(), storageQueue = Promise.resolve();
  const persist = operation => {
    const pending = storageQueue.catch(() => undefined).then(operation);
    storageQueue = pending; return pending;
  };
  const subscribers = new Set();
  const publicState = () => ({ session: current ? { user: { ...current.user }, context: { ...current.context }, expiresAt: current.expiresAt, validated } : null,
    generation, transitioning });
  function notify(event) { for (const callback of subscribers) { try { callback(event, publicState()); } catch { /* UI cannot interrupt a security transition. */ } } }
  async function load() {
    if (loaded) return current;
    if (loading) return loading;
    loading = (async () => {
      const raw = await storage.getItem(SESSION_KEY);
      if (raw) {
        try {
          const saved = JSON.parse(raw);
          const remaining = Math.max(1, Math.min(900, Math.ceil((saved.expiresAt - now()) / 1000)));
          sessionRecord({ state: 'authenticated', ...saved, tokens: { ...saved.tokens, expiresIn: remaining } }, now());
          if (saved.v !== 5 || !Number.isSafeInteger(saved.expiresAt) || saved.expiresAt < 1) throw new Error();
          if (saved.pendingRefresh && (!UUID.test(saved.pendingRefresh.operationId || '') || saved.pendingRefresh.refreshToken !== saved.tokens.refreshToken)) throw new Error();
          current = saved;
        } catch {
          await storage.removeItem(SESSION_KEY); current = null;
        }
      }
      // Old Supabase identity tokens cannot be upgraded to an account session on the client.
      if (await storage.getItem(LEGACY_KEY)) await storage.removeItem(LEGACY_KEY);
      loaded = true; validated = false;
      return current;
    })().catch(() => { throw new SessionStateError('AUTH_STORAGE_UNAVAILABLE'); }).finally(() => { loading = null; });
    return loading;
  }
  return {
    async snapshot({ allowTransition = false } = {}) {
      await load();
      if (transitioning && !allowTransition) throw new SessionStateError('AUTH_ACCOUNT_CONTEXT_CHANGED');
      return { session: current, generation };
    },
    publicState,
    isCurrent(expected) { return generation === expected; },
    subscribe(callback) { subscribers.add(callback); return () => subscribers.delete(callback); },
    serialized(operation) {
      const pending = mutationQueue.catch(() => undefined).then(operation);
      mutationQueue = pending; return pending;
    },
    async beginTransition() {
      await load(); generation++; transitioning = true; validated = false; notify('context-changing');
      return { session: current, generation };
    },
    async commit(response, expected, { refresh = false } = {}) {
      if (!this.isCurrent(expected)) throw new SessionStateError('AUTH_ACCOUNT_CONTEXT_CHANGED');
      const next = sessionRecord(response, now());
      if (refresh && (!current || current.user.id !== next.user.id || current.context.context !== next.context.context)) {
        throw new SessionStateError('AUTH_ACCOUNT_CONTEXT_CHANGED');
      }
      await persist(async () => {
        if (!this.isCurrent(expected)) throw new SessionStateError('AUTH_ACCOUNT_CONTEXT_CHANGED');
        await storage.setItem(SESSION_KEY, JSON.stringify(next));
      });
      if (!this.isCurrent(expected)) throw new SessionStateError('AUTH_ACCOUNT_CONTEXT_CHANGED');
      const changed = !current || current.context.context !== next.context.context || current.user.id !== next.user.id;
      current = next; loaded = true; validated = true; transitioning = false;
      if (changed) generation++;
      notify(changed ? 'context-changed' : 'session-refreshed');
      return publicState().session;
    },
    async markValidated(response, expected) {
      if (!this.isCurrent(expected) || !current || response?.user?.id !== current.user.id || response.user.role !== current.user.role
        || response.context?.accountId !== current.context.accountId || response.context?.context !== current.context.context) {
        throw new SessionStateError('AUTH_ACCOUNT_CONTEXT_CHANGED');
      }
      validated = true; transitioning = false; notify('session-validated'); return publicState().session;
    },
    async pendingRefresh(operationId, expected) {
      if (!this.isCurrent(expected) || !current || !UUID.test(operationId)) throw new SessionStateError('AUTH_ACCOUNT_CONTEXT_CHANGED');
      const next = { ...current, pendingRefresh: current.pendingRefresh ?? { operationId, refreshToken: current.tokens.refreshToken } };
      await persist(async () => {
        if (!this.isCurrent(expected)) throw new SessionStateError('AUTH_ACCOUNT_CONTEXT_CHANGED');
        await storage.setItem(SESSION_KEY, JSON.stringify(next));
      });
      if (!this.isCurrent(expected)) throw new SessionStateError('AUTH_ACCOUNT_CONTEXT_CHANGED');
      current = next; return { ...next.pendingRefresh };
    },
    async clear(expected) {
      if (expected !== undefined && !this.isCurrent(expected)) return false;
      generation++; current = null; loaded = true; transitioning = false; validated = false; notify('signed-out');
      try { await persist(async () => { await storage.removeItem(SESSION_KEY); await storage.removeItem(FLOW_KEY); }); }
      catch { throw new SessionStateError('AUTH_STORAGE_UNAVAILABLE'); }
      return true;
    },
    async saveFlow(response, kind, details = {}) {
      if (!UUID.test(response?.flowId || '') || typeof response.flowNonce !== 'string' || response.flowNonce.length < 20 || response.flowNonce.length > 512) {
        throw new SessionStateError('AUTH_FLOW_INVALID');
      }
      const flow = { ...details, id: response.flowId, nonce: response.flowNonce, kind, state: response.state ?? details.state,
        nextStep: response.nextStep ?? null, accounts: response.accounts ?? [],
        verificationTarget: response.verificationTarget ?? details.verificationTarget,
        expiresAt: Math.min(Date.parse(response.expiresAt) || now() + 15 * 60000, now() + 15 * 60000) };
      if (Array.isArray(response.requiredAccounts)) flow.requiredAccounts = response.requiredAccounts;
      await persist(() => storage.setItem(FLOW_KEY, JSON.stringify(flow))); return flow;
    },
    async getFlow() {
      const raw = await storage.getItem(FLOW_KEY);
      if (!raw) return null;
      try { const flow = JSON.parse(raw); if (!UUID.test(flow.id) || typeof flow.nonce !== 'string' || !Number.isFinite(flow.expiresAt) || flow.expiresAt <= now()) throw new Error(); return flow; }
      catch { await storage.removeItem(FLOW_KEY); return null; }
    },
    async clearFlow() { await persist(() => storage.removeItem(FLOW_KEY)); },
  };
}
