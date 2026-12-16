const publicPreferenceKey = 'tnm.analytics.v1';
const stagingPreferenceKey = 'tnm.analytics.staging-actions.v1';
const stagingHost = 'tutuor-near-me-git-staging-dquockhanh2006-9516.vercel.app';

export function stagingEventConfig(env, origin) {
  const config = firebaseConfig(env ?? {});
  if (origin !== `https://${stagingHost}` ||
      config?.projectId !== 'tutornearme-staging' ||
      config.measurementId !== 'G-H8D5GV16TZ') return null;
  return config;
}

export function stagingEventsEnabled() {
  return typeof window !== 'undefined' && Boolean(stagingEventConfig(import.meta.env, window.location.origin));
}

const preferenceKey = () => stagingEventsEnabled() ? stagingPreferenceKey : publicPreferenceKey;
const changeEvent = 'tnm:analytics-preference';

export function firebaseConfig(env) {
  if (!env.PROD || env.MODE !== 'production' || env.VITE_DATA_MODE !== 'API') return null;
  const apiKey = env.VITE_FIREBASE_API_KEY?.trim();
  const projectId = env.VITE_FIREBASE_PROJECT_ID?.trim();
  const appId = env.VITE_FIREBASE_APP_ID?.trim();
  const measurementId = env.VITE_FIREBASE_MEASUREMENT_ID?.trim();
  if (!apiKey || !projectId || !/^1:\d+:web:[a-f0-9]+$/i.test(appId) || !/^G-[A-Z0-9]+$/.test(measurementId)) return null;
  return { apiKey, projectId, appId, measurementId };
}

const screens = new Map([
  ['/', 'home'],
  ['/learner', 'learner_intro'],
  ['/tutor', 'tutor_intro'],
  ['/help', 'help'],
]);

export function publicScreen({ pathname, search, hash }) {
  if (search || hash) return null;
  return screens.get(pathname) ?? null;
}

export function publicPage(screen, origin) {
  for (const [path, label] of screens) {
    if (label === screen) {
      return { page_title: label, page_location: new URL(path, origin).href, page_referrer: '' };
    }
  }
  return null;
}

export function allowed() {
  try { return window.localStorage.getItem(preferenceKey()) === 'granted'; }
  catch { return false; }
}

export function subscribe(notify) {
  window.addEventListener('storage', notify);
  window.addEventListener(changeEvent, notify);
  window.addEventListener('pageshow', notify);
  return () => {
    window.removeEventListener('storage', notify);
    window.removeEventListener(changeEvent, notify);
    window.removeEventListener('pageshow', notify);
  };
}

export function savePreference(granted) {
  try {
    if (granted) window.localStorage.setItem(preferenceKey(), 'granted');
    else window.localStorage.removeItem(preferenceKey());
    window.dispatchEvent(new Event(changeEvent));
    return true;
  } catch { return false; }
}
