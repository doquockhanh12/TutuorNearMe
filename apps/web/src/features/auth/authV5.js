export function identityPayload(input) {
  const value = String(input || '').trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return { email: value.toLowerCase() };
  const phone = value.replace(/[\s()-]/g, '');
  const normalized = phone.startsWith('0') ? `+84${phone.slice(1)}` : phone;
  if (/^\+[1-9][0-9]{7,14}$/.test(normalized)) return { phone: normalized };
  throw new TypeError('Invalid login identifier');
}

export function loginIdentityPayload(input) {
  const value = String(input || '').trim();
  try { return identityPayload(value); }
  catch (error) {
    if (/^[^\s@]{1,50}$/u.test(value)) return { username: value };
    throw error;
  }
}

export const roleLabel = role => ({
  learner: 'Người học',
  tutor: 'Gia sư',
  admin: 'Quản trị viên',
  super_admin: 'Super Admin',
})[role] || 'Tài khoản';

export function providerRedirectUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) throw new TypeError('Invalid provider redirect');
  return url.toString();
}

export function callbackInput(location) {
  const query = new URLSearchParams(location.search);
  const fragment = new URLSearchParams((location.hash || '').slice(1));
  const duplicate = ['flow', 'code', 'token_hash'].some(key => query.getAll(key).length > 1)
    || ['type', 'access_token'].some(key => fragment.getAll(key).length > 1);
  const recovery = fragment.get('type') === 'recovery' ? fragment.get('access_token') || '' : '';
  const ambiguous = [query.get('code'), query.get('token_hash'), recovery].filter(Boolean).length > 1;
  return {
    flowId: query.get('flow') || '',
    code: query.get('code') || '',
    tokenHash: query.get('token_hash') || '',
    recoveryAccessToken: recovery,
    providerError: query.has('error') || fragment.has('error') || duplicate || ambiguous
      || (fragment.has('access_token') && fragment.get('type') !== 'recovery'),
  };
}
