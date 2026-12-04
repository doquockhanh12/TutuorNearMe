import test from 'node:test';
import assert from 'node:assert/strict';
import {
  THEME_STORAGE_KEY,
  THEME_CHANGE_EVENT,
  normalizeMode,
  readStoredThemeMode,
  resolveTheme,
  applyThemeToDocument,
} from '../src/features/theme/themeUtils.js';

test('theme storage key and change event constants remain stable', () => {
  assert.equal(THEME_STORAGE_KEY, 'tnm.theme');
  assert.equal(THEME_CHANGE_EVENT, 'tnm:theme-change');
});

test('normalizeMode accepts valid modes and defaults invalid input to light', () => {
  assert.equal(normalizeMode('dark'), 'dark');
  assert.equal(normalizeMode('light'), 'light');
  assert.equal(normalizeMode('system'), 'system');
  assert.equal(normalizeMode('sepia'), 'light');
  assert.equal(normalizeMode(null), 'light');
  assert.equal(normalizeMode(undefined), 'light');
});

test('resolveTheme maps light, dark, and system modes deterministically', () => {
  assert.equal(resolveTheme('light', true), 'light');
  assert.equal(resolveTheme('light', false), 'light');
  assert.equal(resolveTheme('dark', true), 'dark');
  assert.equal(resolveTheme('dark', false), 'dark');
  assert.equal(resolveTheme('system', true), 'dark');
  assert.equal(resolveTheme('system', false), 'light');
});

test('readStoredThemeMode reads persisted mode safely from window.localStorage', () => {
  const prevWindow = globalThis.window;
  try {
    globalThis.window = {
      localStorage: {
        getItem: (key) => (key === THEME_STORAGE_KEY ? 'dark' : null),
      },
    };
    assert.equal(readStoredThemeMode(), 'dark');

    globalThis.window = {
      localStorage: {
        getItem: () => 'invalid-mode',
      },
    };
    assert.equal(readStoredThemeMode(), 'light');
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  }
});

test('applyThemeToDocument synchronizes root and body data-theme attributes and colorScheme', () => {
  const prevDocument = globalThis.document;
  try {
    const rootAttrs = {};
    const bodyAttrs = {};
    const doc = {
      documentElement: {
        style: {},
        setAttribute: (k, v) => {
          rootAttrs[k] = v;
        },
      },
      body: {
        setAttribute: (k, v) => {
          bodyAttrs[k] = v;
        },
      },
    };
    globalThis.document = doc;
    applyThemeToDocument('dark');
    assert.equal(rootAttrs['data-theme'], 'dark');
    assert.equal(bodyAttrs['data-theme'], 'dark');
    assert.equal(doc.documentElement.style.colorScheme, 'dark');

    applyThemeToDocument('light');
    assert.equal(rootAttrs['data-theme'], 'light');
    assert.equal(bodyAttrs['data-theme'], 'light');
    assert.equal(doc.documentElement.style.colorScheme, 'light');
  } finally {
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
  }
});
