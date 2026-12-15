import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { adoptAccountContext, apiClient, clearApiSession } from '../src/api/client.js';
import { apiPage } from '../src/api/page.js';
import {
  canAccessNotifications,
  filterRecipientNotifications,
  formatNotificationActionError,
  formatNotificationTimestamp,
  resolveMarkAllNotifications,
  resolveNotificationItemClick,
  safeNotificationLink,
} from '../src/components/notificationBellModel.js';

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';
const CONTEXT_ID = '22222222-2222-4222-8222-222222222222';
const NOTIF_ID = '33333333-3333-4333-8333-333333333333';

test('canAccessNotifications allows business learner/tutor/admin and blocks onboarding/limited/appealOnly/super_admin', () => {
  assert.equal(canAccessNotifications({ id: 'u1', role: 'learner', accessScope: 'business' }), true);
  assert.equal(canAccessNotifications({ id: 'u2', role: 'tutor' }), true);
  assert.equal(canAccessNotifications({ id: 'u3', role: 'admin', accessScope: 'business' }), true);

  assert.equal(canAccessNotifications(null), false);
  assert.equal(canAccessNotifications({ id: 'u4', role: 'super_admin' }), false);
  assert.equal(canAccessNotifications({ id: 'u5', role: 'learner', accessScope: 'onboarding' }), false);
  assert.equal(canAccessNotifications({ id: 'u6', role: 'tutor', accessScope: 'limited' }), false);
  assert.equal(canAccessNotifications({ id: 'u7', role: 'learner', appealOnly: true }), false);
});

test('filterRecipientNotifications enforces strict recipient isolation in API mode', () => {
  const rows = [
    { id: 'n1', recipientId: 'admin-1', type: 'info', isRead: false },
    { id: 'n2', recipientId: 'other-user', type: 'sos_alert', isRead: false },
    { id: 'n3', recipientId: 'demo-admin', type: 'sos_alert', isRead: false },
    { id: 'n4', recipientId: 'admin-1', recipient_id: 'other-user', type: 'info', isRead: false },
    { id: 'n5', recipientId: 'demo-admin', recipient_id: 'other-user', type: 'sos_alert', isRead: false },
    { id: 'n6', recipientId: 'admin-1', recipient_id: 'admin-1', type: 'info', isRead: false },
  ];

  const apiAdminRows = filterRecipientNotifications(rows, { id: 'admin-1', role: 'admin' }, { apiMode: true });
  assert.deepEqual(apiAdminRows.map((item) => item.id), ['n1', 'n6']);

  const demoAdminRows = filterRecipientNotifications(rows, { id: 'admin-1', role: 'admin' }, { apiMode: false });
  assert.deepEqual(demoAdminRows.map((item) => item.id), ['n1', 'n2', 'n3', 'n6']);
  assert.deepEqual(filterRecipientNotifications([{ id: 'missing' }], { role: 'learner' }, { apiMode: true }), []);

  const restrictedRows = filterRecipientNotifications(
    rows,
    { id: 'admin-1', role: 'admin', accessScope: 'limited' },
    { apiMode: true },
  );
  assert.deepEqual(restrictedRows, []);
});

test('resolveNotificationItemClick marks unread notification as read, closes panel, and navigates to safe internal link', async () => {
  const marked = [];
  const navigated = [];
  const errors = [];
  let closed = false;

  const outcome = await resolveNotificationItemClick({
    notification: { id: NOTIF_ID, isRead: false, link: '/learner/classes/abc?tab=sessions' },
    markAsRead: async (id) => {
      marked.push(id);
      return { ok: true };
    },
    navigate: (to) => navigated.push(to),
    onClose: () => {
      closed = true;
    },
    onError: (msg) => errors.push(msg),
  });

  assert.equal(outcome.ok, true);
  assert.deepEqual(marked, [NOTIF_ID]);
  assert.equal(closed, true);
  assert.deepEqual(navigated, ['/learner/classes/abc?tab=sessions']);
  assert.deepEqual(errors, ['']);
});

test('resolveNotificationItemClick skips redundant PATCH for already-read notifications and blocks unsafe links', async () => {
  const marked = [];
  const navigated = [];
  let closed = false;

  const outcome = await resolveNotificationItemClick({
    notification: { id: NOTIF_ID, isRead: true, link: '//evil.example/phish' },
    markAsRead: async (id) => {
      marked.push(id);
      return { ok: true };
    },
    navigate: (to) => navigated.push(to),
    onClose: () => {
      closed = true;
    },
  });

  assert.equal(outcome.ok, true);
  assert.equal(outcome.navigatedTo, null);
  assert.deepEqual(marked, []);
  assert.equal(closed, true);
  assert.deepEqual(navigated, []);
  assert.equal(safeNotificationLink('/tutor/requests/1'), '/tutor/requests/1');
  assert.equal(safeNotificationLink('https://external.example'), null);
  assert.equal(safeNotificationLink('//external.example'), null);
  for (const unsafe of ['/\\external.example/path', '/a\\b', '/%5cexternal.example', '/%2fexternal.example', '/path%0aevil', '\t/learner/wallet', 'javascript:alert(1)']) {
    assert.equal(safeNotificationLink(unsafe), null, unsafe);
  }
  assert.equal(safeNotificationLink('/learner/classes/id?lesson=one#details'), '/learner/classes/id?lesson=one#details');
});

