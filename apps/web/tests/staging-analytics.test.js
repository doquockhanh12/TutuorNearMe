import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stagingEventConfig, savePreference } from '../src/features/analytics/measurement.js';
import { listenForStagingEvents } from '../src/features/analytics/firebase-frame.js';
import { isStagingEventName, stagingEventMessage, trackStagingEvent } from '../src/features/analytics/staging-events.js';

const origin = 'https://tutuor-near-me-git-staging-dquockhanh2006-9516.vercel.app';
const env = {
  PROD: true, MODE: 'production', VITE_DATA_MODE: 'API',
  VITE_FIREBASE_PROJECT_ID: 'tutornearme-staging', VITE_FIREBASE_MEASUREMENT_ID: 'G-H8D5GV16TZ',
  VITE_FIREBASE_API_KEY: 'test-key', VITE_FIREBASE_APP_ID: '1:123:web:abc',
};

test('workflow analytics requires the Staging origin, Firebase project and GA4 stream', () => {
  assert.equal(stagingEventConfig(env, origin)?.measurementId, 'G-H8D5GV16TZ');
  for (const domain of ['https://tutuor-near-me.vercel.app', 'http://localhost:5173', origin + '.example.net']) {
    assert.equal(stagingEventConfig(env, domain), null);
  }
  for (const change of [{ PROD: false }, { MODE: 'demo' }, { VITE_DATA_MODE: 'DEMO' },
    { VITE_FIREBASE_PROJECT_ID: 'tutornearme-88cf0' }, { VITE_FIREBASE_MEASUREMENT_ID: 'G-DJZWVTTQ3B' }]) {
    assert.equal(stagingEventConfig({ ...env, ...change }, origin), null);
  }
});

function browser(t) {
  const memory = new Map();
  const parent = {};
  globalThis.window = Object.assign(new EventTarget(), {
    location: { origin, pathname: '/analytics-frame.html' },
    localStorage: { getItem: key => memory.get(key), setItem: (key, value) => memory.set(key, value),
      removeItem: key => memory.delete(key) },
    parent,
  });
  t.after(() => { delete globalThis.window; });
  const frame = { isConnected: true };
  const publish = (name, props = {}) => {
    window.dispatchEvent(Object.assign(new Event('message'), {
      origin, source: parent, data: { type: stagingEventMessage, name, email: 'fixture@example.invalid', requestId: 'hidden' },
      ...props,
    }));
  };
  return { frame, publish };
}

const flush = () => new Promise(resolve => setImmediate(resolve));
const names = ['sign_up', 'login', 'tutor_search', 'class_publish', 'class_apply', 'class_booked'];

test('the staging frame sends only the six named events and constant parameters', async t => {
  const { frame, publish } = browser(t);
  const analytics = {};
  const logEvent = t.mock.fn();
  const start = t.mock.fn(async () => [{ initializeApp: () => ({}) }, {
    isSupported: async () => true, setConsent: () => {}, initializeAnalytics: () => analytics, logEvent,
  }]);
  savePreference(true);
  listenForStagingEvents(frame, stagingEventConfig(env, origin), start);
  for (const name of names) { assert.equal(isStagingEventName(name), true); publish(name); }
  publish('payment', {});
  publish('login', { origin: 'https://example.org' });
  publish('sign_up', { source: {} });
  await flush();
  assert.equal(start.mock.callCount(), 1);
  assert.deepEqual(logEvent.mock.calls.map(call => call.arguments), names.map(name => [analytics, name, {
    page_title: 'staging_action', page_location: origin + '/analytics-frame.html', page_referrer: '', environment: 'staging',
  }]));
});

test('no consent, revoked consent and unmounted frames prevent dispatch', async t => {
  const { frame, publish } = browser(t);
  const logEvent = t.mock.fn();
  let resolveSupport;
  const isSupported = () => new Promise(resolve => { resolveSupport = resolve; });
  const start = t.mock.fn(async () => [{ initializeApp: () => ({}) }, {
    isSupported, setConsent: () => {}, initializeAnalytics: () => ({}), logEvent,
  }]);
  listenForStagingEvents(frame, stagingEventConfig(env, origin), start);
  publish('login');
  assert.equal(start.mock.callCount(), 0);
  savePreference(true);
  publish('login');
  await flush();
  assert.equal(start.mock.callCount(), 1);
  savePreference(false);
  frame.isConnected = false;
  resolveSupport(true);
  await flush();
  publish('class_booked');
  assert.equal(logEvent.mock.callCount(), 0);
  assert.equal(trackStagingEvent('login'), false);
});