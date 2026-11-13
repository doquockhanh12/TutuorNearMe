import { SessionStateError } from './sessionCore.js';

const PUBLIC = { authentication: 'none', allowTransition: true };
const callbackUri = 'tutornearme://auth/callback';
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export const NATIVE_AUTH_CALLBACK = callbackUri;

/** Injectable transport/store keep the native and unit-tested state machine identical. */
export function createAccountAuth({ request, store, randomUUID, openURL, supabaseOrigin, now = () => Date.now() }) {
  let refreshing = null;
  const post = (path, body, options = {}) => request(`/api/auth/${path}`, { ...options, method: 'POST', json: body });
  async function refreshUnlocked() {
    const captured = await store.snapshot();
    if (!captured.session) throw new SessionStateError('AUTH_REQUIRED');
    const pending = await store.pendingRefresh(randomUUID(), captured.generation);
    const result = await post('refresh', pending, { ...PUBLIC, sessionSnapshot: captured });
    return store.commit(result, captured.generation, { refresh: true });
  }
  async function fresh() {
    let captured = await store.snapshot();
    if (!captured.session) throw new SessionStateError('AUTH_REQUIRED');
    if (captured.session.expiresAt <= now() + 30000) { await refreshUnlocked(); captured = await store.snapshot(); }
    return captured;
  }
  async function pendingResult(result, kind, details = {}, previousFlow) {
    if (!result || typeof result !== 'object') throw new SessionStateError('AUTH_RESPONSE_INVALID');
    if (result.flowId) {
      const flow = await store.saveFlow({ ...result,
        flowNonce: result.flowNonce ?? (previousFlow?.id === result.flowId ? previousFlow.nonce : undefined) }, kind, details);
      return { ...result, flow };
    }
    return result;
  }
  async function accept(result, captured, { transition = false, kind = 'signup', details = {}, previousFlow } = {}) {
    if (!store.isCurrent(captured.generation)) throw new SessionStateError('AUTH_ACCOUNT_CONTEXT_CHANGED');
    if (result?.state === 'authenticated') {
      const pending = await store.getFlow();
      const session = await store.commit(result, captured.generation);
      const primaryConsent = pending?.kind === 'primary' && pending.state === 'waiting_role_consents'
        && pending.requiredAccounts?.some(account => (typeof account === 'string' ? account : account.id) === session.user.id);
      if (!primaryConsent) await store.clearFlow(); return { ...result, session };
    }
    if (transition) await store.clear(captured.generation);
    return pendingResult(result, kind, details, previousFlow);
  }
  async function transition(path, body, { authenticated = false, kind = 'signup', details = {}, previousFlow } = {}) {
    if (authenticated) await fresh();
    const captured = await store.beginTransition();
    try {
      const result = await post(path, body, { ...PUBLIC, ...(authenticated ? { authentication: 'session' } : {}), sessionSnapshot: captured });
      return await accept(result, captured, { transition: true, kind, details, previousFlow });
    } catch (error) {
      await store.clear(captured.generation); throw error;
    }
  }
  async function flowBody() {
    const flow = await store.getFlow();
    if (!flow) throw new SessionStateError('AUTH_FLOW_EXPIRED');
    return { flow, body: { flowId: flow.id, flowNonce: flow.nonce } };
  }
  async function openProvider(result, details, previousFlow) {
    const url = new URL(result?.authorizationUrl);
    const expected = supabaseOrigin ? new URL(supabaseOrigin).origin : null;
    const providerOrigin = details.provider === 'google' ? 'https://accounts.google.com' : 'https://www.facebook.com';
    if (url.protocol !== 'https:' || url.username || url.password || url.hash || ![expected, providerOrigin].includes(url.origin)) {
      throw new SessionStateError('AUTH_REDIRECT_INVALID');
    }
    await pendingResult(result, 'oauth', details, previousFlow);
    await openURL(url.toString()); return { state: 'redirecting', flowId: result.flowId };
  }
  const auth = {
    subscribe: callback => store.subscribe(callback),
    publicState: () => store.publicState(),
    async restore() {
      return store.serialized(async () => {
        const initial = await store.snapshot();
        if (!initial.session) return null;
        const captured = await fresh();
        try {
          const response = await request('/api/auth/me', { sessionSnapshot: captured });
          return await store.markValidated(response, captured.generation);
        } catch (error) {
          if ([401, 403].includes(error?.status)) await store.clear(captured.generation);
          throw error;
        }
      });
    },
    login(identity, password, role) {
      return store.serialized(() => transition('login', {
        ...(identity.includes('@') ? { email: identity.trim() } : { phone: identity.trim() }), password, ...(role ? { role } : {}),
      }));
    },
    signup({ method, email, phone, password, role }) {
      return store.serialized(() => transition('signup', { method, ...(email ? { email: email.trim() } : {}),
        ...(phone ? { phone: phone.trim() } : {}), password, role, operationId: randomUUID() }, { kind: 'signup' }));
    },
    refresh() {
      if (refreshing) return refreshing;
      refreshing = store.serialized(refreshUnlocked).finally(() => { refreshing = null; }); return refreshing;
    },
    getPendingFlow() {
      return store.serialized(async () => {
        const flow = await store.getFlow();
        if (!flow) return null;
        const result = await request(`/api/auth/flows/${flow.id}`, { ...PUBLIC, flowProof: flow.nonce });
        if (result?.state === 'complete') { await store.clearFlow(); return null; }
        await pendingResult({ ...result, flowId: flow.id }, flow.kind, flow, flow);
        return store.getFlow();
      });
    },
    cancelFlow: () => store.clearFlow(),
    verifySignup(proof) {
      return store.serialized(async () => {
        const { flow, body } = await flowBody(); const captured = await store.snapshot();
        const result = await post('signup/verify', { ...body, ...proof }, PUBLIC);
        if (result?.authorizationUrl && flow.kind === 'oauth') {
          if (!store.isCurrent(captured.generation)) throw new SessionStateError('AUTH_ACCOUNT_CONTEXT_CHANGED');
          return openProvider(result, flow, flow);
        }
        return accept(result, captured, { kind: flow.kind, details: flow, previousFlow: flow });
      });
    },
    submitPhone(phone) {
      return store.serialized(async () => {
        const { flow, body } = await flowBody(); const captured = await store.snapshot();
        const result = await post('signup/phone', { ...body, phone: phone.trim() }, PUBLIC);
        return accept(result, captured, { kind: flow.kind, details: flow, previousFlow: flow });
      });
    },
    completeSignup(role) {
      return store.serialized(async () => {
        const { flow, body } = await flowBody(); const captured = await store.snapshot();
        const result = await post('signup/complete', { ...body, ...(role ? { role } : {}) }, PUBLIC);
        return accept(result, captured, { kind: flow.kind, details: flow, previousFlow: flow });
      });
    },
    selectOAuthAccount(accountId) {
      return store.serialized(async () => {
        const { flow, body } = await flowBody();
        return transition('account/select', { ...body, accountId, operationId: randomUUID() }, { kind: flow.kind, details: flow, previousFlow: flow });
      });
    },
    async startProvider(provider, intent = 'login', currentPassword) {
      return store.serialized(async () => {
        if (!['google', 'facebook'].includes(provider) || !['login', 'signup', 'link'].includes(intent) || (provider === 'facebook' && intent === 'signup')) {
          throw new SessionStateError('AUTH_PROVIDER_NOT_ALLOWED');
        }
        const captured = intent === 'link' ? await fresh() : await store.snapshot();
        const result = await post(`providers/${provider}/start`, { intent, channel: 'native', operationId: randomUUID(),
          ...(intent === 'link' && currentPassword ? { currentPassword } : {}) }, {
          ...PUBLIC, ...(intent === 'link' ? { authentication: 'session' } : {}), sessionSnapshot: captured,
        });
        if (!store.isCurrent(captured.generation)) throw new SessionStateError('AUTH_ACCOUNT_CONTEXT_CHANGED');
        const details = { provider, intent, sourceContext: captured.session?.context ?? null };
        return result?.authorizationUrl ? openProvider(result, details) : pendingResult(result, 'oauth', details);
      });
    },
    async finishCallback(url) {
      if (typeof url !== 'string' || url.length > 12288) return false;
      let parsed; try { parsed = new URL(url); } catch { return false; }
      if (`${parsed.protocol}//${parsed.hostname}${parsed.pathname}` !== callbackUri || parsed.username || parsed.password || parsed.port) return false;
      return store.serialized(async () => {
        const flow = await store.getFlow();
        if (!flow) return false;
        const body = { flowId: flow.id, flowNonce: flow.nonce };
        const suppliedFlow = parsed.searchParams.get('flow');
        if (suppliedFlow !== flow.id || parsed.searchParams.getAll('flow').length !== 1 ||
          parsed.searchParams.getAll('code').length > 1 || parsed.searchParams.getAll('token_hash').length > 1 ||
          parsed.searchParams.has('error') || parsed.searchParams.has('error_code')) throw new SessionStateError('AUTH_CALLBACK_INVALID');
        const code = parsed.searchParams.get('code'), tokenHash = parsed.searchParams.get('token_hash');
        if (flow.kind === 'oauth') {
          if (parsed.hash || tokenHash) throw new SessionStateError('AUTH_CALLBACK_INVALID');
          if (!/^[A-Za-z0-9_.-]{8,4096}$/.test(code ?? '')) throw new SessionStateError('AUTH_CALLBACK_INVALID');
          if (flow.intent === 'link') {
            const captured = await fresh();
            if (captured.session.context.context !== flow.sourceContext?.context) throw new SessionStateError('AUTH_ACCOUNT_CONTEXT_CHANGED');
            const result = await post('providers/callback', { ...body, code }, PUBLIC);
            const accepted = await accept(result, captured, { kind: 'oauth', details: flow, previousFlow: flow });
            if (['linked','complete'].includes(result?.state)) await store.clearFlow();
            return accepted;
          }
          return transition('providers/callback', { ...body, code }, { kind: 'oauth', details: flow, previousFlow: flow });
        }
        const captured = await store.snapshot();
        if (flow.kind === 'recovery') {
          const fragment = new URLSearchParams(parsed.hash.slice(1));
          const recoveryAccessToken = fragment.get('access_token');
          if (!tokenHash && !recoveryAccessToken && !code) throw new SessionStateError('AUTH_CALLBACK_INVALID');
          const recovery = await store.saveFlow({ flowId: flow.id, flowNonce: flow.nonce, nextStep: 'password_reset' }, 'recovery',
            { ...flow, proof: tokenHash ? { tokenHash } : recoveryAccessToken ? { recoveryAccessToken } : { code } });
          return { state: 'verification_required', flow: recovery, nextStep: 'password_reset' };
        }
        const proof = tokenHash ? { tokenHash } : code ? { code } : null;
        if (!proof) throw new SessionStateError('AUTH_CALLBACK_INVALID');
        const result = await post(flow.kind === 'primary' ? 'primary/verify' : 'signup/verify', { ...body, ...proof }, PUBLIC);
        if (flow.kind === 'primary' && result?.state === 'complete') { await store.clearFlow(); return result; }
        return accept(result, captured, { kind: flow.kind, details: flow, previousFlow: flow });
      });
    },
    accounts: () => request('/api/auth/accounts'),
    switchAccount(accountId, password) {
      return store.serialized(() => transition('account/switch', { accountId, ...(password ? { password } : {}), operationId: randomUUID() }, { authenticated: true }));
    },
    createAccount(role, initialLoginMethod, password, currentPassword) {
      return store.serialized(async () => {
        const captured = await fresh();
        const result = await post('accounts', { role, initialLoginMethod, ...(password ? { password } : {}),
          ...(currentPassword ? { currentPassword } : {}), operationId: randomUUID() }, { sessionSnapshot: captured });
        return accept(result, captured);
      });
    },
    logout(all = false) {
      return store.serialized(async () => {
        const initial = await store.snapshot();
        try { const captured = await fresh(); return await post(all ? 'logout-all' : 'logout', all ? { operationId: randomUUID() } : {}, { sessionSnapshot: captured }); }
        finally { await store.clear(initial.generation); }
      });
    },
    changePassword(currentPassword, newPassword) {
      return store.serialized(async () => {
        const captured = await fresh();
        try { return await post('password/change', { currentPassword, newPassword, operationId: randomUUID() }, { sessionSnapshot: captured }); }
        finally { await store.clear(captured.generation); }
      });
    },
    forgotPassword(identity, role) {
      return store.serialized(async () => {
        const result = await post('password/forgot', { ...(identity.includes('@') ? { email: identity.trim() } : { phone: identity.trim() }), role }, PUBLIC);
        return pendingResult(result, 'recovery', { role });
      });
    },
    resetPassword(newPassword, proof = {}) {
      return store.serialized(async () => {
        const { flow, body } = await flowBody();
        const result = await post('password/reset', { ...body, ...flow.proof, ...proof, newPassword, operationId: randomUUID() }, PUBLIC);
        await store.clearFlow(); return result;
      });
    },
    methods: () => request('/api/auth/methods'),
    unlinkMethod(method) {
      return store.serialized(async () => {
        const captured = await fresh();
        const result = await request(`/api/auth/methods/${method}`, { method: 'DELETE', json: { operationId: randomUUID() }, sessionSnapshot: captured });
        if (result?.state === 'reauthentication_required') await store.clear(captured.generation);
        return result;
      });
    },
    linkMethod(method, password, currentPassword) {
      if (['google','facebook'].includes(method)) return auth.startProvider(method, 'link', currentPassword);
      return store.serialized(async () => {
        const captured = await fresh();
        const result = await post(`methods/${method}/link`, { ...(password ? { password } : {}), ...(currentPassword ? { currentPassword } : {}), operationId: randomUUID() });
        return accept(result, captured, { kind: 'method', details: { method } });
      });
    },
    addContact(kind, value) { return post('contacts', { kind, value: value.trim(), operationId: randomUUID() }); },
    removeContact(id) { return request('/api/auth/contacts', { method: 'DELETE', json: { id, operationId: randomUUID() } }); },
    startPrimaryChange(kind, value, currentPassword) {
      return store.serialized(async () => pendingResult(await post('primary/start', { kind, value: value.trim(),
        ...(currentPassword ? { currentPassword } : {}), operationId: randomUUID() }), 'primary', { kind }));
    },
    consentPrimaryChange(currentPassword) {
      return store.serialized(async () => {
        const { flow, body } = await flowBody();
        return pendingResult(await post('primary/consent', { ...body, ...(currentPassword ? { currentPassword } : {}), operationId: randomUUID() }), 'primary', flow, flow);
      });
    },
    verifyPrimary(proof) {
      return store.serialized(async () => {
        const { flow, body } = await flowBody();
        const result = await post('primary/verify', { ...body, ...proof }, PUBLIC);
        if (result?.state === 'complete') await store.clearFlow(); else await pendingResult(result, 'primary', flow, flow);
        return result;
      });
    },
  };
  return auth;
}

