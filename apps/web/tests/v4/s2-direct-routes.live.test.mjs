import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { expect } from '@playwright/test';
import { browserFixture } from './s0-browser-fixture.js';
import { startPortableAuthProfile } from './s1-live/gotrue-profile.mjs';
import { startLiveBackend } from './s1-live/harness.mjs';
import { seedAccount, seedPolicies, signIn } from './s2-live/marketplace-fixture.mjs';

const nativeFetch = globalThis.fetch;
const api = '/api/requests';
const title = 'Luyện giải phương trình trực tuyến';
const fee = '180000';
const contexts = [];
let live, browser, learner, tutor, offeringId, slotId;

async function open(role, name, phone) {
  const account = await seedAccount(live.profile.operator, role, name, phone);
  const context = await browser.newContext({
    baseURL: live.origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  contexts.push(context);
  await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  const headers = await signIn(page, account, role, role === 'tutor' ? '/tutor/requests' : '/requests');
  await expect(page.getByRole('main')).toBeVisible();
  return { ...account, page, headers };
}

const read = (actor, path) => actor.page.request.get(path, { headers: actor.headers });
async function mutations(actor) {
  const token = await read(actor, '/api/auth/csrf/session');
  expect(token.status()).toBe(200);
  const { csrfToken } = await token.json();
  return (path, data, extraHeaders = {}) => actor.page.request.post(path, {
    headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': csrfToken, ...extraHeaders }, data,
  });
}

function direct(goal) {
  return { operationId: randomUUID(), offeringId, scheduleSlotIds: [slotId], format: 'online', goal };
}

async function create(actor, goal) {
  const post = await mutations(actor);
  const response = await post(api, direct(goal));
  expect(response.status(), response.ok() ? 'direct request created' : (await response.json()).code).toBe(201);
  const value = await response.json();
  expect(value).toMatchObject({ status: 'pending', feePerSessionMinor: fee, currency: 'VND' });
  return value.id;
}

before(async () => {
  globalThis.fetch = (input, options) => {
    if (new URL(input instanceof Request ? input.url : input).hostname !== '127.0.0.1') throw new Error('Direct request fixture denied an outbound request');
    return nativeFetch(input, options);
  };
  live = await startLiveBackend(startPortableAuthProfile);
  browser = await browserFixture();
  const db = live.profile.operator;
  await seedPolicies(db);
  learner = await open('learner', 'Học viên gửi yêu cầu trực tiếp', 447);
  tutor = await open('tutor', 'Gia sư nhận yêu cầu trực tiếp', 449);
  await db.query('INSERT INTO tnm_private.wallet_sandbox_users(user_id) SELECT unnest($1::uuid[])', [[learner.id, tutor.id]]);
  const { rows: [discipline] } = await db.query(
    "INSERT INTO public.disciplines(name,slug,level_scheme) VALUES ('Đại số yêu cầu học','s2-direct-request','academic') RETURNING id",
  );
  const { rows: [level] } = await db.query("INSERT INTO public.education_levels(name,code) VALUES ('Cấp học yêu cầu','S2_DIRECT') RETURNING id");
  offeringId = randomUUID();
  slotId = randomUUID();
  await db.query('BEGIN');
  try {
    await db.query(`INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,description,session_minutes,status)
      VALUES($1,$2,$3,$4,'Nội dung tổng hợp của yêu cầu học trực tiếp.',45,'active')`, [offeringId, tutor.tutorId, discipline.id, title]);
    await db.query('INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES ($1,180000)', [offeringId]);
    await db.query('INSERT INTO public.tutor_offering_education_levels(offering_id,education_level_id) VALUES ($1,$2)', [offeringId, level.id]);
    await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES ($1,'online')", [offeringId]);
    await db.query(`INSERT INTO tnm_private.offering_schedule_proposals(id,offering_id,weekday,starts_local,timezone,revision)
      VALUES ($1,$2,3,'18:00','Asia/Ho_Chi_Minh',1)`, [slotId, offeringId]);
    await db.query('COMMIT');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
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

test('WEB-041 WEB-042 WEB-043 WEB-062 WEB-063 native desktop routes preserve role and content on reload', { timeout: 220_000 }, async () => {
  const id = await create(learner, 'Yêu cầu tổng hợp để kiểm năm tuyến desktop.');
  const detail = `${api}/${id}`;
  const newRequestQuery = new URLSearchParams({ tutor: tutor.tutorId, offering: offeringId });
  const offering = `/api/tutors/${tutor.tutorId}/offerings/${offeringId}`;
  const cases = [
    { id: 'WEB-041', actor: learner, denied: tutor, deniedPath: '/tutor/dashboard', path: '/requests', source: api,
      view: main => main.locator(`a[href="/requests/${id}"]`).first() },
    { id: 'WEB-042', actor: learner, denied: tutor, deniedPath: '/tutor/dashboard', path: `/requests/${id}`, source: detail,
      view: main => main.getByRole('region', { name: 'Học phí yêu cầu học' }) },
    { id: 'WEB-043', actor: learner, denied: tutor, deniedPath: '/tutor/dashboard', path: `/requests/new?${newRequestQuery}`, source: offering,
      view: main => main.getByRole('button', { name: 'Gửi yêu cầu học', exact: true }),
      destination: `/tutors/${tutor.tutorId}?${newRequestQuery}#profile-request` },
    { id: 'WEB-062', actor: tutor, denied: learner, deniedPath: '/learner/search', path: '/tutor/requests', source: api,
      view: main => main.locator(`a[href="/tutor/requests/${id}"]`) },
    { id: 'WEB-063', actor: tutor, denied: learner, deniedPath: '/learner/search', path: `/tutor/requests/${id}`, source: detail,
      view: main => main.getByRole('button', { name: 'Chấp thuận điều kiện', exact: true }) },
  ];
  const guestContext = await browser.newContext({
    baseURL: live.origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  contexts.push(guestContext);
  await guestContext.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const guest = await guestContext.newPage();

  for (const [index, route] of cases.entries()) {
    // All fixture roles share one loopback IP and the native SSE guard allows six starts per minute.
    // Two sign-ins and one case take five starts, and subsequent pairs take up to six.
    if (index === 1 || index === 3) await delay(61_000);
    const { page } = route.actor;
    const main = page.getByRole('main');
    const jsErrors = [];
    const consoleErrors = [];
    const blockedExternal = new Set();
    const localFailures = [];
    const localResponses = [];
    const jsError = error => jsErrors.push(error.message);
    const consoleError = message => {
      if (message.type() === 'error') consoleErrors.push({ message: message.text(), url: message.location().url });
    };
    const requestFailed = request => {
      const url = new URL(request.url());
      if (url.origin !== live.origin) blockedExternal.add(request.url());
      else localFailures.push({ path: url.pathname, failure: request.failure()?.errorText });
    };
    const http = response => {
      const url = new URL(response.url());
      if (url.origin === live.origin && (url.pathname.startsWith('/api/') || response.status() >= 400)) {
        localResponses.push({ path: url.pathname, status: response.status() });
      }
    };
    const matchedRead = response => response.request().method() === 'GET'
      && new URL(response.url()).pathname === route.source;
    page.on('pageerror', jsError);
    page.on('console', consoleError);
    page.on('requestfailed', requestFailed);
    page.on('response', http);
    try {
      for (const openPage of [() => page.goto(route.path), () => page.reload()]) {
        const reading = page.waitForResponse(matchedRead, { timeout: 15000 });
        await openPage();
        expect((await reading).status(), route.id).toBe(200);
        await expect(page).toHaveURL(live.origin + (route.destination || route.path));
        await expect(route.view(main)).toBeVisible();
        await expect(main.getByRole('alert')).toHaveCount(0);
        if (route.destination) await expect(page.locator('#profile-request')).toHaveCount(1);
        const geometry = await page.evaluate(() => ({
          width: window.innerWidth, height: window.innerHeight,
          overflowing: document.documentElement.scrollWidth > window.innerWidth,
        }));
        expect(geometry).toEqual({ width: 1440, height: 900, overflowing: false });
      }
      expect(localResponses.filter(response => response.status >= 400), route.id).toEqual([]);
      expect(localFailures, route.id).toEqual([]);
      expect(jsErrors, route.id).toEqual([]);
      const genuineErrors = consoleErrors.filter(entry => !(blockedExternal.has(entry.url) && /^Failed to load resource: net::ERR_(?:FAILED|ABORTED)$/.test(entry.message)));
      expect(genuineErrors, route.id).toEqual([]);
    } finally {
      page.off('pageerror', jsError);
      page.off('console', consoleError);
      page.off('requestfailed', requestFailed);
      page.off('response', http);
      console.log(`${route.id} loopback ${JSON.stringify(localResponses.map(response => ({ ...response,
        path: response.path.replaceAll(/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi, ':id'),
      })))} external-blocked=${blockedExternal.size}`);
    }

    await guest.goto(route.path);
    await expect(guest).toHaveURL(url => url.pathname === '/login' && url.searchParams.get('redirect') === route.path);
    await expect(guest.getByRole('button', { name: 'Đăng nhập', exact: true })).toBeVisible();
    await expect(route.view(guest.getByRole('main'))).toHaveCount(0);

    const deniedPage = route.denied.page;
    await deniedPage.goto(route.path);
    await expect(deniedPage).toHaveURL(url => url.pathname === route.deniedPath);
    await expect(route.view(deniedPage.getByRole('main'))).toHaveCount(0);
    console.log(`${route.id} desktop PASS: native GET, route, F5, layout, console, guest, wrong role`);
  }
});
