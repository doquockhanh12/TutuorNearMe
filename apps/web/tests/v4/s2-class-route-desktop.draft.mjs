import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture } from './s0-browser-fixture.js';
import { startPortableAuthProfile } from './s1-live/gotrue-profile.mjs';
import { startLiveBackend } from './s1-live/harness.mjs';
import { seedAccount, seedPolicies, signIn } from './s2-live/marketplace-fixture.mjs';

const nativeFetch = globalThis.fetch;
const openTitle = 'Tin lớp tổng hợp đang tuyển';
const matchedTitle = 'Lớp tổng hợp đã ghép';
const disciplineName = 'Toán đối chiếu lịch';
const tutorName = 'Gia sư đối chiếu lịch tổng hợp';
const timetablePath = { learner: '/learner/schedule', tutor: '/tutor/timetable' };
const contexts = [];
let browser, live, learner, tutor, otherTutor, openClass, matchedClass, requestId, lessons;

async function session(role, name, phone) {
  const actor = await seedAccount(live.profile.operator, role, name, phone);
  const context = await browser.newContext({
    baseURL: live.origin, timezoneId: 'Asia/Ho_Chi_Minh', viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  contexts.push(context);
  await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  const headers = await signIn(page, actor, role, role === 'learner' ? '/learner/my-classes' : '/tutor/classes');
  return { ...actor, page, headers };
}

async function post(actor, path, data) {
  const csrf = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
  expect(csrf.status()).toBe(200);
  const { csrfToken } = await csrf.json();
  const result = await actor.page.request.post(path, {
    headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': csrfToken },
    data: { operationId: randomUUID(), ...data },
  });
  const body = await result.json();
  expect(result.ok(), body.code).toBe(true);
  return body;
}

async function createClasses(db) {
  const { rows: [{ id: disciplineId }] } = await db.query(
    "INSERT INTO public.disciplines(name,slug,level_scheme) VALUES($1,'s2-desktop-classes','academic') RETURNING id", [disciplineName]);
  const { rows: [{ id: levelId }] } = await db.query(
    "INSERT INTO public.education_levels(name,code) VALUES('Cấp học tổng hợp','S2_DESKTOP_CLASSES') RETURNING id");
  const offeringId = randomUUID();
  await db.query('BEGIN');
  try {
    await db.query(`INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,description,session_minutes,status)
      VALUES($1,$2,$3,'Gói học đối chiếu lịch','Gói học tổng hợp để đối chiếu lịch chính thức.',45,'active')`, [offeringId, tutor.tutorId, disciplineId]);
    await db.query('INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES ($1,180000)', [offeringId]);
    await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES ($1,'online')", [offeringId]);
    await db.query('INSERT INTO public.tutor_offering_education_levels(offering_id,education_level_id) VALUES ($1,$2)', [offeringId, levelId]);
    await db.query(`INSERT INTO tnm_private.offering_schedule_proposals(offering_id,weekday,starts_local,timezone,revision)
      VALUES ($1,2,'17:00','Asia/Ho_Chi_Minh',1)`, [offeringId]);
    await db.query('COMMIT');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
  const classPayload = {
    disciplineId, educationLevelIds: [levelId], format: 'online', feePerSessionMinor: '180000', sessionMinutes: 45,
    schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday: 2, startsAt: '17:00' }] },
    learningGoal: 'Luyện các bài tổng hợp trong 4 tuần theo thời khóa biểu.',
  };
  openClass = await post(learner, '/api/classes', { title: openTitle, ...classPayload });
  matchedClass = await post(learner, '/api/classes', { title: matchedTitle, ...classPayload });
  await db.query('INSERT INTO tnm_private.wallet_sandbox_users(user_id) VALUES ($1),($2)', [learner.id, tutor.id]);
  await db.query(`INSERT INTO public.financial_accounts(owner_user_id,account_type,currency)
    VALUES($1,'user_available','VND') ON CONFLICT DO NOTHING`, [learner.id]);
  const deposit = randomUUID();
  await db.query(`SELECT tnm_private.wallet_sandbox_post('deposit',$2,
    (SELECT id FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type='payment_clearing' AND currency='VND'),
    (SELECT id FROM public.financial_accounts WHERE owner_user_id=$1 AND account_type='user_available' AND currency='VND'),
    720000,$3)`, [learner.id, deposit, 's2-desktop-classes-' + deposit]);
  const path = `/api/classes/${matchedClass.id}/applications`;
  const application = await post(tutor, path, { offeringId });
  const receipt = await post(learner, `${path}/${application.id}/accept`, { paymentConsent: true });
  requestId = receipt.requestId;
  const loadLessons = async () => (await db.query(`SELECT id,starts_at,ends_at,status FROM public.lessons
    WHERE request_id=$1 ORDER BY starts_at,id`, [requestId])).rows;
  await expect.poll(async () => (await loadLessons()).length, { timeout: 25_000 }).toBe(4);
  lessons = await loadLessons();
}

