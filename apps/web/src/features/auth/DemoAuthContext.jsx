import { demoReferenceData } from '../../data/demoReferenceData.js';
import { createContext, useContext, useMemo, useRef, useState } from 'react';
import { identityKey, normalizePhone } from './authUtils.js';
import { normalizeSessionMinutes } from '../../data/tutorSchedule.js';
import { isApiMode } from '../../api/mode.js';
import ApiAuthProvider from './ApiAuthProvider.jsx';

const STORAGE_KEY = 'tutornearme.demo-auth.v1';
const DOMAIN_STORAGE_KEY = 'tnm.demo.domain.v1';
export const SUSPENDED_ACCOUNT_ERROR = 'Tài khoản của bạn đã bị tạm khóa bởi Quản trị viên. Vui lòng liên hệ hỗ trợ.';
export const INVALID_CREDENTIALS_ERROR = 'Thông tin đăng nhập chưa chính xác. Tài khoản demo: minhanh / demo1234, giabao / demo1234, admin / demo1234, superadmin / demo1234.';
const DEMO_USERS = demoReferenceData.accounts;
export const MOCK_PROVIDER_PAYLOADS = demoReferenceData.providerPayloads;

function restore() {
  const normalize = (account) => account?.role === 'tutor' ? { ...account, duration: String(normalizeSessionMinutes(account.duration)) } : account;
  try { const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || sessionStorage.getItem(STORAGE_KEY)) || { user: null, accounts: [] }; return { ...saved, user: normalize(saved.user), accounts: (saved.accounts || []).map(normalize) }; }
  catch { return { user: null, accounts: [] }; }
}

