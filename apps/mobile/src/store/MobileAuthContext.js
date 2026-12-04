import React, { createContext, useContext, useMemo, useState } from 'react';
import {
  demoReferenceData,
  isAdultAtVietnamDate,
  normalizeSessionMinutes,
} from '../shared/webSsotBridge.js';
import { AUTH_STORAGE_KEY } from './mobileStorage.js';

export const INVALID_CREDENTIALS_ERROR =
  'Thông tin đăng nhập chưa chính xác. Vui lòng kiểm tra lại tài khoản và mật khẩu.';
export const SUSPENDED_ACCOUNT_ERROR =
  'Tài khoản của bạn đang bị tạm khóa bởi Quản trị viên. Bạn có thể gửi kháng cáo để được xem xét.';
export const ADMIN_OUT_OF_SCOPE_ERROR =
  'Tài khoản quản trị chỉ sử dụng trên cổng Web Quản trị, không nằm trong phạm vi ứng dụng di động.';

const DEMO_USERS = demoReferenceData.accounts || [];
const PROVIDER_PAYLOADS = demoReferenceData.providerPayloads || {};

function identityKey(value) {
  return String(value || '').trim().toLowerCase();
}

function normalizePhone(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.startsWith('84') ? `0${digits.slice(2)}` : digits;
}

function normalizeAccount(account) {
  if (!account) return null;
  if (account.role === 'tutor') {
    return { ...account, duration: String(normalizeSessionMinutes(account.duration)) };
  }
  return account;
}

const AuthContext = createContext(null);

