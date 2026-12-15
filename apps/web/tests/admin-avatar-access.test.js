import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  buildAvatarMenuItems,
  resolveAvatarMenuKeyIndex,
} from '../src/components/userAvatarMenuModel.js';

const FORBIDDEN_IDS = new Set(['settings', 'logs']);
const FORBIDDEN_LABELS = ['Cài đặt hệ thống', 'Nhật ký hoạt động'];
const FORBIDDEN_DESTINATIONS = new Set([
  '/admin/settings',
  '/admin/logs',
  '/super-admin/settings',
  '/super-admin/logs',
]);

for (const apiMode of [false, true]) {
  test(`regular admin avatar menu omits system settings and system activity logs (apiMode=${apiMode})`, () => {
    const items = buildAvatarMenuItems({ role: 'admin', apiMode });

    for (const item of items) {
      assert.equal(FORBIDDEN_IDS.has(item.id), false, `unexpected forbidden menu id: ${item.id}`);
      assert.equal(
        FORBIDDEN_LABELS.includes(item.label),
        false,
        `unexpected forbidden menu label: ${item.label}`,
      );
      assert.equal(
        FORBIDDEN_DESTINATIONS.has(item.to),
        false,
        `unexpected forbidden menu destination: ${item.to}`,
      );
    }

    const expectedIds = apiMode
      ? ['dashboard', 'theme', 'security', 'logout']
      : ['dashboard', 'theme', 'logout'];
    assert.deepEqual(items.map((item) => item.id), expectedIds);

    assert.equal(items.find((item) => item.id === 'dashboard')?.to, '/admin/dashboard');
    assert.equal(items.find((item) => item.id === 'theme')?.to, '/admin/settings#theme-settings');
    if (apiMode) {
      assert.equal(items.find((item) => item.id === 'security')?.to, '/account/security');
    }
    const logoutItem = items.find((item) => item.id === 'logout');
    assert.equal(logoutItem?.action, 'logout');
    assert.equal(logoutItem?.danger, true);
    assert.equal(logoutItem?.dividerBefore, true);

    assert.equal(resolveAvatarMenuKeyIndex('End', 0, items.length), items.length - 1);
    assert.equal(resolveAvatarMenuKeyIndex('ArrowUp', 0, items.length), items.length - 1);
  });
}

test('AdminShell preserves allowed operational history navigation and binds admin avatar menu', () => {
  const adminShellSource = readFileSync(
    new URL('../src/features/admin/AdminShell.jsx', import.meta.url),
    'utf8',
  );
  const avatarMenuSource = readFileSync(
    new URL('../src/components/UserAvatarMenu.jsx', import.meta.url),
    'utf8',
  );

  assert.match(adminShellSource, /<UserAvatarMenu[\s\S]*?role="admin"/);
  assert.match(adminShellSource, /label:\s*'Lịch sử hồ sơ'[\s\S]*?to:\s*'\/admin\/logs'/);
  assert.equal(adminShellSource.includes("'Cài đặt hệ thống'"), false);
  assert.equal(adminShellSource.includes("'Nhật ký hoạt động'"), false);
  assert.match(avatarMenuSource, /buildAvatarMenuItems\(\{\s*role,\s*apiMode\s*\}\)/);
});

test('tutor and learner avatar menus remain intact', () => {
  assert.deepEqual(
    buildAvatarMenuItems({ role: 'tutor', apiMode: true }).map((item) => item.id),
    ['profile', 'wallet', 'theme', 'security', 'help', 'logout'],
  );
  assert.deepEqual(
    buildAvatarMenuItems({ role: 'learner', apiMode: true }).map((item) => item.id),
    ['profile', 'wallet', 'theme', 'security', 'help', 'logout'],
  );
});
