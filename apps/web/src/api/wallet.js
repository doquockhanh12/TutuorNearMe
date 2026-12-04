import { apiClient } from './client.js';
import { tutorPages } from './tutor.js';

export const fetchWallet = () => apiClient('/api/wallet/me');
export const fetchWalletTransactions = (params = {}) => tutorPages('/api/wallet/me/transactions', params);
export const fetchWalletTransaction = id => apiClient(`/api/wallet/me/transactions/${encodeURIComponent(id)}`);
export const fetchWalletEarnings = (params = {}) => tutorPages('/api/wallet/me/earnings', params);
export const fetchWalletEscrows = (params = {}) => tutorPages('/api/wallet/me/escrows', params);
