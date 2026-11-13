import * as Crypto from 'expo-crypto';
import { AppState, Linking } from 'react-native';
import { apiRequest } from '../services/apiClient.js';
import { accountSession, registerSessionRefresh } from './accountSession.js';
import { createAccountAuth } from './accountAuthCore.js';

export { authenticationMessage, NATIVE_AUTH_CALLBACK } from './accountAuthCore.js';
export const accountAuth = createAccountAuth({ request: apiRequest, store: accountSession,
  randomUUID: () => Crypto.randomUUID(), openURL: url => Linking.openURL(url),
  supabaseOrigin: process.env.EXPO_PUBLIC_SUPABASE_URL });
registerSessionRefresh(() => accountAuth.refresh());

// Refresh/validate only on foreground resume; no competing SDK refresh loop.
const subscription = AppState.addEventListener('change', state => {
  if (state === 'active') void accountAuth.restore().catch(() => undefined);
});
export function disposeAccountAuthLifecycle() { subscription.remove(); }
