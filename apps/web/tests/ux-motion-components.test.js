import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatAvatarIdentity,
  buildAvatarMenuItems,
  resolveAvatarMenuKeyIndex,
} from '../src/components/userAvatarMenuModel.js';
import {
  readSidebarCollapsed,
  writeSidebarCollapsed,
  resolveSidebarKeyIndex,
  computePillGeometry,
} from '../src/components/sidebarMotionUtils.js';

function withMockedWindow(windowValue, fn) {
  const hadWindow = Object.prototype.hasOwnProperty.call(globalThis, 'window');
  const prevWindow = globalThis.window;
  try {
    if (windowValue === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = windowValue;
    }
    fn();
  } finally {
    if (!hadWindow) {
      delete globalThis.window;
    } else {
      globalThis.window = prevWindow;
    }
  }
}

test('formatAvatarIdentity resolves learner, parent, tutor, fallback names and initials', () => {
  const learner = formatAvatarIdentity({
    role: 'learner',
    user: { fullName: 'Nguyễn Minh Anh', username: 'minhanh', accountType: 'student' },
  });
  assert.deepEqual(learner, {
    name: 'Nguyễn Minh Anh',
    initials: 'MA',
    subtitle: '@minhanh · Người học',
    roleLabel: 'Người học',
  });

  const parent = formatAvatarIdentity({
    role: 'learner',
    user: { fullName: 'Trần Thu Hà', email: 'thuha@example.com', accountType: 'parent' },
  });
  assert.deepEqual(parent, {
    name: 'Trần Thu Hà',
    initials: 'TH',
    subtitle: 'thuha@example.com · Phụ huynh',
    roleLabel: 'Phụ huynh',
  });

  const tutor = formatAvatarIdentity({
    role: 'tutor',
    user: { fullName: 'Lê Gia Bảo', username: 'giabao' },
  });
  assert.deepEqual(tutor, {
    name: 'Lê Gia Bảo',
    initials: 'GB',
    subtitle: '@giabao · Gia sư',
    roleLabel: 'Gia sư',
  });

  const fallbackWithWhitespace = formatAvatarIdentity({
    role: 'learner',
    fallbackName: '   ',
    user: {},
  });
  assert.deepEqual(fallbackWithWhitespace, {
    name: 'Học viên',
    initials: 'HV',
    subtitle: 'Người học',
    roleLabel: 'Người học',
  });

  const fallbackTutor = formatAvatarIdentity({ role: 'tutor' });
  assert.deepEqual(fallbackTutor, {
    name: 'Gia sư',
    initials: 'GS',
    subtitle: 'Gia sư',
    roleLabel: 'Gia sư',
  });

  const singleWordFallback = formatAvatarIdentity({
    role: 'learner',
    fallbackName: 'An',
    user: { username: 'an_user' },
  });
  assert.deepEqual(singleWordFallback, {
    name: 'An',
    initials: 'A',
    subtitle: '@an_user · Người học',
    roleLabel: 'Người học',
  });

  const adminIdentity = formatAvatarIdentity({
    role: 'admin',
    user: { fullName: 'Quản trị viên', username: 'admin' },
  });
  assert.deepEqual(adminIdentity, {
    name: 'Quản trị viên',
    initials: 'AD',
    subtitle: '@admin · Quản trị viên',
    roleLabel: 'Quản trị viên',
  });

  const fallbackAdmin = formatAvatarIdentity({ role: 'admin' });
  assert.deepEqual(fallbackAdmin, {
    name: 'Quản trị viên',
    initials: 'AD',
    subtitle: 'Quản trị viên',
    roleLabel: 'Quản trị viên',
  });
});