test('a pending read cannot navigate, close, or show an error after the account or role changes', async () => {
  for (const result of [{ ok: true }, { ok: false, error: 'old account error' }]) {
    let finish;
    let current = true;
    const effects = [];
    const pending = resolveNotificationItemClick({
      notification: { id: NOTIF_ID, isRead: false, link: '/learner/wallet' },
      markAsRead: () => new Promise(resolve => { finish = resolve; }),
      isCurrent: () => current,
      navigate: value => effects.push(value), onClose: () => effects.push('close'), onError: value => effects.push(value),
    });
    current = false;
    finish(result);
    assert.deepEqual(await pending, { ok: false, stale: true });
    assert.deepEqual(effects, []);
  }
});

test('a stale scope prevents even an already-read notification from navigating', async () => {
  const effects = [];
  const result = await resolveNotificationItemClick({
    notification: { id: NOTIF_ID, isRead: true, link: '/learner/wallet' }, isCurrent: () => false,
    navigate: value => effects.push(value), onClose: () => effects.push('close'),
  });
  assert.equal(result.skipped, true);
  assert.deepEqual(effects, []);
});

test('a pending mark-all result cannot report an error into the new scope', async () => {
  let finish;
  let current = true;
  const errors = [];
  const pending = resolveMarkAllNotifications({ unreadCount: 1, userId: ACCOUNT_ID,
    isCurrent: () => current, markAllAsRead: () => new Promise(resolve => { finish = resolve; }), onError: value => errors.push(value) });
  current = false;
  finish({ ok: false, error: 'old account error' });
  assert.deepEqual(await pending, { ok: false, stale: true });
  assert.deepEqual(errors, ['']);
});

test('resolveNotificationItemClick keeps panel open and surfaces inline error when PATCH fails', async () => {
  const navigated = [];
  const errors = [];
  let closed = false;

  const outcome = await resolveNotificationItemClick({
    notification: { id: NOTIF_ID, isRead: false, link: '/learner/wallet' },
    markAsRead: async () => ({
      ok: false,
      status: 500,
      error: 'Không thể cập nhật thông báo.',
      requestId: 'req-500',
    }),
    navigate: (to) => navigated.push(to),
    onClose: () => {
      closed = true;
    },
    onError: (msg) => errors.push(msg),
  });

  assert.equal(outcome.ok, false);
  assert.equal(closed, false);
  assert.deepEqual(navigated, []);
  assert.deepEqual(errors, ['Không thể cập nhật thông báo. Mã yêu cầu req-500.']);
  assert.equal(
    formatNotificationActionError({ error: 'Lỗi mã req-1', requestId: 'req-1' }),
    'Lỗi mã req-1',
  );
});

test('a failed notification read can be retried and clears its request-specific error', async () => {
  const errors = [];
  const navigated = [];
  let attempts = 0;
  let closed = 0;
  const args = {
    notification: { id: NOTIF_ID, isRead: false, link: '/learner/wallet' },
    markAsRead: async () => ++attempts === 1
      ? { ok: false, error: 'Chưa thể đánh dấu đã đọc.', requestId: 'read-failure-id' }
      : { ok: true },
    onError: value => errors.push(value), onClose: () => { closed += 1; }, navigate: value => navigated.push(value),
  };
  assert.equal((await resolveNotificationItemClick(args)).ok, false);
  assert.equal(closed, 0);
  assert.deepEqual(navigated, []);
  assert.equal(errors[0], 'Chưa thể đánh dấu đã đọc. Mã yêu cầu read-failure-id.');
  assert.equal((await resolveNotificationItemClick(args)).ok, true);
  assert.equal(attempts, 2);
  assert.deepEqual(errors, ['Chưa thể đánh dấu đã đọc. Mã yêu cầu read-failure-id.', '']);
  assert.deepEqual(navigated, ['/learner/wallet']);
  assert.equal(closed, 1);
});

test('resolveMarkAllNotifications guards empty/busy state and surfaces errors', async () => {
  const calls = [];
  const errors = [];

  const skipped = await resolveMarkAllNotifications({
    unreadCount: 0,
    userId: ACCOUNT_ID,
    markAllAsRead: async (id) => calls.push(id),
    onError: (msg) => errors.push(msg),
  });
  assert.equal(skipped.skipped, true);
  assert.deepEqual(calls, []);

  const failed = await resolveMarkAllNotifications({
    unreadCount: 2,
    userId: ACCOUNT_ID,
    markAllAsRead: async (id) => {
      calls.push(id);
      return { ok: false, error: 'Tạm thời lỗi', requestId: 'req-all' };
    },
    onError: (msg) => errors.push(msg),
  });
  assert.equal(failed.ok, false);
  assert.deepEqual(calls, [ACCOUNT_ID]);
  assert.deepEqual(errors, ['', 'Tạm thời lỗi Mã yêu cầu req-all.']);
});