const AuthContext = createContext(null);
export function DemoAuthProvider({ children }) {
  return isApiMode() ? <ApiAuthProvider context={AuthContext}>{children}</ApiAuthProvider> : <PrototypeAuthProvider>{children}</PrototypeAuthProvider>;
}
function PrototypeAuthProvider({ children }) {
  const [state, setState] = useState(restore);
  const checkWindowRef = useRef([]);
  const persist = (next, remember = true) => { setState(next); try { const target = remember ? localStorage : sessionStorage; const other = remember ? sessionStorage : localStorage; target.setItem(STORAGE_KEY, JSON.stringify(next)); other.removeItem(STORAGE_KEY); } catch { /* storage may be unavailable */ } };
  const allAccounts = () => {
    const baseAccounts = [
      ...DEMO_USERS.filter((seed) => !(state.accounts || []).some((account) => account.id === seed.id)),
      ...(state.accounts || [])
    ];
    try {
      const raw = localStorage.getItem(DOMAIN_STORAGE_KEY);
      if (raw) {
        const domain = JSON.parse(raw);
        if (Array.isArray(domain?.users)) {
          const domainUserMap = new Map();
          domain.users.forEach((u) => {
            if (u.id) domainUserMap.set(u.id, u);
            if (u.username) domainUserMap.set(u.username, u);
          });
          const baseIds = new Set(baseAccounts.map((a) => a.id));
          const mergedBase = baseAccounts.map((acc) => {
            const domainUser = domainUserMap.get(acc.id) || (acc.username ? domainUserMap.get(acc.username) : null);
            return domainUser ? { ...acc, status: domainUser.status || acc.status } : acc;
          });
          const extraDomainUsers = domain.users.filter((u) => !baseIds.has(u.id));
          return [...mergedBase, ...extraDomainUsers];
        }
      }
    } catch { /* storage may be unavailable */ }
    return baseAccounts;
  };
  const updateProfile = (changes) => {
    if (!state.user) return { error: 'Bạn cần đăng nhập để cập nhật hồ sơ.' };
    const allowed = ['fullName', 'email', 'phone', 'accountType', 'address', 'university'];
    const fields = Object.fromEntries(allowed.filter((key) => key in changes).map((key) => [key, String(changes[key]).trim()]));
    const structuredFields = {};
    if ('occupationProfile' in changes && changes.occupationProfile && typeof changes.occupationProfile === 'object') {
      structuredFields.occupationProfile = changes.occupationProfile;
    }
    if ('studentProfile' in changes && changes.studentProfile && typeof changes.studentProfile === 'object') {
      structuredFields.studentProfile = changes.studentProfile;
    }
    if ('legalConsents' in changes && changes.legalConsents && typeof changes.legalConsents === 'object') {
      structuredFields.legalConsents = changes.legalConsents;
    }
    if ('phone' in fields) {
      const rawPhone = fields.phone;
      const digits = rawPhone.replace(/\D/g, '');
      const localDigits = digits.startsWith('84') ? `0${digits.slice(2)}` : digits;
      if (!/^[+\d\s().-]+$/.test(rawPhone) || !/^0\d{9,10}$/.test(localDigits)) return { error: 'Số điện thoại cần bắt đầu bằng 0 và có 10–11 chữ số (hoặc dùng mã +84).' };
      fields.phone = localDigits;
    }
    if ('fullName' in fields && !fields.fullName) return { error: 'Vui lòng nhập họ và tên.' };
    if ('email' in fields && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email)) return { error: 'Email chưa đúng định dạng.' };
    if ('phone' in fields && !/^0\d{9,10}$/.test(fields.phone)) return { error: 'Số điện thoại cần bắt đầu bằng 0 và có 10–11 chữ số.' };
    if ('accountType' in fields && !['learner', 'parent'].includes(fields.accountType)) return { error: 'Vui lòng chọn người học hoặc phụ huynh.' };
    if ('address' in fields && !fields.address) return { error: 'Vui lòng nhập địa chỉ đang sinh sống.' };
    const duplicate = allAccounts().some((account) => account.id !== state.user.id && ((fields.email && identityKey(account.email) === identityKey(fields.email)) || (fields.phone && normalizePhone(account.phone) === fields.phone)));
    if (duplicate) return { error: 'Email hoặc số điện thoại đã được dùng bởi tài khoản demo khác.' };
    const user = { ...state.user, ...fields, ...structuredFields, verified: { ...state.user.verified } };
    if ('email' in fields && identityKey(fields.email) !== identityKey(state.user.email)) {
      user.verified.email = Boolean(fields.emailVerified);
    } else if ('emailVerified' in fields) {
      user.verified.email = Boolean(fields.emailVerified);
    }
    if ('phone' in fields && normalizePhone(fields.phone) !== normalizePhone(state.user.phone)) {
      user.verified.phone = Boolean(fields.phoneVerified);
    } else if ('phoneVerified' in fields) {
      user.verified.phone = Boolean(fields.phoneVerified);
    }
    let remember = true;
    try { remember = Boolean(localStorage.getItem(STORAGE_KEY)); } catch { /* storage unavailable */ }
    persist({ ...state, user, accounts: [...(state.accounts || []).filter((account) => account.id !== user.id), user] }, remember);
    return { user };
  };
  const login = (identity, password, remember = true) => {
    const key = identityKey(identity);
    const user = allAccounts().find((item) => [item.username, item.email, item.phone].some((v) => identityKey(v) === key));
    if (!user || user.password !== password) return { error: INVALID_CREDENTIALS_ERROR };
    if (user.status === 'suspended') return { error: SUSPENDED_ACCOUNT_ERROR };
    persist({ ...state, user }, remember); return { user };
  };
  const loginProvider = (provider, phone, remember = true) => {
    const account = allAccounts().find((item) => provider === 'phone' ? normalizePhone(item.phone) === normalizePhone(phone) : item.linkedProviders?.includes(provider));
    if (account) {
      if (account.status === 'suspended') return { error: SUSPENDED_ACCOUNT_ERROR };
      persist({ ...state, user: account }, remember); return { user: account };
    }
    return { registration: true, provider, payload: MOCK_PROVIDER_PAYLOADS[provider] };
  };
  // Restricted frontend session; suspended users may appeal without unlocking product routes.
  const loginForAppeal = (identity, password) => {
    const key = identityKey(identity);
    const account = allAccounts().find(item => [item.username, item.email, item.phone].some(v => identityKey(v) === key));
    if (!account || account.password !== password || !['learner', 'tutor'].includes(account.role)) return { error: 'Thông tin tài khoản chưa chính xác.' };
    const user = { ...account, appealOnly: true };
    persist({ ...state, user }, false);
    return { user };
  };
  const register = (role, values, provider) => {
    const key = identityKey(values.username);
    if (allAccounts().some((account) => identityKey(account.username) === key || identityKey(account.email) === identityKey(values.email) || (values.phone && normalizePhone(account.phone) === normalizePhone(values.phone)))) return { error: 'Username, email hoặc số điện thoại này đã có trong dữ liệu demo.' };
    const user = { id: `demo-${Date.now()}`, role, ...values, ...(role === 'tutor' ? { duration: String(normalizeSessionMinutes(values.duration)) } : {}), password: values.password, linkedProviders: provider ? [provider] : [], identityVerificationStatus: 'unverified', verified: { email: Boolean(values.emailVerified), phone: Boolean(values.phoneVerified), identity: false } };
    const accounts = [...(state.accounts || []), user]; persist({ accounts, user }); return { user };
  };
  const resetPassword = (identity, newPassword) => {
    const key = identityKey(identity);
    const phoneKey = normalizePhone(identity);
    const target = allAccounts().find((item) =>
      [item.username, item.email, item.phone].some((v) => identityKey(v) === key)
      || (phoneKey.length >= 10 && normalizePhone(item.phone) === phoneKey)
    );
    if (!target) return { error: 'Không tìm thấy tài khoản phù hợp trong hệ thống.' };
    if (target.status === 'suspended') return { error: SUSPENDED_ACCOUNT_ERROR };
    const updated = { ...target, password: newPassword };
    const nextAccounts = allAccounts().map((account) => (account.id === target.id ? updated : account));
    const nextUser = state.user?.id === target.id ? updated : state.user;
    let remember = true;
    try { remember = Boolean(localStorage.getItem(STORAGE_KEY)); } catch { /* storage unavailable */ }
    persist({ ...state, user: nextUser, accounts: nextAccounts }, remember);
    return { ok: true, account: updated };
  };
  const isSameUid = (a, b) => {
    if (!a || !b) return false;
    if (a.uid && b.uid) return a.uid === b.uid;
    if (a.id === b.id) return true;
    const emailMatch = a.email && b.email && identityKey(a.email) === identityKey(b.email);
    const phoneA = normalizePhone(a.phone);
    const phoneB = normalizePhone(b.phone);
    const phoneMatch = phoneA.length >= 10 && phoneA === phoneB;
    return Boolean(emailMatch && phoneMatch);
  };
  const getUidRoles = (account = state.user) => {
    if (!account) return [];
    const byRole = new Map();
    for (const candidate of allAccounts()) {
      if (!['learner', 'tutor'].includes(candidate.role)) continue;
      if (isSameUid(candidate, account)) {
        byRole.set(candidate.role, candidate);
      }
    }
    if (!byRole.has(account.role) && ['learner', 'tutor'].includes(account.role)) {
      byRole.set(account.role, account);
    }
    return [...byRole.values()];
  };
  const selectDemoRole = (role) => {
    const target = getUidRoles(state.user).find((acc) => acc.role === role);
    if (!target) return { error: 'Không tìm thấy hồ sơ cho vai trò đã chọn.' };
    let remember = true;
    try { remember = Boolean(localStorage.getItem(STORAGE_KEY)); } catch { /* storage unavailable */ }
    persist({ ...state, user: target }, remember);
    return { user: target };
  };
  const createSecondaryRole = (targetRole, details = {}) => {
    if (!state.user) return { error: 'Bạn cần xác thực tài khoản trước.' };
    const existing = getUidRoles(state.user).find((acc) => acc.role === targetRole);
    if (existing) return selectDemoRole(targetRole);
    const uid = state.user.uid || state.user.id;
    const sourceWithUid = { ...state.user, uid };
    const newAccount = {
      id: `demo-${targetRole}-${Date.now()}`,
      uid,
      role: targetRole,
      accountType: targetRole === 'tutor' ? 'tutor' : details.learnerVariant === 'guardian' ? 'parent' : 'learner',
      fullName: state.user.fullName,
      birthDate: state.user.birthDate || '1998-05-15',
      username: state.user.username,
      email: state.user.email,
      phone: state.user.phone,
      address: state.user.address || '',
      password: state.user.password,
      linkedProviders: [...(state.user.linkedProviders || [])],
      verified: {
        ...(state.user.verified || {}),
        identity: state.user.identityVerificationStatus === 'verified' || Boolean(state.user.verified?.identity),
      },
      identityVerificationStatus: state.user.identityVerificationStatus || 'unverified',
      identityStatus: state.user.identityStatus || 'verified',
      kycStatus: state.user.kycStatus || 'verified',
      ...(targetRole === 'tutor'
        ? {
            duration: '60',
            occupationProfile: details.occupationProfile || null,
            university: details.university || '',
          }
        : {}),
      legalConsents: details.legalConsents || null,
    };
    let remember = true;
    try { remember = Boolean(localStorage.getItem(STORAGE_KEY)); } catch { /* storage unavailable */ }
    const nextAccounts = [
      ...(state.accounts || []).filter((acc) => acc.id !== sourceWithUid.id && acc.id !== newAccount.id),
      sourceWithUid,
      newAccount,
    ];
    persist({ ...state, user: newAccount, accounts: nextAccounts }, remember);
    return { user: newAccount };
  };
  const checkDuplicateIdentity = (field, value) => {
    const now = Date.now();
    checkWindowRef.current = checkWindowRef.current.filter((ts) => now - ts < 60_000);
    if (checkWindowRef.current.length >= 5) {
      const oldestTs = checkWindowRef.current[0];
      const retryAfterSeconds = Math.max(1, Math.ceil((oldestTs + 60_000 - now) / 1000));
      return { duplicate: false, rateLimited: true, retryAfterSeconds };
    }
    checkWindowRef.current.push(now);
    const accountsList = allAccounts();
    if (field === 'email') {
      const emailKey = identityKey(value);
      return {
        duplicate: Boolean(emailKey && accountsList.some((acc) => identityKey(acc.email) === emailKey)),
        rateLimited: false,
        retryAfterSeconds: 0,
      };
    }
    if (field === 'phone') {
      const phoneKey = normalizePhone(value);
      return {
        duplicate: Boolean(phoneKey.length >= 10 && accountsList.some((acc) => normalizePhone(acc.phone) === phoneKey)),
        rateLimited: false,
        retryAfterSeconds: 0,
      };
    }
    return { duplicate: false, rateLimited: false, retryAfterSeconds: 0 };
  };
  const logout = () => persist({ ...state, user: null });
  const value = useMemo(() => ({ user: state.user, authenticated: Boolean(state.user), login, loginProvider, loginForAppeal, register, resetPassword, logout, updateProfile, checkDuplicateIdentity, getUidRoles, selectDemoRole, createSecondaryRole }), [state, state.user]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export default function useDemoAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useDemoAuth must be used inside DemoAuthProvider');
  return value;
}
