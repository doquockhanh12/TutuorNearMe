const preferenceKey = 'tnm.analytics.v1';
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

export function publicScreen({ pathname, search, hash }) {
  if (search || hash) return null;
  switch (pathname) {
    case '/': return 'home';
    case '/learner': return 'learner_intro';
    case '/tutor': return 'tutor_intro';
    case '/help': return 'help';
    default: return null;
  }
}

export function allowed() {
  try { return window.localStorage.getItem(preferenceKey) === 'granted'; }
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
    if (granted) window.localStorage.setItem(preferenceKey, 'granted');
    else window.localStorage.removeItem(preferenceKey);
    window.dispatchEvent(new Event(changeEvent));
    return true;
  } catch { return false; }
}
