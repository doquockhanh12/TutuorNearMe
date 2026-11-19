import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiClient, clearApiSession, contextSnapshot } from '../../api/client.js';
import { snapshotCurrent } from '../../api/session-context.js';
import { authErrorMessage } from './authErrors.js';
import { identityPayload, providerRedirectUrl } from './authV5.js';

export default function ApiAuthProvider({ context: Context, children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pendingFlow, setPendingFlow] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const pendingUser = useRef(null);
  const hadSession = useRef(false);

  const loadUser = useCallback(async () => {
    const snapshot = contextSnapshot();
    if (pendingUser.current?.generation === snapshot.generation) return pendingUser.current.promise;
    const entry = { generation: snapshot.generation };
    entry.promise = (async () => {
      const me = await apiClient('/api/auth/me');
      if (!me.ok) {
        if (me.code !== 'AUTH_ACCOUNT_CONTEXT_CHANGED') setUser(null);
        return me;
      }
      const current = contextSnapshot();
      if (!me.data?.context || !me.data?.user) return { ok: false, status: 502, code: 'AUTH_SESSION_CONTRACT_INVALID' };
      const [profile, identity, tutor] = await Promise.all([
        apiClient('/api/users/me/profile', { _snapshot: current }),
        ['learner', 'tutor'].includes(me.data.user.role) ? apiClient('/api/identity/verification/status', { _snapshot: current }) : null,
        me.data.user.role === 'tutor' ? apiClient('/api/tutors/me/profile', { _snapshot: current }) : null,
      ]);
      if (!snapshotCurrent(current)) return { ok: false, status: 409, code: 'AUTH_ACCOUNT_CONTEXT_CHANGED' };
      const failed = [profile, identity, tutor].find(result => result && !result.ok);
      if (failed) { setUser(null); return failed; }
      const p = profile.data;
      if (p.id !== me.data.user.id || p.role !== me.data.user.role) return { ok: false, status: 502, code: 'AUTH_SESSION_CONTRACT_INVALID' };
      const next = {
        id: p.id,
        role: p.role,
        status: p.status,
        email: p.email,
        username: p.username,
        fullName: p.display_name || p.full_name,
        legalName: p.legal_name,
        phone: p.phone_e164 || '',
        accountType: p.learner_profiles?.account_type || 'learner',
        context: me.data.context.context,
        address: p.user_addresses?.find(row => row.id === p.default_address_id)?.address_line || '',
        identityStatus: identity?.data?.status ?? 'not_applicable',
        identityVerificationStatus: identity?.data?.status ?? 'not_applicable',
        kycStatus: identity?.data?.status ?? 'not_applicable',
        moderationStatus: tutor?.data?.moderation_status,
        tutorId: tutor?.data?.id,
        verified: {
          email: Boolean(p.email_verified_at),
          phone: Boolean(p.phone_verified_at),
          identity: identity?.data?.status === 'verified',
        },
      };
      hadSession.current = true;
      setUser(next);
      return { ok: true, user: next, data: me.data };
    })();
    pendingUser.current = entry;
    try { return await entry.promise; }
    finally { if (pendingUser.current === entry) pendingUser.current = null; }
  }, []);

  useEffect(() => {
    let active = true;
    loadUser().then(result => {
      if (active) {
        if (!result.ok && result.status !== 401) setError(authErrorMessage(result, 'session'));
        setLoading(false);
      }
    });
    const revoked = () => {
      setUser(null);
      setAccounts([]);
      setPendingFlow(null);
      if (hadSession.current) setError('Phiên đăng nhập đã hết hạn hoặc bị thu hồi.');
      hadSession.current = false;
    };
    const stale = () => {
      revoked();
      setLoading(false);
      setError('Tài khoản ở tab khác đã thay đổi. Hãy đăng nhập lại hoặc tải lại trang.');
    };
    window.addEventListener('tnm:unauthorized', revoked);
    window.addEventListener('tnm:context-stale', stale);
    return () => {
      active = false;
      window.removeEventListener('tnm:unauthorized', revoked);
      window.removeEventListener('tnm:context-stale', stale);
    };
  }, [loadUser]);

  const completeResult = async result => {
    if (!result.ok) return result;
    if (result.data?.authorizationUrl) {
      try {
        window.location.assign(providerRedirectUrl(result.data.authorizationUrl));
        return { ...result, redirecting: true };
      } catch {
        return { ok: false, status: 502, code: 'AUTH_PROVIDER_RESPONSE_INVALID' };
      }
    }
    if (result.data?.state === 'authenticated') {
      setAccounts([]);
      setPendingFlow(null);
      const loaded = await loadUser();
      return !loaded.ok && loaded.status >= 500 ? { ...loaded, code: 'AUTH_PROFILE_LOAD_UNAVAILABLE' } : loaded;
    }
    if (result.data?.state === 'account_selection_required') {
      setUser(null);
      setAccounts(result.data.accounts || []);
    }
    if (result.data?.flowId) setPendingFlow(result.data);
    return result;
  };

  const authMutation = async (endpoint, body) => {
    setError('');
    setLoading(true);
    try {
      if (pendingUser.current) await pendingUser.current.promise;
      return await completeResult(await apiClient(endpoint, { method: 'POST', body }));
    } finally {
      setLoading(false);
    }
  };

  const login = (identity, password, _remember, role) => {
    let credential;
    try { credential = identityPayload(identity); }
    catch { return Promise.resolve({ ok: false, status: 400, code: 'INVALID_INPUT' }); }
    return authMutation('/api/auth/login', { ...credential, password, ...(role ? { role } : {}) });
  };

  const endSession = async (all = false) => {
    const result = await apiClient(`/api/auth/${all ? 'logout-all' : 'logout'}`, {
      method: 'POST',
      body: all ? { operationId: crypto.randomUUID() } : {},
    });
    if (result.ok || result.status === 401 || result.data?.localRevocation === 'committed') {
      hadSession.current = false;
      setUser(null);
      setAccounts([]);
      setPendingFlow(null);
      clearApiSession(true);
    } else {
      setError(authErrorMessage(result, 'session'));
    }
    return result;
  };

  const loginProvider = async (provider, payload, _remember, intent = 'login') => {
    if (!['google', 'facebook'].includes(provider)) return { ok: false, status: 400, code: 'AUTH_PROVIDER_NOT_CONFIGURED' };
    const result = await apiClient(`/api/auth/providers/${provider}/start`, {
      method: 'POST',
      body: {
        intent,
        operationId: crypto.randomUUID(),
        ...(intent === 'link' && payload?.currentPassword ? { currentPassword: payload.currentPassword } : {}),
      },
    });
    return completeResult(result);
  };

  const updateProfile = async changes => {
    if (!user) return { ok: false, status: 401 };
    const body = {
      ...('fullName' in changes ? { displayName: changes.fullName } : {}),
      ...('address' in changes ? { addressLine: changes.address } : {}),
      ...(user.role === 'learner' && 'accountType' in changes ? { accountType: changes.accountType } : {}),
    };
    if (('email' in changes && changes.email !== user.email) || ('phone' in changes && changes.phone !== user.phone)) {
      return { ok: false, error: 'Đổi email/số điện thoại cần xác minh tại Cài đặt bảo mật.' };
    }
    const result = await apiClient(`/api/${user.role === 'tutor' ? 'tutors' : 'learners'}/me/profile`, { method: 'PATCH', body });
    return result.ok ? loadUser() : result;
  };

  const value = useMemo(() => ({
    user,
    authenticated: Boolean(user),
    loading,
    error,
    pendingFlow,
    accounts,
    login,
    loginProvider,
    updateProfile,
    refreshUser: loadUser,
    logout: () => endSession(),
    logoutAll: () => endSession(true),
    forgotPassword: (identity, role) => apiClient('/api/auth/password/forgot', {
      method: 'POST',
      body: { ...identityPayload(identity), role },
    }),
    register: (role, input) => authMutation('/api/auth/signup', {
      method: input.method || 'email_password',
      ...(input.method === 'phone_password' ? { phone: identityPayload(input.phone).phone } : { email: input.email.trim() }),
      password: input.password,
      role,
      operationId: crypto.randomUUID(),
    }),
    verifySignup: (flowId, proof) => authMutation('/api/auth/signup/verify', { flowId, ...proof }),
    attachPhone: (flowId, phone) => authMutation('/api/auth/signup/phone', { flowId, phone: identityPayload(phone).phone }),
    completeSignup: (flowId, role) => authMutation('/api/auth/signup/complete', { flowId, ...(role ? { role } : {}) }),
    oauthCallback: (flowId, code) => authMutation('/api/auth/providers/callback', { flowId, code }),
    selectAccount: (flowId, accountId) => authMutation('/api/auth/account/select', { flowId, accountId, operationId: crypto.randomUUID() }),
    switchAccount: (accountId, password) => authMutation('/api/auth/account/switch', {
      accountId,
      ...(password ? { password } : {}),
      operationId: crypto.randomUUID(),
    }),
    createAccount: input => authMutation('/api/auth/accounts', { ...input, operationId: crypto.randomUUID() }),
    readFlow: async flowId => {
      const result = await apiClient(`/api/auth/flows/${encodeURIComponent(flowId)}`, { refresh: false });
      if (result.ok) setPendingFlow(result.data);
      return result;
    },
    changePassword: async (currentPassword, newPassword) => {
      const result = await apiClient('/api/auth/password/change', {
        method: 'POST',
        body: { currentPassword, newPassword, operationId: crypto.randomUUID() },
      });
      if (result.ok) {
        setUser(null);
        hadSession.current = false;
        clearApiSession(true);
      }
      return result;
    },
    loginForAppeal: () => ({ ok: false, error: 'Vui lòng dùng luồng xác thực kháng cáo được hỗ trợ.' }),
  }), [user, loading, error, pendingFlow, accounts, loadUser]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}