test('buildAvatarMenuItems returns role-specific items, theme anchor, optional apiMode security, and logout footer', () => {
  const forbiddenAdminLabels = new Set(['Cài đặt hệ thống', 'Nhật ký hoạt động']);
  const forbiddenAdminLinks = new Set([
    '/admin/settings',
    '/admin/logs',
    '/super-admin/settings',
    '/super-admin/logs',
  ]);
  const assertNoForbiddenAdminItems = (items) => {
    for (const item of items) {
      assert.ok(!['settings', 'logs'].includes(item.id), `unexpected admin menu id: ${item.id}`);
      assert.ok(!forbiddenAdminLabels.has(item.label), `unexpected admin menu label: ${item.label}`);
      assert.ok(!forbiddenAdminLinks.has(item.to), `unexpected admin menu link: ${item.to}`);
      assert.ok(!String(item.to || '').startsWith('/super-admin/'), `unexpected super-admin link: ${item.to}`);
      assert.ok(!String(item.to || '').includes('/logs'), `unexpected logs link: ${item.to}`);
    }
  };

  const adminDemo = buildAvatarMenuItems({ role: 'admin', apiMode: false });
  assert.deepEqual(
    adminDemo.map((item) => item.id),
    ['dashboard', 'theme', 'logout'],
  );
  assert.equal(adminDemo.find((i) => i.id === 'dashboard').to, '/admin/dashboard');
  assert.equal(adminDemo.find((i) => i.id === 'theme').to, '/admin/settings#theme-settings');
  assert.ok(adminDemo.filter((i) => i.to).every((i) => i.to.startsWith('/admin/')));
  assert.deepEqual(adminDemo.at(-1), {
    id: 'logout',
    label: 'Đăng xuất',
    action: 'logout',
    icon: 'logout',
    danger: true,
    dividerBefore: true,
  });
  assertNoForbiddenAdminItems(adminDemo);

  const adminApi = buildAvatarMenuItems({ role: 'admin', apiMode: true });
  assert.deepEqual(
    adminApi.map((item) => item.id),
    ['dashboard', 'theme', 'security', 'logout'],
  );
  assert.equal(adminApi.find((i) => i.id === 'dashboard').to, '/admin/dashboard');
  assert.equal(adminApi.find((i) => i.id === 'theme').to, '/admin/settings#theme-settings');
  assert.equal(adminApi.find((i) => i.id === 'security').to, '/account/security');
  assert.equal(adminApi.at(-1).id, 'logout');
  assertNoForbiddenAdminItems(adminApi);
  const learnerDemo = buildAvatarMenuItems({ role: 'learner', apiMode: false });
  assert.deepEqual(
    learnerDemo.map((item) => item.id),
    ['profile', 'wallet', 'theme', 'help', 'logout'],
  );
  assert.equal(learnerDemo.find((i) => i.id === 'profile').to, '/learner/profile');
  assert.equal(learnerDemo.find((i) => i.id === 'wallet').to, '/learner/wallet');
  assert.equal(learnerDemo.find((i) => i.id === 'theme').to, '/learner/profile#theme-settings');
  assert.equal(learnerDemo.find((i) => i.id === 'help').to, '/help');
  assert.deepEqual(learnerDemo.at(-1), {
    id: 'logout',
    label: 'Đăng xuất',
    action: 'logout',
    icon: 'logout',
    danger: true,
    dividerBefore: true,
  });

  const learnerApi = buildAvatarMenuItems({ role: 'learner', apiMode: true });
  assert.deepEqual(
    learnerApi.map((item) => item.id),
    ['profile', 'wallet', 'theme', 'security', 'help', 'logout'],
  );
  assert.equal(learnerApi.find((i) => i.id === 'security').to, '/account/security');
  assert.equal(learnerApi.at(-1).id, 'logout');

  const tutorDemo = buildAvatarMenuItems({ role: 'tutor', apiMode: false });
  assert.deepEqual(
    tutorDemo.map((item) => item.id),
    ['profile', 'wallet', 'theme', 'help', 'logout'],
  );
  assert.equal(tutorDemo.find((i) => i.id === 'profile').to, '/tutor/profile');
  assert.equal(tutorDemo.find((i) => i.id === 'wallet').to, '/tutor/wallet');
  assert.equal(tutorDemo.find((i) => i.id === 'theme').to, '/tutor/profile#theme-settings');
  assert.equal(tutorDemo.find((i) => i.id === 'help').to, '/appeals');
  assert.deepEqual(tutorDemo.at(-1), {
    id: 'logout',
    label: 'Đăng xuất',
    action: 'logout',
    icon: 'logout',
    danger: true,
    dividerBefore: true,
  });

  const tutorApi = buildAvatarMenuItems({ role: 'tutor', apiMode: true });
  assert.deepEqual(
    tutorApi.map((item) => item.id),
    ['profile', 'wallet', 'theme', 'security', 'help', 'logout'],
  );
  assert.equal(tutorApi.find((i) => i.id === 'security').to, '/account/security');
  assert.equal(tutorApi.at(-1).id, 'logout');
});

