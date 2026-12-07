import { contextHeaders, snapshotCurrent } from './session-context.js';

export function subscribeToNotifications(snapshot, onUpdate, onStreamStatus = () => {}) {
  let active = true;
  let connection;
  const subscribed = () => active && snapshotCurrent(snapshot);
  let retry = 12_000;
  let reconnect;

  async function connect() {
    if (!subscribed() || !navigator.onLine || connection) return;
    const controller = new AbortController();
    connection = controller;
    const eligible = () => subscribed() && connection === controller;
    let terminalStatus = 0;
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
        if (response.status >= 500) onStreamStatus({ requestId: response.headers.get('X-Request-Id') });
        await response.body?.cancel();
      }
    } catch {
      // A network interruption is retried only for the same account context.
    } finally {
      if (eligible()) {
        connection = undefined;
        if (terminalStatus && terminalStatus !== 401) stop();
        else if (!terminalStatus && navigator.onLine) reconnect = setTimeout(connect, retry);
      }
    }
  }

  function disconnect() {
    clearTimeout(reconnect);
    connection?.abort();
    connection = undefined;
  }

  function resume() {
    disconnect();
    if (subscribed()) void onUpdate();
    void connect();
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
  void connect();
  return stop;
}
