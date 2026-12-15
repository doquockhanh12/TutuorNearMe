import { contextHeaders, snapshotCurrent } from './session-context.js';

const PACE_STORAGE_KEY = 'tnm:realtime-pace-v1';
const MOUNT_DEFER_MS = 50;
const RELOAD_PACE_MS = 31_000; // Wait at least 31s across reloads so a tab reconnects at most twice per minute.
const DEFAULT_RETRY_MS = 12_000;
const DEFAULT_RATE_LIMIT_MS = 60_000;
const MAX_RATE_LIMIT_MS = 300_000;

function nowMs() {
  return typeof performance !== 'undefined' && Number.isFinite(performance.timeOrigin)
    ? Math.round(performance.timeOrigin + performance.now())
    : Date.now();
}

function readPace() {
  try {
    const raw = globalThis.sessionStorage?.getItem(PACE_STORAGE_KEY);
    if (!raw) return { lastAttemptAt: 0, blockedUntil: 0 };
    const parsed = JSON.parse(raw);
    return {
      lastAttemptAt: Number.isFinite(parsed?.lastAttemptAt) ? parsed.lastAttemptAt : 0,
      blockedUntil: Number.isFinite(parsed?.blockedUntil) ? parsed.blockedUntil : 0,
    };
  } catch {
    return { lastAttemptAt: 0, blockedUntil: 0 };
  }
}

function writePace(lastAttemptAt, blockedUntil) {
  try {
    globalThis.sessionStorage?.setItem(PACE_STORAGE_KEY, JSON.stringify({
      lastAttemptAt: Number.isFinite(lastAttemptAt) ? lastAttemptAt : 0,
      blockedUntil: Number.isFinite(blockedUntil) ? blockedUntil : 0,
    }));
  } catch {
    // Continue without cross-reload pacing when sessionStorage is unavailable.
  }
}

function remainingMs(until, now, maxMs) {
  const diff = until - now;
  return diff > 0 && diff <= maxMs ? diff : 0;
}

function blockedDelayMs() {
  const now = nowMs();
  return remainingMs(readPace().blockedUntil, now, MAX_RATE_LIMIT_MS);
}

function initialDelayMs() {
  const now = nowMs();
  const { lastAttemptAt, blockedUntil } = readPace();
  return Math.max(
    MOUNT_DEFER_MS,
    remainingMs(blockedUntil, now, MAX_RATE_LIMIT_MS),
    remainingMs(lastAttemptAt + RELOAD_PACE_MS, now, RELOAD_PACE_MS),
  );
}

function rateLimitDelayMs(header, fallbackMs) {
  let parsed = null;
  if (header) {
    const trimmed = header.trim();
    if (/^\d+$/.test(trimmed)) parsed = Number(trimmed) * 1_000;
    else {
      const dateMs = Date.parse(trimmed);
      if (Number.isFinite(dateMs)) parsed = Math.max(0, dateMs - Date.now());
    }
  }
  const base = parsed && parsed > 0 ? parsed : Math.max(fallbackMs, DEFAULT_RATE_LIMIT_MS);
  return Math.min(MAX_RATE_LIMIT_MS, Math.max(1_000, base));
}

export function subscribeToNotifications(snapshot, onUpdate, onStreamStatus = () => {}) {
  let active = true;
  let connection;
  const subscribed = () => active && snapshotCurrent(snapshot);
  let retry = DEFAULT_RETRY_MS;
  let reconnect;

  function schedule(delayMs, waited = false) {
    clearTimeout(reconnect);
    reconnect = undefined;
    if (!subscribed() || !navigator.onLine) return;
    reconnect = setTimeout(() => {
      reconnect = undefined;
      void connect(waited);
    }, delayMs);
  }

  async function connect(waited = false) {
    if (!subscribed() || !navigator.onLine || connection) return;
    if (!waited) {
      const blocked = blockedDelayMs();
      if (blocked > 0) {
        schedule(blocked, true);
        return;
      }
    }
    writePace(nowMs(), 0);
    const controller = new AbortController();
    connection = controller;
    const eligible = () => subscribed() && connection === controller;
    let terminalStatus = 0;
    let nextDelay = null;
    try {
      const response = await fetch('/api/auth/realtime', {
        credentials: 'same-origin',
        headers: { Accept: 'text/event-stream', ...contextHeaders(snapshot) },
        signal: controller.signal,
      });
      if ([204, 401, 403, 409].includes(response.status)) terminalStatus = response.status;
      if (!eligible() || terminalStatus) {
        await response.body?.cancel();
        return;
      }
      if (response.ok && response.headers.get('content-type')?.startsWith('text/event-stream') && response.body) {
        onStreamStatus(null);
        let buffer = '';
        for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
          if (!eligible()) return;
          const frames = (buffer + chunk).split(/\r?\n\r?\n/);
          buffer = frames.pop();
          for (const frame of frames) {
            if (/^event: ?(?:ready|notifications\.changed)\s*$/m.test(frame)) void onUpdate();
            const requestedRetry = /^retry: ?(\d+)\s*$/m.exec(frame);
            if (requestedRetry) retry = Math.min(60_000, Math.max(1_000, Number(requestedRetry[1])));
          }
        }
      } else {
        if (response.status === 429) {
          const now = nowMs();
          nextDelay = rateLimitDelayMs(response.headers.get('Retry-After'), retry);
          writePace(now, now + nextDelay);
        } else if (response.status >= 500) {
          onStreamStatus({ requestId: response.headers.get('X-Request-Id') });
        }
        await response.body?.cancel();
      }
    } catch {
      // A network interruption is retried only for the same account context.
    } finally {
      if (eligible()) {
        connection = undefined;
        if (terminalStatus && terminalStatus !== 401) stop();
        else if (!terminalStatus && navigator.onLine) schedule(nextDelay ?? retry, nextDelay !== null);
      }
    }
  }

  function disconnect() {
    clearTimeout(reconnect);
    reconnect = undefined;
    connection?.abort();
    connection = undefined;
  }

  function resume() {
    disconnect();
    if (!subscribed()) return;
    void onUpdate();
    const wait = blockedDelayMs();
    if (wait > 0) schedule(wait, true);
    else void connect();
  }

  function stop() {
    active = false;
    disconnect();
    window.removeEventListener('offline', disconnect);
    window.removeEventListener('online', resume);
    window.removeEventListener('tnm:session-refreshed', resume);
  }

  window.addEventListener('offline', disconnect);
  window.addEventListener('online', resume);
  window.addEventListener('tnm:session-refreshed', resume);
  schedule(initialDelayMs(), true);
  return stop;
}
