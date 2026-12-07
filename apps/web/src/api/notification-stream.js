import { contextHeaders, snapshotCurrent } from './session-context.js';

export function subscribeToNotifications(snapshot, onUpdate, onStreamStatus = () => {}) {
  const controller = new AbortController();
  const { signal } = controller;
  const eligible = () => !signal.aborted && snapshotCurrent(snapshot);
  let retry = 12_000;
  let reconnect;

  async function connect() {
    if (!eligible()) return;
    try {
      const response = await fetch('/api/auth/realtime', {
        credentials: 'same-origin',
        headers: { Accept: 'text/event-stream', ...contextHeaders(snapshot) },
        signal,
      });
      if (!eligible() || [204, 401, 403, 409].includes(response.status)) {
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
    }
    if (eligible()) reconnect = setTimeout(connect, retry);
  }

  void connect();
  return () => {
    controller.abort();
    clearTimeout(reconnect);
  };
}
