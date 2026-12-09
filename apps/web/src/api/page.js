import { apiClient } from './client.js';
export function financeView(path, search = '') {
  if (!/\/(wallet|income)$/.test(path)) return null;
  const tab = path.startsWith('/tutor/') ? new URLSearchParams(search).get('tab') : null;
  return ['wallet', 'income'].includes(tab) ? tab : path.endsWith('/income') ? 'income' : 'wallet';
}

export async function apiPage(path, params = {}, options) {
  const url = new URL(path, 'http://127.0.0.1');
  if (!url.searchParams.has('page')) url.searchParams.set('page', '1');
  if (!url.searchParams.has('limit')) url.searchParams.set('limit', '20');
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
  }
  const result = await apiClient(`${url.pathname}${url.search}`, options);
  if (!result.ok) return result;
  const { data, meta, summary } = result.data ?? {};
  if (!Array.isArray(data)) {
    return { ok: false, status: 502, code: 'INVALID_RESPONSE', error: 'Phản hồi danh sách từ API không hợp lệ.' };
  }
  return { ...result, data, meta, summary };
}

export function currentWeek() {
  const from = new Date(); from.setHours(0, 0, 0, 0); from.setDate(from.getDate() - (from.getDay() + 6) % 7);
  const to = new Date(from); to.setDate(to.getDate() + 7);
  return { from: from.toISOString(), to: to.toISOString(), order: 'asc' };
}
