import * as FileSystem from 'expo-file-system/legacy';
import { DOMAIN_STORAGE_KEY } from '../shared/webSsotBridge.js';
import { buildRealLegacyDomainSnapshot } from './legacySnapshot.js';

export const AUTH_STORAGE_KEY = 'tutornearme.mobile.demo-auth.v1';
const STORAGE_FILE = `${FileSystem.documentDirectory || ''}tnm_mobile_ssot_store_v1.json`;

/**
 * In-memory synchronous shim backed by Expo FileSystem JSON persistence.
 * Keeps `restoreDemoState(storage)` 100% compatible without extra native SQLite/AsyncStorage deps.
 */
export function createMobileStorageAdapter(initialMap = {}) {
  const memory = { ...initialMap };
  let writeQueue = Promise.resolve();

  const flush = () => {
    if (!FileSystem.documentDirectory) return Promise.resolve();
    const payload = JSON.stringify(memory);
    writeQueue = writeQueue
      .then(() => FileSystem.writeAsStringAsync(STORAGE_FILE, payload))
      .catch(() => {});
    return writeQueue;
  };

  return {
    getItem(key) {
      return Object.prototype.hasOwnProperty.call(memory, key) ? memory[key] : null;
    },
    setItem(key, value) {
      memory[key] = String(value);
      flush();
    },
    removeItem(key) {
      delete memory[key];
      flush();
    },
    async hydrateFromDisk() {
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
      if (FileSystem.documentDirectory) {
        try {
          await FileSystem.deleteAsync(STORAGE_FILE, { idempotent: true });
        } catch {
          // Ignore delete errors
        }
      }
    },
    snapshot() {
      return { ...memory };
    },
  };
}

export { buildRealLegacyDomainSnapshot, DOMAIN_STORAGE_KEY };
