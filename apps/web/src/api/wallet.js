import { apiClient } from './client.js';
import { tutorPages } from './tutor.js';
export const fetchWallet = () => apiClient('/api/wallet/me');
export const fetchWalletTransactions = () => tutorPages('/api/wallet/me/transactions');
