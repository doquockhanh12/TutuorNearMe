import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { DOMAIN_STORAGE_KEY } from '../shared/webSsotBridge.js';
import { buildRealLegacyDomainSnapshot } from './legacySnapshot.js';

export const AUTH_STORAGE_KEY = 'tutornearme.mobile.demo-auth.v1';
export const THEME_STORAGE_KEY = 'tnm.theme';
const STORAGE_FILE = `${FileSystem.documentDirectory || ''}tnm_mobile_ssot_store_v1.json`;

/**
 * Synchronous storage adapter:
 * - On Web (Expo Web /browser QA): uses window.localStorage directly so Clean & Legacy Snapshot QA work identically to Web.
 * - On Android / iOS: keeps an in-memory map backed by Expo FileSystem JSON persistence.
 */
export function createMobileStorageAdapter(initialMap = {}) {
  const isWebLs =
    Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    typeof window.localStorage !== 'undefined';

  const memory = { ...initialMap };
  if (isWebLs) {
    Object.entries(initialMap).forEach(([k, v]) => {
      try {
        window.localStorage.setItem(k, String(v));
      } catch {
        // Ignore quota errors
      }
    });
  }

  let writeQueue = Promise.resolve();

  const flush = () => {
    if (isWebLs || !FileSystem.documentDirectory) return Promise.resolve();
    const payload = JSON.stringify(memory);
    writeQueue = writeQueue
      .then(() => FileSystem.writeAsStringAsync(STORAGE_FILE, payload))
      .catch(() => {});
    return writeQueue;
  };

  return {
    getItem(key) {
      if (isWebLs) {
        try {
          return window.localStorage.getItem(key);
        } catch {
          return Object.prototype.hasOwnProperty.call(memory, key) ? memory[key] : null;
        }
      }
      return Object.prototype.hasOwnProperty.call(memory, key) ? memory[key] : null;
    },
    setItem(key, value) {
      const str = String(value);
      memory[key] = str;
      if (isWebLs) {
        try {
          window.localStorage.setItem(key, str);
        } catch {
          // Ignore quota errors
        }
        return;
      }
      flush();
    },
    removeItem(key) {
      delete memory[key];
      if (isWebLs) {
        try {
          window.localStorage.removeItem(key);
        } catch {
          // Ignore storage errors
        }
        return;
      }
      flush();
    },
    async hydrateFromDisk() {
      if (isWebLs) return this.snapshot();
      if (!FileSystem.documentDirectory) return memory;
      try {
        const info = await FileSystem.getInfoAsync(STORAGE_FILE);
        if (!info.exists) return memory;
        const raw = await FileSystem.readAsStringAsync(STORAGE_FILE);
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          Object.assign(memory, parsed);
        }
      } catch {
        // Fallback to fresh SSOT state on unreadable cache
      }
      return memory;
    },
    async clearAll() {
      Object.keys(memory).forEach((k) => delete memory[k]);
      if (isWebLs) {
        try {
          window.localStorage.removeItem(AUTH_STORAGE_KEY);
          window.localStorage.removeItem(DOMAIN_STORAGE_KEY);
          window.localStorage.removeItem(THEME_STORAGE_KEY);
        } catch {
          // Ignore storage errors
        }
        return;
      }
      if (FileSystem.documentDirectory) {
        try {
          await FileSystem.deleteAsync(STORAGE_FILE, { idempotent: true });
        } catch {
          // Ignore delete errors
        }
      }
    },
    snapshot() {
      if (isWebLs) {
        try {
          return {
            [AUTH_STORAGE_KEY]: window.localStorage.getItem(AUTH_STORAGE_KEY),
            [DOMAIN_STORAGE_KEY]: window.localStorage.getItem(DOMAIN_STORAGE_KEY),
            [THEME_STORAGE_KEY]: window.localStorage.getItem(THEME_STORAGE_KEY),
          };
        } catch {
          return { ...memory };
        }
      }
      return { ...memory };
    },
  };
}

export { buildRealLegacyDomainSnapshot, DOMAIN_STORAGE_KEY };
