// This module runs only in a disposable, blank document after explicit opt-in.
const loadSdk = () => Promise.all([
  import('https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js'),
  import('https://www.gstatic.com/firebasejs/13.5.1/firebase-analytics.js'),
]);

export async function recordView(frame, load = loadSdk) {
  const current = () => frame?.isConnected && window.localStorage.getItem('tnm.analytics.v1') === 'granted';
  if (!current()) return;
  const { screen, firebase } = frame.dataset;
  if (!['home', 'learner_intro', 'tutor_intro', 'help'].includes(screen)) return;
  const config = JSON.parse(firebase);
  const [{ initializeApp }, sdk] = await load();
  if (!current() || !await sdk.isSupported() || !current()) return;
  sdk.setConsent({
    analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied',
  });
  const page = { page_title: screen, page_location: '', page_referrer: '' };
  const analytics = sdk.initializeAnalytics(initializeApp(config), { config: {
    ...page, send_page_view: false, ignore_referrer: true,
    allow_google_signals: false, allow_ad_personalization_signals: false,
  } });
  window.addEventListener('pagehide', () => sdk.setAnalyticsCollectionEnabled(analytics, false), { once: true });
  sdk.logEvent(analytics, 'page_view', page);
}

if (typeof window !== 'undefined' && window.location.href === 'about:srcdoc') {
  recordView(window.frameElement).catch(() => { /* Optional measurement must never interrupt the app. */ });
}