export function authenticationMessage(error) {
  const messages = {
    AUTH_INVALID_CREDENTIALS: 'Email/SĐT hoặc mật khẩu của vai trò này không chính xác.',
    AUTH_ACCOUNT_UNAVAILABLE: 'Tài khoản hiện không thể đăng nhập. Vui lòng liên hệ hỗ trợ.',
    AUTH_ACCOUNT_CONTEXT_CHANGED: 'Tài khoản đã thay đổi. Hãy tải lại màn hình và thử lại.',
    AUTH_PROVIDER_NOT_CONFIGURED: 'Phương thức này chưa được cấu hình. Vui lòng sử dụng phương thức khác.',
    AUTH_PROVIDER_NOT_ALLOWED: 'Facebook chỉ dùng cho tài khoản đã được liên kết, không dùng để đăng ký mới.',
    AUTH_FLOW_EXPIRED: 'Phiên xác minh đã hết hạn. Vui lòng bắt đầu lại.',
    AUTH_CALLBACK_INVALID: 'Liên kết xác minh không hợp lệ hoặc không thuộc phiên trên thiết bị này.',
    AUTH_PHONE_VERIFICATION_REQUIRED: 'Bạn cần xác minh SĐT chính trước khi hoàn tất tài khoản mới.',
    OTP_DELIVERY_DISABLED: 'Gửi mã SMS chưa được cấu hình. Chưa thể xác minh SĐT lúc này.',
    AUTH_RATE_LIMITED: 'Bạn đã thao tác quá nhiều lần. Vui lòng thử lại sau.',
    AUTH_STORAGE_UNAVAILABLE: 'Không thể lưu hoặc xóa an toàn phiên trên thiết bị.',
    AUTH_PASSWORD_UPDATE_UNCONFIRMED: 'Chưa thể xác nhận kết quả đổi mật khẩu. Hãy thử đăng nhập bằng mật khẩu mới.',
    AUTH_RECOVERY_LINK_INVALID: 'Liên kết khôi phục đã hết hạn hoặc không còn hiệu lực.',
  };
  const message = messages[error?.code] ?? (error?.status === 429 ? messages.AUTH_RATE_LIMITED : 'Không thể hoàn tất thao tác lúc này. Vui lòng thử lại.');
  return message + (typeof error?.requestId === 'string' && uuid.test(error.requestId) ? ` Mã yêu cầu: ${error.requestId}.` : '');
}
