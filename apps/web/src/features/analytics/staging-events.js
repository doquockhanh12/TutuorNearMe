import { allowed, stagingEventConfig, subscribe } from './measurement.js';

const allowedNames = new Set(['sign_up', 'login', 'tutor_search', 'class_publish', 'class_apply', 'class_booked']);
export const stagingEventMessage = 'tutornearme:staging-event';
export const isStagingEventName = name => allowedNames.has(name);

let channel;
const seenBookings = new Set();

function closeChannel() {
  if (!channel) return;
  channel.frame.remove();
  channel = undefined;
}

function send(channel, name) {
  if (allowed() && channel.frame.isConnected) {
    channel.frame.contentWindow?.postMessage({ type: stagingEventMessage, name }, window.location.origin);
  }
}

function createChannel() {
  const frame = document.createElement('iframe');
  frame.hidden = true;
  frame.title = 'Thống kê thao tác trên bản kiểm thử';
  frame.referrerPolicy = 'no-referrer';
  frame.dataset.analyticsMode = 'staging-events';
  frame.src = '/analytics-frame.html';
  const next = { frame, loaded: false, pending: [] };
  frame.addEventListener('load', () => {
    next.loaded = true;
    for (const name of next.pending.splice(0)) send(next, name);
  }, { once: true });
  document.body.append(frame);
  return next;
}

let listening = false;

export function trackStagingEvent(name) {
  if (!isStagingEventName(name) || typeof window === 'undefined' ||
      !stagingEventConfig(import.meta.env, window.location.origin) || !allowed()) return false;

  // Analytics must never fail a business operation.
  try {
    if (!listening) {
      subscribe(() => { if (!allowed()) closeChannel(); });
      window.addEventListener('pagehide', closeChannel);
      listening = true;
    }
    channel ??= createChannel();
    if (channel.loaded) send(channel, name);
    else if (channel.pending.length < 24) channel.pending.push(name);
    else return false;
    return true;
  } catch {
    return false;
  }
}

export function trackStagingBooking(receipt) {
  // The receipt is used solely for a local success check and in-memory deduplication.
  const request = receipt?.requestId;
  if (!request || receipt.status !== 'completed' || !receipt.winnerIds?.includes(request) ||
      seenBookings.has(request)) return;
  if (trackStagingEvent('class_booked')) {
    seenBookings.add(request);
    if (seenBookings.size > 100) seenBookings.delete(seenBookings.values().next().value);
  }
}