test('resolveAvatarMenuKeyIndex wraps ArrowDown/ArrowUp, handles Home/End, and rejects unsupported or empty inputs', () => {
  assert.equal(resolveAvatarMenuKeyIndex('ArrowDown', 0, 5), 1);
  assert.equal(resolveAvatarMenuKeyIndex('ArrowDown', 4, 5), 0);
  assert.equal(resolveAvatarMenuKeyIndex('ArrowDown', -1, 5), 1);

  assert.equal(resolveAvatarMenuKeyIndex('ArrowUp', 0, 5), 4);
  assert.equal(resolveAvatarMenuKeyIndex('ArrowUp', 2, 5), 1);
  assert.equal(resolveAvatarMenuKeyIndex('ArrowUp', -1, 5), 4);

  assert.equal(resolveAvatarMenuKeyIndex('Home', 3, 5), 0);
  assert.equal(resolveAvatarMenuKeyIndex('End', 1, 5), 4);

  assert.equal(resolveAvatarMenuKeyIndex('Enter', 1, 5), -1);
  assert.equal(resolveAvatarMenuKeyIndex('Tab', 1, 5), -1);
  assert.equal(resolveAvatarMenuKeyIndex('ArrowDown', 0, 0), -1);
  assert.equal(resolveAvatarMenuKeyIndex('Home', 0, -2), -1);
});

test('readSidebarCollapsed and writeSidebarCollapsed safely persist and survive throwing storage', () => {
  const store = new Map();
  withMockedWindow(
    {
      localStorage: {
        getItem: (key) => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => {
          store.set(key, String(value));
        },
      },
    },
    () => {
      assert.equal(readSidebarCollapsed('tnm.sidebar.learner'), false);
      writeSidebarCollapsed('tnm.sidebar.learner', true);
      assert.equal(store.get('tnm.sidebar.learner'), 'true');
      assert.equal(readSidebarCollapsed('tnm.sidebar.learner'), true);

      writeSidebarCollapsed('tnm.sidebar.learner', false);
      assert.equal(store.get('tnm.sidebar.learner'), 'false');
      assert.equal(readSidebarCollapsed('tnm.sidebar.learner'), false);
    },
  );

  withMockedWindow(
    {
      localStorage: {
        getItem: () => {
          throw new Error('SecurityError');
        },
        setItem: () => {
          throw new Error('QuotaExceededError');
        },
      },
    },
    () => {
      assert.equal(readSidebarCollapsed('tnm.sidebar.tutor'), false);
      assert.doesNotThrow(() => writeSidebarCollapsed('tnm.sidebar.tutor', true));
    },
  );

  withMockedWindow(undefined, () => {
    assert.equal(readSidebarCollapsed('tnm.sidebar.tutor'), false);
    assert.doesNotThrow(() => writeSidebarCollapsed('tnm.sidebar.tutor', true));
  });
});

test('resolveSidebarKeyIndex clamps ArrowDown/ArrowUp bounds, handles Home/End, and ignores unsupported keys', () => {
  assert.equal(resolveSidebarKeyIndex('ArrowDown', 0, 4), 1);
  assert.equal(resolveSidebarKeyIndex('ArrowDown', 3, 4), -1);
  assert.equal(resolveSidebarKeyIndex('ArrowDown', -1, 4), 1);

  assert.equal(resolveSidebarKeyIndex('ArrowUp', 2, 4), 1);
  assert.equal(resolveSidebarKeyIndex('ArrowUp', 0, 4), -1);

  assert.equal(resolveSidebarKeyIndex('Home', 2, 4), 0);
  assert.equal(resolveSidebarKeyIndex('End', 0, 4), 3);

  assert.equal(resolveSidebarKeyIndex('ArrowRight', 1, 4), -1);
  assert.equal(resolveSidebarKeyIndex('Enter', 1, 4), -1);
  assert.equal(resolveSidebarKeyIndex('ArrowDown', 0, 0), -1);
});

test('computePillGeometry measures offsetTop/offsetHeight and handles null elements cleanly', () => {
  assert.deepEqual(computePillGeometry(null), {
    top: 0,
    height: 40,
    visible: false,
  });

  assert.deepEqual(computePillGeometry(undefined), {
    top: 0,
    height: 40,
    visible: false,
  });

  assert.deepEqual(computePillGeometry({ offsetTop: 128, offsetHeight: 42 }), {
    top: 128,
    height: 42,
    visible: true,
  });

  assert.deepEqual(computePillGeometry({ offsetTop: Number.NaN, offsetHeight: 0 }), {
    top: 0,
    height: 40,
    visible: true,
  });
});
