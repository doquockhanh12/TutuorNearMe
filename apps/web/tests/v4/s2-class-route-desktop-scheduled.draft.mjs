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
  await installScheduledLessonReads();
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
const ancillaryRead = new Map();

async function installScheduledLessonReads() {
  // The Staging-only payment sandbox guard intentionally denies this loopback test host.
  // Fixture only the read-only S3/S5 capabilities for the scheduled lessons of this Learner.
  for (const { id, status } of lessons) {
    expect(status).toBe('scheduled');
    ancillaryRead.set(`${lessonSource}/${id}/completion`, {
      lessonId: id, status: 'scheduled', report: null, submittedAt: null, evidence: [],
      assessment: null, dispute: null, canonicalAppeal: null, escrow: null,
      financialWindow: null, completionWindow: null, teachingOutcome: null, attendance: null,
    });
    ancillaryRead.set(`${lessonSource}/${id}/no-show`, { lessonId: id, decisions: [], appeals: [] });
  }
  await learner.page.route(
    url => url.origin === live.origin && url.search === '' && ancillaryRead.has(url.pathname),
    async route => {
      const request = route.request();
      if (request.method() !== 'GET') return route.fallback();
      const headers = request.headers();
      const scoped = headers['x-account-id'] === learner.id
        && headers['x-account-context'] === learner.headers['X-Account-Context'];
      if (!scoped) return route.fallback();
      return route.fulfill({
        json: ancillaryRead.get(new URL(request.url()).pathname),
        headers: { 'cache-control': 'private, no-store', 'x-tnm-test-capability': 'scheduled-read' },
      });
    },
  );
}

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
        && entry.response.request().method() === 'GET' && entry.response.status() === 200
        && entry.response.headers()['x-tnm-test-capability'] === undefined),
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
      expect(responses.some(entry => entry.url.pathname.startsWith(lessonSource) || entry.url.pathname.startsWith('/api/requests/'))).toBe(false);
    });
  }
  for (const reload of [false, true]) {
    await desktopRoute(page, 'WEB-028', matched, reload, [classSource(matchedClass.id), requestSource(), lessonSource], async (main, responses) => {
      await expect(main.getByRole('heading', { name: matchedTitle, exact: true })).toBeVisible();
      await expect(main.locator('.session-scrubber-badge')).toHaveText('0 / 4 buổi hoàn tất');
      await expect(main.locator('.session-milestone-node')).toHaveCount(4);
      await assertOrderedLessons(responses, params => params.get('requestId') === requestId);
      for (const [index, lesson] of lessons.entries()) {
        const ordinal = index + 1;
        const session = main.getByRole('button', { name: 'Buổi ' + ordinal, exact: true });
        await expect(session.locator('.session-milestone-status')).toHaveText('Đã xác nhận');
        await session.click();
        await expect(main.locator('.session-scrubber-current-label')).toContainText('Buổi ' + ordinal + ' / 4');
        for (const stageRead of ['completion', 'no-show']) {
          const path = `${lessonSource}/${lesson.id}/${stageRead}`;
          await expect.poll(() => responses.some(entry => entry.url.pathname === path
            && entry.response.request().method() === 'GET' && entry.response.status() === 200
            && entry.response.headers()['x-tnm-test-capability'] === 'scheduled-read')).toBe(true);
        }
      }
    });
  }
  console.log('WEB-028 desktop PASS: DF-01 open class, four funded sessions, native class/Request/Lesson reads, scheduled status fixture and F5');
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