test('formatNotificationTimestamp handles valid and invalid dates cleanly', () => {
  assert.equal(formatNotificationTimestamp(null), '');
  assert.equal(formatNotificationTimestamp('not-a-date'), '');
  const formatted = formatNotificationTimestamp('2026-12-14T10:30:00.000Z');
  assert.ok(formatted.includes('·'));
  assert.equal(formatted.includes('Invalid Date'), false);
});

test('API read bridge calls GET /api/notifications and PATCH /api/notifications/:id/read with pinned context', async (t) => {
  t.after(() => clearApiSession());
  assert.equal(adoptAccountContext({ accountId: ACCOUNT_ID, context: CONTEXT_ID }), true);

  const requests = [];
  t.mock.method(globalThis, 'fetch', async (input, init = {}) => {
    const url = new URL(input, 'http://localhost');
    requests.push({ method: init.method || 'GET', path: url.pathname, headers: init.headers });
    if (url.pathname === '/api/notifications') {
      return Response.json({
        data: [
          {
            id: NOTIF_ID,
            type: 'bid_received',
            title: 'Gia sư mới ứng tuyển',
            body: 'Bạn có đề xuất mới.',
            action_url: '/learner/classes/post-1',
            read_at: null,
            created_at: '2026-12-14T10:00:00Z',
          },
        ],
        meta: { page: 1, limit: 20, hasMore: false },
      });
    }
    if (url.pathname === '/api/auth/csrf/session') {
      return Response.json({ csrfToken: 'csrf-token-1' });
    }
    if (url.pathname === `/api/notifications/${NOTIF_ID}/read` && init.method === 'PATCH') {
      return Response.json({ id: NOTIF_ID, read_at: '2026-12-14T10:05:00Z' });
    }
    return Response.json({ message: 'Not found' }, { status: 404 });
  });

  const listResult = await apiPage('/api/notifications');
  assert.equal(listResult.ok, true);
  assert.equal(listResult.data.length, 1);
  assert.equal(listResult.data[0].id, NOTIF_ID);

  const readResult = await apiClient(`/api/notifications/${encodeURIComponent(NOTIF_ID)}/read`, {
    method: 'PATCH',
    body: {},
  });
  assert.equal(readResult.ok, true);
  assert.equal(readResult.data.id, NOTIF_ID);
  assert.ok(readResult.data.read_at);

  assert.deepEqual(
    requests.map((item) => `${item.method} ${item.path}`),
    [
      'GET /api/notifications',
      'GET /api/auth/csrf/session',
      `PATCH /api/notifications/${NOTIF_ID}/read`,
    ],
  );
  assert.equal(requests[0].headers['X-Account-Id'], ACCOUNT_ID);
  assert.equal(requests[2].headers['X-Account-Context'], CONTEXT_ID);
  assert.equal(requests[2].headers['X-CSRF-Token'], 'csrf-token-1');
});

test('NotificationBell.jsx wires model helpers and keeps errors gated behind panel state', () => {
  const componentPath = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../src/components/NotificationBell.jsx',
  );
  const source = fs.readFileSync(componentPath, 'utf8');
  assert.match(source, /filterRecipientNotifications/);
  assert.match(source, /resolveNotificationItemClick/);
  assert.match(source, /resolveMarkAllNotifications/);
  assert.match(source, /canAccessNotifications/);
  assert.match(source, /scopeRef\.current\.generation === generation/);
  assert.match(source, /snapshotCurrent\(snapshot\)/);
  assert.match(source, /user\?\.role/);
  assert.match(source, /actionError && !notificationError/);
  assert.match(source, /\{actionError && <>\{actionError\} <\/>\}/);
  assert.equal(source.includes('role="alert"'), false);
});

test('notification read actions return failures to the bell without also setting the global error', () => {
  const source = fs.readFileSync(new URL('../src/features/domain/LiveDomainContext.jsx', import.meta.url), 'utf8');
  const actions = source.slice(source.indexOf('markNotificationAsRead: async'), source.indexOf('openConversation: async'));
  assert.match(actions, /markNotificationAsRead: async/);
  assert.match(actions, /markAllNotificationsAsRead: async/);
  assert.doesNotMatch(actions, /setError\(/);
  assert.match(actions, /if \(!result\.ok\)\s*\{\s*await loadNotifications\(\);\s*return result;/);
  assert.match(actions, /if \(result\.ok\) await loadNotifications\(\);\s*return result;/);
});
