import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture } from './s0-browser-fixture.js';
import { startPortableAuthProfile } from './s1-live/gotrue-profile.mjs';
import { startLiveBackend } from './s1-live/harness.mjs';
import { seedAccount, seedPolicies, signIn } from './s2-live/marketplace-fixture.mjs';

const nativeFetch = globalThis.fetch;
const noticesPath = '/api/notifications';
const dashboard = '/learner/dashboard';
const profile = '/learner/profile';
const contexts = [];
let live, browser, learnerA, learnerB, noticesA, noticesB;

async function account(db, suffix, count, unreadIndexes) {
  const actor = await seedAccount(db, 'learner', `Học viên tổng hợp ${suffix}`, suffix === 'A' ? 591 : 592);
  const rows = Array.from({ length: count }, (_, index) => ({
    id: randomUUID(), title: `Thông báo tổng hợp ${suffix} ${String(index + 1).padStart(2, '0')}`,
    created: new Date(Date.UTC(2026, 11, 5, 10, 30 - index)),
    read: unreadIndexes.includes(index) ? null : new Date('2026-12-05T11:00:00.000Z'),
  }));
  await db.query(`INSERT INTO public.notifications(id,recipient_id,type,title,body,action_url,created_at,read_at)
    SELECT row.id,$1,'lesson',row.title,'Lịch lớp học tổng hợp đã được cập nhật.',$2,row.created,row.read
    FROM jsonb_to_recordset($3::jsonb) AS row(id uuid,title text,created timestamptz,read timestamptz)`,
  [actor.id, profile, JSON.stringify(rows)]);
  return { actor, rows };
}

async function session(actor) {
  const context = await browser.newContext({
    baseURL: live.origin, timezoneId: 'Asia/Ho_Chi_Minh', viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  contexts.push(context);
  await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  const apiCalls = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/api/')) apiCalls.push(path);
  });
  const headers = await signIn(page, actor, 'learner', dashboard);
  return { ...actor, page, headers, apiCalls };
}

before(async () => {
  globalThis.fetch = (input, options) => {
    if (new URL(input instanceof Request ? input.url : input).hostname !== '127.0.0.1') throw new Error('Notification fixture denied outbound request');
    return nativeFetch(input, options);
  };
  live = await startLiveBackend(startPortableAuthProfile);
  const db = live.profile.operator;
  await seedPolicies(db);
  const a = await account(db, 'A', 22, [0, 20]);
  const b = await account(db, 'B', 2, [1]);
  noticesA = a.rows;
  noticesB = b.rows;
  browser = await browserFixture();
  [learnerA, learnerB] = await Promise.all([session(a.actor), session(b.actor)]);
}, { timeout: 110_000 });

after(async () => {
  try { await Promise.all(contexts.map(context => context.close())); }
  finally {
    try { await browser?.close(); }
    finally {
      try { await live?.stop(); }
      finally { globalThis.fetch = nativeFetch; }
    }
  }
});

function bell(page) {
  const trigger = page.getByRole('button', { name: 'Thông báo', exact: true }).filter({ visible: true });
  const panel = page.getByRole('region', { name: 'Thông báo của bạn' }).filter({ visible: true });
  return {
    trigger, panel, badge: trigger.locator('.u408-notif-badge'),
    row: title => panel.getByRole('button', { name: new RegExp(title) }),
    entries: panel.locator('.u408-notif-item'),
  };
}

async function list(actor, query) {
  const response = await actor.page.request.get(`${noticesPath}?${query}`, { headers: actor.headers });
  expect(response.status()).toBe(200);
  return response.json();
}

async function mark(actor, id) {
  const csrf = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
  expect(csrf.status()).toBe(200);
  const { csrfToken } = await csrf.json();
  return actor.page.request.patch(`${noticesPath}/${id}/read`, {
    headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': csrfToken }, data: {},
  });
}

async function readTimestamp(id) {
  const { rows: [notice] } = await live.profile.operator.query('SELECT read_at FROM public.notifications WHERE id=$1', [id]);
  return notice.read_at?.toISOString() ?? null;
}

