import { allowed, publicPage, stagingEventConfig } from './measurement.js';
import { isStagingEventName, stagingEventMessage } from './staging-events.js';

// Run in a separate same-origin document so the tag never sees the app's forms.
const loadSdk = () => Promise.all([
  import('https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js'),
  import('https://www.gstatic.com/firebasejs/13.5.1/firebase-analytics.js'),
]);

// Queue defaults before Firebase loads gtag.js. Otherwise the tag can report
// the frame's own URL before it receives the per-stream configuration.
function queueTagCommand() {
  window.dataLayer ??= [];
  window.dataLayer.push(arguments);
}

async function startAnalytics(config, page, current, load) {
  if (!current()) return null;
  const [{ initializeApp }, sdk] = await load();
  if (!current() || !await sdk.isSupported() || !current()) return;
  const consent = {
    analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied',
  };
  const settings = {
    ...page, send_page_view: false, ignore_referrer: true,
    allow_google_signals: false, allow_ad_personalization_signals: false,
  };
  queueTagCommand('consent', 'default', consent);
  queueTagCommand('set', settings);
  sdk.setConsent(consent);
  const analytics = sdk.initializeAnalytics(initializeApp(config), { config: { ...settings } });
  window.addEventListener('pagehide', () => sdk.setAnalyticsCollectionEnabled(analytics, false), { once: true });
  return { sdk, analytics };
}

export async function recordView(frame, load = loadSdk) {
  const current = () => frame?.isConnected && allowed();
  if (!current()) return;
  const page = publicPage(frame.dataset.screen, window.location.origin);
  if (!page) return;
  const client = await startAnalytics(JSON.parse(frame.dataset.firebase), page, current, load);
  if (client && current()) client.sdk.logEvent(client.analytics, 'page_view', page);
}

export function listenForStagingEvents(frame, config, load = loadSdk) {
  const origin = window.location.origin;
  const current = () => frame?.isConnected && allowed();
  const page = { page_title: 'staging_action', page_location: origin + '/analytics-frame.html', page_referrer: '' };
  let ready;
  window.addEventListener('message', async event => {
    if (!current() || event.origin !== origin || event.source !== window.parent ||
        event.data?.type !== stagingEventMessage || !isStagingEventName(event.data.name)) return;
    const name = event.data.name;
    try {
      ready ??= startAnalytics(config, page, current, load);
      const client = await ready;
      if (client && current()) client.sdk.logEvent(client.analytics, name, { ...page, environment: 'staging' });
    } catch {
      ready = undefined;
    }
  });
}

if (typeof window !== 'undefined' && window.frameElement && window.location.pathname === '/analytics-frame.html') {
  const frame = window.frameElement;
  if (frame.dataset.analyticsMode === 'staging-events') {
    const config = stagingEventConfig(import.meta.env, window.location.origin);
    if (config && allowed()) listenForStagingEvents(frame, config);
  } else {
    recordView(frame).catch(() => { /* Optional measurement must never interrupt the app. */ });
  }
}
