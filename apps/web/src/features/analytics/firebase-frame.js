import { allowed, publicPage } from './measurement.js';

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

export async function recordView(frame, load = loadSdk) {
  const current = () => frame?.isConnected && allowed();
  if (!current()) return;
  const { screen, firebase } = frame.dataset;
  const page = publicPage(screen, window.location.origin);
  if (!page) return;
  const config = JSON.parse(firebase);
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
  sdk.logEvent(analytics, 'page_view', page);
}

if (typeof window !== 'undefined' && window.frameElement && window.location.pathname === '/analytics-frame.html') {
  recordView(window.frameElement).catch(() => { /* Optional measurement must never interrupt the app. */ });
}
