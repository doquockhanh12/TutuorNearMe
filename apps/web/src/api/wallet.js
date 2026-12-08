import { apiClient } from './client.js';
import { tutorPages } from './tutor.js';

export const fetchWallet = () => apiClient('/api/wallet/me');
export const fetchWalletTransactions = (params = {}) => tutorPages('/api/wallet/me/transactions', params);
export const fetchWalletTransaction = id => apiClient(`/api/wallet/me/transactions/${encodeURIComponent(id)}`);
export function fetchWalletEarnings({ page = 1, limit = 20, from, to } = {}) {
  const query = new URLSearchParams({ page, limit });
  if (from) query.set('from', from);
  if (to) query.set('to', to);
  return apiClient(`/api/wallet/me/earnings?${query}`);
}
export const fetchWalletEscrows = (params = {}) => tutorPages('/api/wallet/me/escrows', params);
