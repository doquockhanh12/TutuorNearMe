import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiClient, clearApiSession } from '../../api/client.js';
import { authErrorMessage } from './authErrors.js';

export default function ApiAuthProvider({ context: Context, children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const pendingUser = useRef(null), hadSession = useRef(false);
  const loadUser = useCallback(async () => {
    if (pendingUser.current) return pendingUser.current;
    const fetchUser = async () => {
    const me = await apiClient('/api/auth/me');
    if (!me.ok) { setUser(null); return me; }
    const [profile, identity, tutor] = await Promise.all([
      apiClient('/api/users/me/profile'),
      ['learner', 'tutor'].includes(me.data.user.role) ? apiClient('/api/identity/verification/status') : Promise.resolve(null),
      me.data.user.role === 'tutor' ? apiClient('/api/tutors/me/profile') : Promise.resolve(null),
    ]);
    const failed = [profile, identity, tutor].find(result => result && !result.ok);
    if (failed) { setUser(null); return failed; }
    const p = profile.data;
    const next = { id: p.id, role: p.role, status: p.status, email: p.email,
      fullName: p.display_name || p.full_name, username: p.username || p.email, phone: p.phone_e164 || '',
      accountType: p.learner_profiles?.account_type || 'learner', address: p.user_addresses?.find(row => row.id === p.default_address_id)?.address_line || '',
      identityStatus: identity?.data?.status ?? 'not_applicable', identityVerificationStatus: identity?.data?.status ?? 'not_applicable', kycStatus: identity?.data?.status ?? 'not_applicable',
      moderationStatus: tutor?.data?.moderation_status, tutorId: tutor?.data?.id,
      verified: { email: Boolean(p.email_verified_at), phone: Boolean(p.phone_verified_at), identity: identity?.data?.status === 'verified' } };
    hadSession.current = true; setUser(next); return { ok: true, user: next };
    };
    pendingUser.current = fetchUser();
    try { return await pendingUser.current; } finally { pendingUser.current = null; }
  }, []);
  useEffect(() => {
    let active = true;
    loadUser().then(result => { if (active) { if (!result.ok && result.status !== 401) setError(authErrorMessage(result, 'session')); setLoading(false); } });
    const revoked = () => { setUser(null); if (hadSession.current) setError('Phiên đăng nhập đã hết hạn hoặc bị thu hồi.'); hadSession.current = false; };
    window.addEventListener('tnm:unauthorized', revoked);
    return () => { active = false; window.removeEventListener('tnm:unauthorized', revoked); };
  }, [loadUser]);
  const login = async (email, password) => {
    setError('');
    // Finish the initial session probe before a password grant can establish new cookies.
    if (pendingUser.current) await pendingUser.current;
    const result = await apiClient('/api/auth/login', { method: 'POST', body: { email: email.trim(), password } });
    if (!result.ok) return result;
    const loaded = await loadUser();
    return !loaded.ok && loaded.status >= 500 ? { ...loaded, code: 'AUTH_PROFILE_LOAD_UNAVAILABLE' } : loaded;
  };
  const logout = async () => {
    const result = await apiClient('/api/auth/logout', { method: 'POST' });
    if (result.ok || result.status === 401 || result.data?.localRevocation === 'committed') { hadSession.current = false; setUser(null); clearApiSession(); }
    if (!result.ok && result.status !== 401) setError(authErrorMessage(result, 'session'));
    return result;
  };
  const updateProfile = async changes => {
    if (!user) return { ok: false, error: 'Bạn cần đăng nhập.' };
    const body = { ...('fullName' in changes ? { displayName: changes.fullName } : {}),
      ...('address' in changes ? { addressLine: changes.address } : {}),
      ...(user.role === 'learner' && 'accountType' in changes ? { accountType: changes.accountType } : {}) };
    if (('email' in changes && changes.email !== user.email) || ('phone' in changes && changes.phone !== user.phone)) return { ok: false, error: 'Đổi email/số điện thoại cần quy trình xác minh; API hồ sơ không hỗ trợ.' };
    const result = await apiClient(`/api/${user.role === 'tutor' ? 'tutors' : 'learners'}/me/profile`, { method: 'PATCH', body });
    return result.ok ? loadUser() : result;
  };
  const unsupported = () => ({ ok: false, error: 'Tính năng này chưa được hỗ trợ trong môi trường API local.' });
  const forgotPassword = email => apiClient('/api/auth/password/forgot', { method: 'POST', body: { email } });
  const value = useMemo(() => ({ user, authenticated: Boolean(user), loading, error, login, logout, updateProfile,
    refreshUser: loadUser, forgotPassword, register: unsupported, loginProvider: unsupported, loginForAppeal: unsupported }), [user, loading, error, loadUser]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