before(async () => {
  globalThis.fetch = (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== '127.0.0.1') throw new Error('Class fixture denied outbound request');
    return nativeFetch(input, options);
  };
  live = await startLiveBackend(startPortableAuthProfile);
  const db = live.profile.operator;
  await seedPolicies(db);
  browser = await browserFixture();
  [learner, tutor, otherTutor] = await Promise.all([
    session('learner', 'Học viên đối chiếu lịch tổng hợp', 571),
    session('tutor', tutorName, 572),
    session('tutor', 'Gia sư ngoài phạm vi tổng hợp', 573),
  ]);
  await createClasses(db);
  trackRouteSse();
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

test('DF-01 desktop recruiting cards and details show no assigned Tutor or Lessons', { timeout: 45000 }, async () => {
  const { page } = learner;
  await page.reload();
  await expect(page.locator('.learner-owned-card')).toHaveCount(2);
  const openCard = page.getByRole('article').filter({ has: page.getByRole('link', { name: openTitle, exact: true }) });
  await expect(openCard).toContainText('Chưa chốt gia sư');
  await expect(openCard.getByRole('progressbar')).toHaveCount(0);
  await openCard.getByRole('link', { name: openTitle, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/learner/classes/${openClass.id}$`));
  await expect(page.getByText('Chưa chốt gia sư', { exact: true })).toBeVisible();
  await expect(page.locator('.session-milestone-node')).toHaveCount(0);
});

test('LRN-27 and LRN-40 desktop funded class cards agree with the class detail after reload', { timeout: 45000 }, async () => {
  const { page } = learner;
  await page.goto('/learner/my-classes');
  const matchedCard = page.getByRole('article').filter({ has: page.getByRole('link', { name: matchedTitle, exact: true }) });
  await expect(matchedCard.getByRole('progressbar')).toHaveAttribute('max', '4');
  await expect(matchedCard).toContainText(tutorName);
  await matchedCard.getByRole('link', { name: matchedTitle, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/learner/classes/${matchedClass.id}$`));
  await page.reload();
  await expect(page.locator('.session-scrubber-badge')).toContainText('0 / 4 buổi hoàn tất');
  await expect(page.locator('.session-milestone-node')).toHaveCount(4);
});

test('LRN-28 LRN-40 TUT-13 official schedules open all four funded lessons in server order', { timeout: 90000 }, async () => {
  expect(lessons.map(lesson => lesson.status)).toEqual(Array(4).fill('scheduled'));
  expect(lessons.slice(1).map((lesson, index) => lesson.starts_at - lessons[index].starts_at)).toEqual(Array(3).fill(7 * 86400_000));
  expect(lessons.map(lesson => lesson.ends_at - lesson.starts_at)).toEqual(Array(4).fill(45 * 60000));
  for (const [role, actor] of [['learner', learner], ['tutor', tutor]]) {
    const { page } = actor;
    const calls = [];
    const collect = request => calls.push(new URL(request.url()));
    page.on('request', collect);
    try {
      await page.clock.setFixedTime(lessons[0].starts_at);
      await page.goto(timetablePath[role]);
      for (const [index, lesson] of lessons.entries()) {
        const lessonDay = lesson.starts_at.toISOString().slice(0, 10);
        const timeline = page.locator('.weekly-timeline');
        const event = timeline.getByRole('button', { name: new RegExp(`${disciplineName}.*${lessonDay}`) });
        await expect(event).toHaveCount(1);
        await event.click();
        const dialog = page.getByRole('dialog');
        await expect(dialog).toBeVisible();
        await expect(dialog).toContainText('17:00');
        await dialog.getByRole('button', { name: /Đóng/ }).click();
        if (index < lessons.length - 1) await page.getByRole('button', { name: 'Tuần sau' }).click();
      }
      expect(calls.some(url => url.pathname === '/api/lessons' && url.searchParams.has('from') && url.searchParams.has('to'))).toBe(true);
      expect(calls.some(url => /\/api\/.*(?:availability|conversations|commercial-offers)(?:\/|$)/.test(url.pathname))).toBe(false);
    } finally { page.off('request', collect); }
  }
});

test('LRN-29 desktop Learner can follow a timetable event to the same Lesson and reopen its link', { timeout: 45000 }, async () => {
  const { page } = learner;
  const lesson = lessons[1];
  const lessonDay = lesson.starts_at.toISOString().slice(0, 10);
  await page.clock.setFixedTime(lesson.starts_at);
  await page.goto(timetablePath.learner);
  await page.locator('.weekly-timeline').getByRole('button', { name: new RegExp(`${disciplineName}.*${lessonDay}`) }).click();
  const link = page.getByRole('dialog').getByRole('link', { name: /Mở chi tiết lớp học/ });
  await expect(link).toHaveAttribute('href', new RegExp(`^/learner/classes/(${matchedClass.id}|${requestId})\\?lesson=${lesson.id}$`));
  await link.click();
  await expect(page.locator('.session-scrubber-current-label')).toContainText('Buổi 2 / 4');
  await page.reload();
  await expect(page.locator('.session-scrubber-current-label')).toContainText('Buổi 2 / 4');
  await page.getByRole('button', { name: 'Buổi 3', exact: true }).click();
  await expect(page.locator('.session-scrubber-current-label')).toContainText('Buổi 3 / 4');
});

test('WEB-052 WEB-053 TUT-12 desktop Tutor list opens funded class detail after reload and excludes other Tutor', { timeout: 45000 }, async () => {
  await tutor.page.goto('/tutor/classes');
  const cardLink = tutor.page.getByRole('link', { name: 'Quản lý lớp & Nhật ký học tập' });
  await expect(cardLink).toHaveCount(1);
  const href = await cardLink.getAttribute('href');
  expect(href).toMatch(/^\/tutor\/classes\//);
  await cardLink.click();
  await tutor.page.reload();
  await expect(tutor.page.getByRole('progressbar', { name: 'Tiến độ lớp học' })).toHaveAttribute('max', '4');
  const timeline = tutor.page.locator('.tutor-lesson-milestones');
  await expect(timeline.getByRole('tab')).toHaveCount(4);
  for (const tab of await timeline.getByRole('tab').all()) {
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
  }
  await otherTutor.page.goto(href);
  await expect(otherTutor.page.getByRole('link', { name: 'Về danh sách lớp dạy' })).toBeVisible();
  await expect(otherTutor.page.locator('.tutor-lesson-milestones')).toHaveCount(0);
});

// Append to s2-desktop-classes.live.test.mjs. These tests reuse its isolated funded/open fixture.
const routeSseStarts = [];
const sseWindowMs = 61_000;

function trackRouteSse() {
  // The fixture signed all three roles in before this hook. Reserve those starts in the current window.
  routeSseStarts.push(...Array(3).fill(Date.now()));
  for (const actor of [learner, tutor, otherTutor]) {
    actor.page.on('request', request => {
      if (new URL(request.url()).pathname === '/api/auth/realtime') routeSseStarts.push(Date.now());
    });
  }
}

async function paceRoute() {
  const active = routeSseStarts.filter(start => Date.now() - start < sseWindowMs);
  if (active.length >= 5) {
    // SSE native IP bucket permits six GETs/minute. Keep one slot for reconnection.
    const wait = active.at(-5) + sseWindowMs - Date.now();
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
  }
}

const classRoute = id => '/learner/classes/' + id;
const learnerDashboardRoute = '/learner/dashboard';
const tutorListRoute = '/tutor/classes';
const classSource = id => '/api/classes/' + id;
const requestSource = () => '/api/requests/' + requestId;
const lessonSource = '/api/lessons';
const fundingProgressLink = page => page.getByRole('link', { name: 'Quản lý lớp & Nhật ký học tập' });
const fixtureClassIds = () => [requestId, ...lessons.map(lesson => lesson.id)];

async function desktopRoute(page, id, path, reload, sources, inspect) {
  await paceRoute();
  const responses = [];
  const errors = [];
  const pageErrors = [];
  const blockedExternal = new Set();
  const browserFailure = request => {
    if (new URL(request.url()).origin !== live.origin) blockedExternal.add(request.url());
  };
  const consoleError = message => {
    if (message.type() === 'error') errors.push({ text: message.text(), url: message.location().url });
  };
  const pageError = error => pageErrors.push(error.message);
  const record = response => {
    const url = new URL(response.url());
    if (url.origin === live.origin && url.pathname.startsWith('/api/')) responses.push({ url, response });
  };
  page.on('response', record);
  page.on('console', consoleError);
  page.on('pageerror', pageError);
  page.on('requestfailed', browserFailure);
  try {
    const navigation = reload ? await page.reload() : await page.goto(path);
    expect(navigation.status(), id + ' HTML').toBe(200);
    await expect(page).toHaveURL(live.origin + path);
    const main = page.getByRole('main');
    await expect(main).toBeVisible();
    for (const source of sources) {
      await expect.poll(() => responses.some(entry => entry.url.pathname === source
        && entry.response.request().method() === 'GET' && entry.response.status() === 200),
        { message: `${id} expects a successful same-origin GET ${source.replace(/\/[^/]{36}$/, '/:id')}` }).toBe(true);
    }
    await inspect(main, responses);
    expect(await page.evaluate(() => ({
      viewport: window.innerWidth, height: window.innerHeight, width: document.documentElement.scrollWidth,
    }))).toMatchObject({ viewport: 1440, height: 900, width: 1440 });
    expect(responses.filter(entry => entry.response.status() >= 400).map(entry => ({
      path: entry.url.pathname, status: entry.response.status(),
    }))).toEqual([]);
    expect(errors.filter(entry => !(blockedExternal.has(entry.url) && /^Failed to load resource: net::ERR_(?:FAILED|ABORTED)$/.test(entry.text)))).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    page.off('response', record);
    page.off('console', consoleError);
    page.off('pageerror', pageError);
    page.off('requestfailed', browserFailure);
  }
}

async function checkRoleBoundary(path, deniedActor, redirect, target) {
  const guestContext = await browser.newContext({
    baseURL: live.origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  try {
    await guestContext.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
    const guest = await guestContext.newPage();
    await guest.goto(path);
    await expect(guest).toHaveURL(url => url.pathname === '/login' && url.searchParams.get('redirect') === path);
    await expect(guest.getByRole('button', { name: 'Đăng nhập', exact: true })).toBeVisible();
    await expect(target(guest)).toHaveCount(0);
  } finally { await guestContext.close(); }
  await paceRoute();
  await deniedActor.page.goto(path);
  await expect(deniedActor.page).toHaveURL(live.origin + redirect);
  await expect(target(deniedActor.page)).toHaveCount(0);
}

async function assertOrderedLessons(responses, select = () => true) {
  const endpoint = responses.find(entry => entry.url.pathname === lessonSource
    && select(entry.url.searchParams) && entry.response.status() === 200);
  expect(endpoint, 'authorized Lesson read').toBeDefined();
  const result = await endpoint.response.json();
  const records = result.data.filter(lesson => lesson.request_id === requestId);
  const expected = endpoint.url.searchParams.get('order') === 'asc' ? lessons : [...lessons].reverse();
  expect(records.map(lesson => lesson.id)).toEqual(expected.map(lesson => lesson.id));
  expect(records.map(lesson => Date.parse(lesson.starts_at))).toEqual(expected.map(lesson => lesson.starts_at.getTime()));
  expect(records.map(lesson => lesson.status)).toEqual(['scheduled', 'scheduled', 'scheduled', 'scheduled']);
}

test('WEB-028 Learner desktop opens every seeded class with same-origin reads, fixed geometry and reload', { timeout: 190000 }, async () => {
  const page = learner.page;
  const recruiting = classRoute(openClass.id);
  const matched = classRoute(matchedClass.id);
  await checkRoleBoundary(recruiting, tutor, '/tutor/dashboard', tab => tab.getByRole('heading', { name: openTitle, exact: true }));
  for (const reload of [false, true]) {
    await desktopRoute(page, 'WEB-028', recruiting, reload, [classSource(openClass.id)], async (main, responses) => {
      await expect(main.getByRole('heading', { name: openTitle, exact: true })).toBeVisible();
      await expect(main.getByText('Chưa chốt gia sư', { exact: true })).toBeVisible();
      await expect(main.locator('.session-milestone-node')).toHaveCount(0);
      expect(responses.some(entry => entry.url.pathname === lessonSource || entry.url.pathname.startsWith('/api/requests/'))).toBe(false);
    });
  }
  for (const reload of [false, true]) {
    await desktopRoute(page, 'WEB-028', matched, reload, [classSource(matchedClass.id), requestSource(), lessonSource], async (main, responses) => {
      await expect(main.getByRole('heading', { name: matchedTitle, exact: true })).toBeVisible();
      await expect(main.locator('.session-scrubber-badge')).toHaveText('0 / 4 buổi hoàn tất');
      await expect(main.locator('.session-milestone-node')).toHaveCount(4);
      await assertOrderedLessons(responses, params => params.get('requestId') === requestId);
      for (const [index] of lessons.entries()) {
        const ordinal = index + 1;
        const session = main.getByRole('button', { name: 'Buổi ' + ordinal, exact: true });
        await expect(session.locator('.session-milestone-status')).toHaveText('Đã xác nhận');
        await session.click();
        await expect(main.locator('.session-scrubber-current-label')).toContainText('Buổi ' + ordinal + ' / 4');
      }
    });
  }
  console.log('WEB-028 desktop PASS: DF-01 open class, all four funded sessions, access, native reads and F5');
});

test('WEB-029 Learner desktop restores the funded active class and counts after F5', { timeout: 190000 }, async () => {
  const page = learner.page;
  const active = tab => tab.getByRole('region', { name: 'Lớp bạn đang theo học' });
  await checkRoleBoundary(learnerDashboardRoute, tutor, '/tutor/dashboard', active);
  for (const reload of [false, true]) {
    await desktopRoute(page, 'WEB-029', learnerDashboardRoute, reload,
      ['/api/learners/me/profile', '/api/users/me/saved-offerings', '/api/classes', lessonSource], async (_main, responses) => {
        const region = active(page);
        await expect(region).toBeVisible();
        const cards = region.locator('.bento-active-class-card');
        await expect(cards).toHaveCount(1);
        await expect(cards.first()).toHaveAttribute('href', classRoute(matchedClass.id));
        await expect(cards.first()).toContainText(tutorName);
        await expect(cards.first()).toContainText('0/4 buổi đã hoàn thành');
        await expect(region.getByText(openTitle, { exact: true })).toHaveCount(0);
        await assertOrderedLessons(responses);
      });
  }
  await active(page).locator('.bento-active-class-card').click();
  await expect(page).toHaveURL(live.origin + classRoute(matchedClass.id));
  await expect(page.locator('.session-scrubber-badge')).toHaveText('0 / 4 buổi hoàn tất');
  console.log('WEB-029 desktop PASS: role, native class and Lesson reads, F5 and matching class counts');
});

test('WEB-052 Tutor desktop restores only the owned funded class after F5 and opens every session', { timeout: 190000 }, async () => {
  const page = tutor.page;
  let detailPath;
  await checkRoleBoundary(tutorListRoute, learner, '/learner/search', fundingProgressLink);
  for (const reload of [false, true]) {
    await desktopRoute(page, 'WEB-052', tutorListRoute, reload, [lessonSource], async (main, responses) => {
      await expect(fundingProgressLink(main)).toHaveCount(1);
      const href = await fundingProgressLink(main).getAttribute('href');
      expect(fixtureClassIds().map(id => tutorListRoute + '/' + id)).toContain(href);
      if (reload) expect(href).toBe(detailPath);
      detailPath = href;
      await expect(main.getByText(openTitle, { exact: true })).toHaveCount(0);
      const progress = main.getByRole('progressbar', { name: /^Tiến độ lớp / });
      await expect(progress).toHaveAttribute('max', '4');
      await expect(progress).toHaveAttribute('value', '0');
      await assertOrderedLessons(responses);
    });
  }
  await fundingProgressLink(page).click();
  await expect(page).toHaveURL(live.origin + detailPath);
  const milestones = page.locator('.tutor-lesson-milestones').getByRole('tab');
  await expect(milestones).toHaveCount(4);
  for (const tab of await milestones.all()) {
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
  }
  await desktopRoute(otherTutor.page, 'WEB-052 owner scope', tutorListRoute, false, [lessonSource], async (main, responses) => {
    await expect(fundingProgressLink(main)).toHaveCount(0);
    const source = responses.find(entry => entry.url.pathname === lessonSource);
    expect((await source.response.json()).data).toEqual([]);
  });
  console.log('WEB-052 desktop PASS: owner scope, learner/guest boundary, all four Lessons and F5');
});
