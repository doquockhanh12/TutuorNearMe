/**
 * Polyfill `structuredClone` for Hermes / Node test contexts before loading web SSOT domain modules.
 */
function fallbackClone(value, seen = new WeakMap()) {
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Date) return new Date(value.getTime());
  if (value instanceof RegExp) return new RegExp(value.source, value.flags);
  if (seen.has(value)) return seen.get(value);
  if (Array.isArray(value)) {
    const arr = [];
    seen.set(value, arr);
    for (let i = 0; i < value.length; i += 1) {
      arr[i] = fallbackClone(value[i], seen);
    }
    return arr;
  }
  if (value instanceof Map) {
    const map = new Map();
    seen.set(value, map);
    value.forEach((v, k) => map.set(fallbackClone(k, seen), fallbackClone(v, seen)));
    return map;
  }
  if (value instanceof Set) {
    const set = new Set();
    seen.set(value, set);
    value.forEach((v) => set.add(fallbackClone(v, seen)));
    return set;
  }
  const obj = {};
  seen.set(value, obj);
  for (const key of Object.keys(value)) {
    obj[key] = fallbackClone(value[key], seen);
  }
  return obj;
}

if (typeof globalThis.structuredClone !== 'function') {
  globalThis.structuredClone = function structuredClonePolyfill(value) {
    return fallbackClone(value);
  };
}

export const cloneValue = (value) => globalThis.structuredClone(value);
