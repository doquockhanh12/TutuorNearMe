import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowed, firebaseConfig, publicPage, publicScreen, savePreference, subscribe } from '../src/features/analytics/measurement.js';
import { recordView } from '../src/features/analytics/firebase-frame.js';

const env = {
  PROD: true, MODE: 'production', VITE_DATA_MODE: 'API',
  VITE_FIREBASE_API_KEY: 'public-key', VITE_FIREBASE_PROJECT_ID: 'project',
  VITE_FIREBASE_APP_ID: '1:123:web:abc', VITE_FIREBASE_MEASUREMENT_ID: 'G-ABC123',
};

test('only production API builds with a complete public Firebase config qualify', () => {
  assert.deepEqual(firebaseConfig(env), {
    apiKey: 'public-key', projectId: 'project', appId: '1:123:web:abc', measurementId: 'G-ABC123',
  });
  for (const key of Object.keys(env)) assert.equal(firebaseConfig({ ...env, [key]: '' }), null);
  for (const change of [{ MODE: 'staging' }, { VITE_DATA_MODE: 'DEMO' }, { VITE_FIREBASE_MEASUREMENT_ID: 'unset' }]) {
    assert.equal(firebaseConfig({ ...env, ...change }), null);
  }
});

test('only fixed public screens without queries or fragments can be measured', () => {
  for (const path of ['/', '/learner', '/tutor', '/help']) {
    assert.ok(publicScreen({ pathname: path }));
    assert.equal(publicScreen({ pathname: path, search: '?token=private' }), null);
    assert.equal(publicScreen({ pathname: path, hash: '#private' }), null);
  }
  for (const pathname of ['/login', '/auth/callback', '/auth/onboarding', '/policies', '/learner/classes/1',
    '/learner/wallet', '/learner/my-classes', '/tutor/profile', '/tutor/income', '/requests', '/admin', '/other']) {
    assert.equal(publicScreen({ pathname }), null);
  }
});

function browser(t) {
  const data = new Map();
  globalThis.window = Object.assign(new EventTarget(), {
    location: { origin: 'https://example.org', pathname: '/analytics-frame.html' },
    localStorage: { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) },
  });
  t.after(() => { delete globalThis.window; });
  return { isConnected: true, dataset: { screen: 'home', firebase: JSON.stringify(firebaseConfig(env)) } };
}

test('no SDK load without consent and withdrawal during loading cancels measurement', async t => {
  const frame = browser(t);
  const notify = t.mock.fn();
  const dispose = subscribe(notify);
  const load = t.mock.fn(async () => { savePreference(false); return [{}, {}]; });
  assert.equal(allowed(), false);
  await recordView(frame, load);
  assert.equal(load.mock.callCount(), 0);
  assert.equal(window.dataLayer, undefined);
  savePreference(true);
  await recordView(frame, load);
  assert.equal(load.mock.callCount(), 1);
  assert.equal(notify.mock.callCount(), 2);
  dispose();
  window.localStorage.getItem = () => { throw new Error('blocked'); };
  assert.equal(allowed(), false);
});

test('unsupported contexts and navigation away during SDK checks cancel initialization', async t => {
  const frame = browser(t);
  savePreference(true);
  await recordView(frame, async () => [{}, { isSupported: async () => false }]);
  await recordView(frame, async () => [{}, { isSupported: async () => { frame.isConnected = false; return true; } }]);
});

test('only a fixed public path can appear in the page location', () => {
  for (const pathname of ['/', '/learner', '/tutor', '/help']) {
    const label = publicScreen({ pathname });
    const page = publicPage(label, 'https://example.org');
    assert.equal(page.page_location, 'https://example.org' + pathname);
    assert.equal(page.page_referrer, '');
  }
  for (const label of ['constructor', 'toString', 'home?secret', '../login', 'https://bad.example/', undefined]) {
    assert.equal(publicPage(label, 'https://example.org'), null);
  }
});

test('an invalid screen cannot start the SDK even with consent', async t => {
  const frame = browser(t);
  savePreference(true);
  frame.dataset.screen = 'profile';
  const load = t.mock.fn();
  await recordView(frame, load);
  assert.equal(load.mock.callCount(), 0);
});

test('one manual view uses a public path without DOM title, referrer, user data or ad consent', async t => {
  const frame = browser(t);
  savePreference(true);
  const sdk = {
    isSupported: async () => true, setConsent: t.mock.fn(), initializeAnalytics: t.mock.fn(() => {
      const [consent, defaults] = window.dataLayer;
      assert.deepEqual(Array.from(consent).slice(0, 2), ['consent', 'default']);
      assert.equal(consent[2].ad_storage, 'denied');
      assert.equal(defaults[0], 'set');
      assert.equal(defaults[1].send_page_view, false);
      assert.equal(defaults[1].page_location, 'https://example.org/');
      return 'instance';
    }),
    logEvent: t.mock.fn(), setAnalyticsCollectionEnabled: t.mock.fn(),
  };
  await recordView(frame, async () => [{ initializeApp: config => config }, sdk]);
  assert.equal(sdk.setConsent.mock.calls[0].arguments[0].ad_storage, 'denied');
  const { config } = sdk.initializeAnalytics.mock.calls[0].arguments[1];
  assert.equal(config.send_page_view, false);
  assert.equal(config.allow_google_signals, false);
  assert.equal(sdk.logEvent.mock.callCount(), 1);
  assert.deepEqual(sdk.logEvent.mock.calls[0].arguments, ['instance', 'page_view', {
    page_title: 'home', page_location: 'https://example.org/', page_referrer: '',
  }]);
  window.dispatchEvent(new Event('pagehide'));
  assert.deepEqual(sdk.setAnalyticsCollectionEnabled.mock.calls[0].arguments, ['instance', false]);
});