test('LRN-36 desktop reads two authorized pages, handles source failures, and preserves other Learner data', { timeout: 60000 }, async () => {
  const target = noticesA[20];
  const other = noticesB[1];
  const a = bell(learnerA.page);
  const b = bell(learnerB.page);
  const [firstPage, secondPage, unread, aRead, bFirst] = await Promise.all([
    list(learnerA, 'page=1&limit=20'), list(learnerA, 'page=2&limit=20'), list(learnerA, 'status=unread'),
    list(learnerA, 'status=read'), list(learnerB, 'page=1&limit=20'),
  ]);
  expect(firstPage.meta).toEqual({ page: 1, limit: 20, hasMore: true });
  expect(firstPage.data.map(item => item.id)).toEqual(noticesA.slice(0, 20).map(item => item.id));
  expect(secondPage.meta).toEqual({ page: 2, limit: 20, hasMore: false });
  expect(secondPage.data.map(item => item.id)).toEqual(noticesA.slice(20).map(item => item.id));
  expect(unread.data.map(item => item.id)).toEqual([noticesA[0].id, target.id]);
  expect(aRead.data.map(item => item.id)).toEqual(noticesA.filter(item => item.read).map(item => item.id));
  expect(bFirst.data.map(item => item.id)).toEqual(noticesB.map(item => item.id));
  expect((await mark(learnerB, target.id)).status()).toBe(404);
  expect(await readTimestamp(target.id)).toBeNull();

  await expect(a.badge).toHaveText('1');
  await expect(b.badge).toHaveText('1');
  await expect(learnerA.page.getByRole('alert')).toHaveCount(0);
  await a.trigger.click();
  await expect(a.entries).toHaveCount(20);
  await expect(a.row(noticesA[0].title)).toHaveClass(/is-unread/);
  await expect(a.row(noticesA[1].title)).not.toHaveClass(/is-unread/);
  await expect(a.row(target.title)).toHaveCount(0);

  const listErrorId = 's2-notice-page-source';
  const readErrorId = 's2-notice-write-source';
  await learnerA.page.route(new RegExp('/api/notifications\\?page=2(?:&|$)'), route => route.fulfill({
    status: 503, json: { code: 'SERVICE_UNAVAILABLE', message: 'Chưa tải được trang thông báo này.', requestId: listErrorId },
  }), { times: 1 });
  const pager = a.panel.getByRole('navigation', { name: 'Phân trang thông báo' });
  await pager.getByRole('button', { name: 'Trang sau' }).click();
  await expect(a.panel.getByRole('alert')).toContainText(listErrorId);
  await expect(a.panel.getByText('Bạn chưa có thông báo mới.')).toHaveCount(0);
  await a.trigger.click();
  await a.trigger.click();
  await expect(pager).toContainText('Trang 2');
  await expect(a.entries).toHaveCount(2);
  await expect(a.row(target.title)).toHaveClass(/is-unread/);
  await expect(a.row(noticesA[21].title)).not.toHaveClass(/is-unread/);
  await expect(a.row(other.title)).toHaveCount(0);
  await expect(a.badge).toHaveText('1');

  const mutation = `${noticesPath}/${target.id}/read`;
  await learnerA.page.route(`**${mutation}`, route => {
    expect(route.request().method()).toBe('PATCH');
    return route.fulfill({ status: 503, json: {
      code: 'SERVICE_UNAVAILABLE', message: 'Chưa thể đánh dấu đã đọc.', requestId: readErrorId,
    } });
  }, { times: 1 });
  await a.row(target.title).click();
  await expect(learnerA.page.getByRole('alert')).toContainText('Chưa thể đánh dấu đã đọc.');
  await expect(learnerA.page).toHaveURL(url => url.pathname === dashboard);
  await expect(a.row(target.title)).toHaveClass(/is-unread/);
  await expect(a.badge).toHaveText('1');
  expect(await readTimestamp(target.id)).toBeNull();

  const saved = learnerA.page.waitForResponse(response => new URL(response.url()).pathname === mutation);
  await a.row(target.title).click();
  const updated = await saved;
  expect(updated.status()).toBe(200);
  const receipt = await updated.json();
  expect(receipt).toEqual({ id: target.id, read_at: expect.any(String) });
  expect(await readTimestamp(target.id)).toBe(receipt.read_at);
  await expect(learnerA.page).toHaveURL(url => url.pathname === profile);
  await learnerA.page.reload();
  await expect(a.badge).toHaveText('1');
  await a.trigger.click();
  await pager.getByRole('button', { name: 'Trang sau' }).click();
  await expect(a.row(target.title)).not.toHaveClass(/is-unread/);
  await expect(a.badge).toHaveCount(0);
  await pager.getByRole('button', { name: 'Trang trước' }).click();
  await expect(a.badge).toHaveText('1');
  const replay = await mark(learnerA, target.id);
  expect(replay.status()).toBe(200);
  expect(await replay.json()).toEqual(receipt);

  await learnerB.page.reload();
  await expect(b.badge).toHaveText('1');
  await b.trigger.click();
  await expect(b.entries).toHaveCount(2);
  await expect(b.row(other.title)).toHaveClass(/is-unread/);
  await expect(b.row(target.title)).toHaveCount(0);
  expect(await readTimestamp(other.id)).toBeNull();
  expect(await list(learnerB, 'page=1&limit=20')).toEqual(bFirst);
  expect([...learnerA.apiCalls, ...learnerB.apiCalls].filter(path => /^\/api\/(?:conversations|commercial-offers|chat)(?:\/|$)/.test(path))).toEqual([]);
});