export function MobileAuthProvider({ storage, domainUsers = [], children }) {
  const [state, setState] = useState(() => {
    try {
      const raw = storage?.getItem(AUTH_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          user: normalizeAccount(parsed?.user),
          accounts: Array.isArray(parsed?.accounts) ? parsed.accounts.map(normalizeAccount) : [],
        };
      }
    } catch {
      // Fallback to unauthenticated state
    }
    return { user: null, accounts: [] };
  });

  const persist = (next) => {
    setState(next);
    try {
      storage?.setItem(AUTH_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage failures
    }
  };

  const allAccounts = () => {
    const customAccounts = state.accounts || [];
    const base = [
      ...DEMO_USERS.filter((seed) => !customAccounts.some((acc) => acc.id === seed.id)),
      ...customAccounts,
    ];
    if (!Array.isArray(domainUsers) || !domainUsers.length) return base;
    const domainMap = new Map();
    domainUsers.forEach((u) => {
      if (u.id) domainMap.set(u.id, u);
      if (u.username) domainMap.set(u.username, u);
    });
    return base.map((acc) => {
      const match = domainMap.get(acc.id) || (acc.username ? domainMap.get(acc.username) : null);
      return match ? { ...acc, status: match.status || acc.status } : acc;
    });
  };

  const login = (identity, password) => {
    const key = identityKey(identity);
    const phoneKey = normalizePhone(identity);
    const user = allAccounts().find((item) =>
      [item.username, item.email].some((v) => identityKey(v) === key) ||
      (phoneKey && normalizePhone(item.phone) === phoneKey),
    );
    if (!user || user.password !== password) {
      return { error: INVALID_CREDENTIALS_ERROR };
    }
    if (['admin', 'super_admin'].includes(user.role)) {
      return { error: ADMIN_OUT_OF_SCOPE_ERROR };
    }
    if (user.status === 'suspended') {
      return { error: SUSPENDED_ACCOUNT_ERROR, suspendedAccount: user };
    }
    const normalized = normalizeAccount(user);
    persist({ ...state, user: normalized });
    return { user: normalized };
  };

  const quickDemoLogin = (accountIdOrUsername) => {
    const user = allAccounts().find(
      (item) => item.id === accountIdOrUsername || item.username === accountIdOrUsername,
    );
    if (!user) return { error: 'Không tìm thấy tài khoản demo.' };
    if (['admin', 'super_admin'].includes(user.role)) {
      return { error: ADMIN_OUT_OF_SCOPE_ERROR };
    }
    if (user.status === 'suspended') {
      const appealUser = normalizeAccount({ ...user, appealOnly: true });
      persist({ ...state, user: appealUser });
      return { user: appealUser, appealOnly: true };
    }
    const normalized = normalizeAccount(user);
    persist({ ...state, user: normalized });
    return { user: normalized };
  };

  const loginForAppeal = (identity, password) => {
    const key = identityKey(identity);
    const phoneKey = normalizePhone(identity);
    const account = allAccounts().find(
      (item) =>
        [item.username, item.email].some((v) => identityKey(v) === key) ||
        (phoneKey && normalizePhone(item.phone) === phoneKey),
    );
    if (!account || account.password !== password || !['learner', 'tutor'].includes(account.role)) {
      return { error: 'Thông tin tài khoản học viên hoặc gia sư chưa chính xác.' };
    }
    const appealUser = normalizeAccount({ ...account, appealOnly: true });
    persist({ ...state, user: appealUser });
    return { user: appealUser };
  };

  const register = (role, values) => {
    if (!['learner', 'tutor'].includes(role)) {
      return { error: 'Ứng dụng di động hỗ trợ đăng ký tài khoản Học viên / Phụ huynh và Gia sư.' };
    }
    if (values.birthDate && !isAdultAtVietnamDate(values.birthDate)) {
      return {
        error:
          'Chủ tài khoản giao kết bắt buộc từ đủ 18 tuổi theo ngày sinh xác minh.',
      };
    }
    const usernameKey = identityKey(values.username);
    const emailKey = identityKey(values.email);
    const phoneKey = normalizePhone(values.phone);
    const exists = allAccounts().some(
      (acc) =>
        identityKey(acc.username) === usernameKey ||
        identityKey(acc.email) === emailKey ||
        (phoneKey && normalizePhone(acc.phone) === phoneKey),
    );
    if (exists) {
      return { error: 'Tên đăng nhập, email hoặc số điện thoại này đã tồn tại.' };
    }
    const user = normalizeAccount({
      id: `demo-${Date.now()}`,
      role,
      ...values,
      ...(role === 'tutor' ? { duration: String(normalizeSessionMinutes(values.duration || 45)) } : {}),
      status: 'active',
      verified: {
        email: Boolean(values.emailVerified),
        phone: Boolean(values.phoneVerified),
      },
      ...(values.occupationProfile ? { occupationProfile: values.occupationProfile } : {}),
      ...(values.studentProfile ? { studentProfile: values.studentProfile } : {}),
      ...(values.legalConsents ? { legalConsents: values.legalConsents } : {}),
    });
    const accounts = [...(state.accounts || []).filter((a) => a.id !== user.id), user];
    persist({ accounts, user });
    return { user };
  };

  const loginProvider = (provider, phone) => {
    const account = allAccounts().find((item) =>
      provider === 'phone'
        ? normalizePhone(item.phone) === normalizePhone(phone)
        : item.linkedProviders?.includes(provider),
    );
    if (account) {
      if (['admin', 'super_admin'].includes(account.role)) {
        return { error: ADMIN_OUT_OF_SCOPE_ERROR };
      }
      if (account.status === 'suspended') {
        return { error: SUSPENDED_ACCOUNT_ERROR, suspendedAccount: account };
      }
      const normalized = normalizeAccount(account);
      persist({ ...state, user: normalized });
      return { user: normalized };
    }
    return { registration: true, provider, payload: PROVIDER_PAYLOADS[provider] || null };
  };

  const changePassword = (currentPassword, nextPassword) => {
    if (!state.user) return { error: 'Bạn cần đăng nhập để đổi mật khẩu.' };
    if (state.user.password && state.user.password !== currentPassword) {
      return { error: 'Mật khẩu hiện tại chưa chính xác.' };
    }
    if (!nextPassword || String(nextPassword).length < 8) {
      return { error: 'Mật khẩu mới cần tối thiểu 8 ký tự.' };
    }
    const updated = normalizeAccount({ ...state.user, password: nextPassword });
    const accounts = [...(state.accounts || []).filter((acc) => acc.id !== updated.id), updated];
    persist({ ...state, user: updated, accounts });
    return { ok: true, user: updated };
  };

  const updateProfile = (changes = {}) => {
    if (!state.user) return { error: 'Bạn cần đăng nhập để cập nhật hồ sơ.' };
    const allowed = ['fullName', 'email', 'phone', 'accountType', 'address', 'university', 'birthDate'];
    const fields = Object.fromEntries(
      allowed.filter((k) => k in changes).map((k) => [k, String(changes[k] ?? '').trim()]),
    );
    const structuredFields = {};
    if (changes.occupationProfile && typeof changes.occupationProfile === 'object') {
      structuredFields.occupationProfile = changes.occupationProfile;
    }
    if (changes.studentProfile && typeof changes.studentProfile === 'object') {
      structuredFields.studentProfile = changes.studentProfile;
    }
    if (changes.legalConsents && typeof changes.legalConsents === 'object') {
      structuredFields.legalConsents = changes.legalConsents;
    }
    if ('phone' in fields) {
      const localDigits = normalizePhone(fields.phone);
      if (!/^0\d{9,10}$/.test(localDigits)) {
        return { error: 'Số điện thoại cần bắt đầu bằng 0 và có 10–11 chữ số.' };
      }
      fields.phone = localDigits;
    }
    if ('fullName' in fields && !fields.fullName) return { error: 'Vui lòng nhập họ và tên.' };
    if ('email' in fields && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email)) {
      return { error: 'Email chưa đúng định dạng.' };
    }
    if ('accountType' in fields && !['learner', 'parent'].includes(fields.accountType)) {
      return { error: 'Vui lòng chọn vai trò Người học hoặc Phụ huynh.' };
    }
    if ('address' in fields && !fields.address) {
      return { error: 'Vui lòng nhập địa chỉ mặc định.' };
    }
    const duplicate = allAccounts().some(
      (acc) =>
        acc.id !== state.user.id &&
        ((fields.email && identityKey(acc.email) === identityKey(fields.email)) ||
          (fields.phone && normalizePhone(acc.phone) === fields.phone)),
    );
    if (duplicate) {
      return { error: 'Email hoặc số điện thoại đã được dùng bởi tài khoản khác.' };
    }

    const nextVerified = { ...(state.user.verified || {}) };
    if ('email' in fields && identityKey(fields.email) !== identityKey(state.user.email)) {
      nextVerified.email = Boolean(changes.emailVerified);
    } else if ('emailVerified' in changes) {
      nextVerified.email = Boolean(changes.emailVerified);
    }
    if ('phone' in fields && normalizePhone(fields.phone) !== normalizePhone(state.user.phone)) {
      nextVerified.phone = Boolean(changes.phoneVerified);
    } else if ('phoneVerified' in changes) {
      nextVerified.phone = Boolean(changes.phoneVerified);
    }

    const user = normalizeAccount({
      ...state.user,
      ...fields,
      ...structuredFields,
      verified: nextVerified,
    });
    const accounts = [...(state.accounts || []).filter((acc) => acc.id !== user.id), user];
    persist({ ...state, user, accounts });
    return { user };
  };

  const logout = () => persist({ ...state, user: null });

  const value = useMemo(
    () => ({
      user: state.user,
      authenticated: Boolean(state.user),
      allDemoAccounts: DEMO_USERS.filter((a) => ['learner', 'tutor'].includes(a.role)),
      login,
      quickDemoLogin,
      loginForAppeal,
      loginProvider,
      changePassword,
      register,
      updateProfile,
      logout,
    }),
    [state],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useMobileAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useMobileAuth must be used inside MobileAuthProvider');
  return ctx;
}
