import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowed, firebaseConfig, publicScreen, savePreference, subscribe } from '../src/features/analytics/measurement.js';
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

test('one manual view has no URL, title from the DOM, referrer, user data or ad consent', async t => {
  const frame = browser(t);
  savePreference(true);
  const sdk = {
    isSupported: async () => true, setConsent: t.mock.fn(), initializeAnalytics: t.mock.fn(() => 'instance'),
    logEvent: t.mock.fn(), setAnalyticsCollectionEnabled: t.mock.fn(),
  };
  await recordView(frame, async () => [{ initializeApp: config => config }, sdk]);
  assert.equal(sdk.setConsent.mock.calls[0].arguments[0].ad_storage, 'denied');
  const { config } = sdk.initializeAnalytics.mock.calls[0].arguments[1];
  assert.equal(config.send_page_view, false);
  assert.equal(config.allow_google_signals, false);
  assert.equal(sdk.logEvent.mock.callCount(), 1);
  assert.deepEqual(sdk.logEvent.mock.calls[0].arguments, ['instance', 'page_view', {
    page_title: 'home', page_location: '', page_referrer: '',
  }]);
  window.dispatchEvent(new Event('pagehide'));
  assert.deepEqual(sdk.setAnalyticsCollectionEnabled.mock.calls[0].arguments, ['instance', false]);
});
