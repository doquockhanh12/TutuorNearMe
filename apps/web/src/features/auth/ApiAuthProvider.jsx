import { trackStagingEvent } from '../analytics/staging-events.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiClient, clearApiSession, contextSnapshot } from '../../api/client.js';
import { snapshotCurrent } from '../../api/session-context.js';
import { authErrorMessage } from './authErrors.js';
import { identityPayload, loginIdentityPayload, providerRedirectUrl } from './authV5.js';

const ONBOARDING_CONSENT_STORAGE_KEY = 'tnm.onboarding.consents.v1';

function persistOnboardingConsents(key, consents) {
  if (!key || !consents) return;
  try {
    const raw = sessionStorage.getItem(ONBOARDING_CONSENT_STORAGE_KEY);
    const existing = raw ? JSON.parse(raw) : {};
    existing[key] = consents;
    sessionStorage.setItem(ONBOARDING_CONSENT_STORAGE_KEY, JSON.stringify(existing));
  } catch {
    // Storage may be unavailable in restricted contexts
  }
}

export default function ApiAuthProvider({ context: Context, children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pendingFlow, setPendingFlow] = useState(null);
  const [consumedSelectionFlow, setConsumedSelectionFlow] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const pendingUser = useRef(null);
  const hadSession = useRef(false);
  const bootstrapped = useRef(false);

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
      if (me.data.accessScope === 'onboarding' || me.data.accessScope === 'limited') {
        const next = { ...me.data.user, context: me.data.context.context, accessScope: me.data.accessScope,
          ...(me.data.accessScope === 'limited' ? { appealOnly: true } : {}) };
        hadSession.current = true;
        setUser(next);
        return { ok: true, user: next, data: me.data };
      }
      const [profile, identity, tutor] = await Promise.all([
        apiClient('/api/users/me/profile', { _snapshot: current }),
        ['learner', 'tutor'].includes(me.data.user.role) ? apiClient('/api/identity/verification/status', { _snapshot: current }) : null,
        me.data.user.role === 'tutor' ? apiClient('/api/tutors/me/profile', { _snapshot: current }) : null,
      ]);
      if (!snapshotCurrent(current)) return { ok: false, status: 409, code: 'AUTH_ACCOUNT_CONTEXT_CHANGED' };
      const identityUnavailable = identity && !identity.ok && (identity.status === 0 || identity.status >= 500);
      const tutorProfileUnavailable = tutor && !tutor.ok && (tutor.status === 0 || tutor.status >= 500);
      const failed = [profile, tutorProfileUnavailable ? null : tutor, identityUnavailable ? null : identity].find(result => result && !result.ok);
      if (failed) { setUser(null); return failed; }
      const identityStatus = identityUnavailable ? 'unavailable' : identity?.data?.status ?? 'not_applicable';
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
        identityStatus,
        identityVerificationStatus: identityStatus,
        kycStatus: identityStatus,
        identityReviewStatus: identity?.ok ? identity.data?.verificationStatus : undefined,
        identityRequestId: identityUnavailable ? identity.requestId : undefined,
        moderationStatus: tutor?.data?.moderation_status,
        tutorId: tutor?.data?.id,
        verified: {
          email: Boolean(p.email_verified_at),
          phone: Boolean(p.phone_verified_at),
          identity: identityStatus === 'verified',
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
      bootstrapped.current = true;
      if (active) {
        if (!result.ok && result.status !== 401) setError(authErrorMessage(result, 'session'));
        setLoading(false);
      }
    });
    const revoked = () => {
      setUser(null);
      setAccounts([]);
      setPendingFlow(null);
      setConsumedSelectionFlow(null);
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

  const readFlow = useCallback(async flowId => {
    // Initial cookie reconciliation can clear a missing business session on reload.
    // Wait for it before restoring the independent anonymous flow.
    if (!bootstrapped.current) await loadUser();
    const result = await apiClient(`/api/auth/flows/${encodeURIComponent(flowId)}`, { refresh: false });
    if (result.ok) setPendingFlow(result.data);
    return result;
  }, [loadUser]);

  const completeResult = async (result, { selectionFlowId = null } = {}) => {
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
      if (selectionFlowId) setConsumedSelectionFlow(selectionFlowId);
      setAccounts([]);
      setPendingFlow(null);
      const loaded = await loadUser();
      if (!loaded.ok) return { ...loaded,
        ...(loaded.status === 0 || loaded.status >= 500 ? { code: 'AUTH_PROFILE_LOAD_UNAVAILABLE' } : {}),
        ...(selectionFlowId ? { selectionConsumed: true } : {}) };
      return loaded;
    }
    if (result.data?.state === 'account_selection_required') {
      setConsumedSelectionFlow(null);
      clearApiSession(true);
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
      const authResponse = await apiClient(endpoint, { method: 'POST', body });
      const result = await completeResult(authResponse, {
        selectionFlowId: endpoint === '/api/auth/account/select' ? body.flowId : null,
      });
      if (result.ok && result.user && authResponse.data?.state === 'authenticated' &&
          ['/api/auth/login', '/api/auth/account/select', '/api/auth/providers/callback'].includes(endpoint)) {
        trackStagingEvent('login');
      }
      return result;
    } finally {
      setLoading(false);
    }
  };

  const login = (identity, password, _remember, role) => {
    let credential;
    try { credential = loginIdentityPayload(identity); }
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
        ...(intent === 'role_reauth' ? { flowId: payload.flowId } : {}),
        ...(intent === 'link' && payload?.currentPassword ? { currentPassword: payload.currentPassword } : {}),
      },
    });
    if (result.ok && result.data?.flowId && payload && (payload.fromRegister || payload.redirect)) {
      try {
        sessionStorage.setItem(`tnm.auth.return.${result.data.flowId}`, JSON.stringify({
          fromRegister: payload.fromRegister, redirect: payload.redirect,
        }));
      } catch { /* Continue with the default destination. */ }
    }
    return completeResult(result);
  };

  const updateProfile = async changes => {
    if (!user) return { ok: false, status: 401 };
    const body = {
      ...('fullName' in changes ? { displayName: changes.fullName } : {}),
      ...('address' in changes ? { addressLine: changes.address } : {}),
      ...(user.role === 'learner' && 'accountType' in changes ? { accountType: changes.accountType } : {}),
      ...(user.role === 'learner' && 'studentProfile' in changes ? { studentProfile: changes.studentProfile } : {}),
    };
    if (('email' in changes && changes.email !== user.email) || ('phone' in changes && changes.phone !== user.phone)) {
      return { ok: false, error: 'Đổi email/số điện thoại cần xác minh tại Cài đặt bảo mật.' };
    }
    const result = await apiClient(`/api/${user.role === 'tutor' ? 'tutors' : 'learners'}/me/profile`, { method: 'PATCH', body });
    if (result.code === 'LEARNER_ADDRESS_UNRESOLVED') {
      return { ...result, error: 'Không xác định được địa chỉ. Vui lòng kiểm tra số nhà, tên đường và khu vực.' };
    }
    if ('studentProfile' in body && Object.keys(body).length === 1) return result;
    return result.ok ? loadUser() : result;
  };

  const submitConsents = useCallback(async (flowId, consents, accountId = null) => {
    if (!consents?.termsAcceptance || !consents?.commitmentAcceptance) {
      return { ok: false, error: 'Cần xác nhận đủ Điều khoản sử dụng và Bản cam kết.' };
    }
    persistOnboardingConsents(accountId || flowId, consents);
    return { ok: true, data: consents };
  }, []);

  const completeSignup = useCallback(async (flowId, role, metadata) => {
    setError('');
    setLoading(true);
    let result;
    try {
      if (pendingUser.current) await pendingUser.current.promise;
      const res = await apiClient('/api/auth/signup/complete', {
        method: 'POST',
        body: {
          flowId,
          ...(role ? { role } : {}),
        },
      });
      if (!res.ok) return res;
      if (res.data?.authorizationUrl) {
        try {
          window.location.assign(providerRedirectUrl(res.data.authorizationUrl));
          return { ...res, redirecting: true };
        } catch {
          return { ok: false, status: 502, code: 'AUTH_PROVIDER_RESPONSE_INVALID' };
        }
      }

      const isCompleted = Boolean(
        res.data?.user ||
          res.data?.state === 'authenticated' ||
          res.data?.completed === true ||
          res.data?.nextStep === 'completed',
      );

      let loadedUser = null;
      if (isCompleted) {
        setAccounts([]);
        setPendingFlow(null);
        const loaded = await loadUser().catch(() => null);
        if (!loaded?.ok) {
          return loaded?.status >= 500
            ? { ...loaded, code: 'AUTH_PROFILE_LOAD_UNAVAILABLE' }
            : loaded || { ok: false, status: 502, code: 'AUTH_SESSION_CONTRACT_INVALID' };
        }
        if (!loaded.user) return { ok: false, status: 502, code: 'AUTH_SESSION_CONTRACT_INVALID' };
        loadedUser = loaded.user;
        trackStagingEvent('sign_up');
      } else if (res.data?.flowId) {
        setPendingFlow(res.data);
      }

      result = isCompleted
        ? {
            ok: true,
            completed: true,
            user: loadedUser,
            data: res.data,
          }
        : res;

      if (!metadata || result.user?.accessScope === 'onboarding') return result;

      if (metadata.legalConsents) {
        await submitConsents(flowId, metadata.legalConsents, result.user?.id || null);
      }

      if (result.user?.role === 'learner' && metadata.learnerVariant) {
        const accountType = metadata.learnerVariant === 'guardian' ? 'parent' : 'learner';
        const patchRes = await apiClient('/api/learners/me/profile', {
          method: 'PATCH',
          body: { accountType },
        }).catch(() => null);
        if (patchRes?.ok) {
          const refreshed = await loadUser().catch(() => null);
          if (refreshed?.ok && refreshed.user) {
            result = { ...result, user: refreshed.user };
          }
        }
      } else if (result.user?.role === 'tutor' && metadata.occupationProfile) {
        const tutorBody = {
          ...(metadata.occupationProfile.workplaceDisplay
            ? { university: metadata.occupationProfile.workplaceDisplay }
            : {}),
          ...(metadata.occupationProfile.specialty
            ? { major: metadata.occupationProfile.specialty }
            : {}),
        };
        if (Object.keys(tutorBody).length > 0) {
          const patchRes = await apiClient('/api/tutors/me/profile', {
            method: 'PATCH',
            body: tutorBody,
          }).catch(() => null);
          if (patchRes?.ok) {
            const refreshed = await loadUser().catch(() => null);
            if (refreshed?.ok && refreshed.user) {
              result = { ...result, user: refreshed.user };
            }
          }
        }
      }

      return result;
    } finally {
      setLoading(false);
    }
  }, [loadUser, submitConsents]);

  const value = useMemo(() => ({
    user,
    authenticated: Boolean(user),
    loading,
    error,
    pendingFlow,
    consumedSelectionFlow,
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
    verifySignup: (flowId, proof) => authMutation(
      proof.otp !== undefined ? '/api/auth/signup/verify' : '/api/auth/email/verify',
      { flowId, ...proof },
    ),
    attachPhone: (flowId, phone) => authMutation('/api/auth/signup/phone', { flowId, phone: identityPayload(phone).phone }),
    completeSignup,
    submitConsents,
    oauthCallback: (flowId, code) => authMutation('/api/auth/providers/callback', { flowId, code }),
    selectAccount: (flowId, accountId) => authMutation('/api/auth/account/select', { flowId, accountId, operationId: crypto.randomUUID() }),
    createRoleFromSelection: input => authMutation('/api/auth/account/select/create-role', input),
    switchAccount: (accountId, password) => authMutation('/api/auth/account/switch', {
      accountId,
      ...(password ? { password } : {}),
      operationId: crypto.randomUUID(),
    }),
    createAccount: input => authMutation('/api/auth/accounts', { ...input, operationId: crypto.randomUUID() }),
    readFlow,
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
  }), [user, loading, error, pendingFlow, consumedSelectionFlow, accounts, loadUser, readFlow, completeSignup, submitConsents]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}
