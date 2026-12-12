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

function loadLocalOnly(route) {
  const url = new URL(route.request().url());
  if (url.origin === live.origin) return route.continue();
  if (url.origin === 'https://fonts.googleapis.com' && url.pathname === '/css2') {
    return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
  }
  return route.abort();
}

async function session(role, name, phone) {
  const actor = await seedAccount(live.profile.operator, role, name, phone);
  const context = await browser.newContext({
    baseURL: live.origin, timezoneId: 'Asia/Ho_Chi_Minh', viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  contexts.push(context);
  await context.route('**/*', loadLocalOnly);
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
  expect(result.ok(), JSON.stringify({ path, status: result.status(), code: body.code, message: body.message })).toBe(true);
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
  learner = await session('learner', 'Học viên đối chiếu lịch tổng hợp', 571);
  tutor = await session('tutor', tutorName, 572);
  otherTutor = await session('tutor', 'Gia sư ngoài phạm vi tổng hợp', 573);
  await createClasses(db);
  const lessonIds = new Set(lessons.map(lesson => lesson.id));
  await tutor.page.route(url => {
    const [, , source, id, read] = url.pathname.split('/');
    return url.origin === live.origin && !url.search && source === 'lessons' && lessonIds.has(id)
      && ['completion', 'no-show'].includes(read) && url.pathname === `/api/lessons/${id}/${read}`;
  }, route => {
    const request = route.request();
    const headers = request.headers();
    if (request.method() !== 'GET' || headers['x-account-id'] !== tutor.id
      || headers['x-account-context'] !== tutor.headers['X-Account-Context']) return route.fallback();
    const [, , , lessonId, read] = new URL(request.url()).pathname.split('/');
    const json = read === 'completion' ? {
      lessonId, status: 'scheduled', report: null, submittedAt: null, evidence: [], assessment: null,
      dispute: null, canonicalAppeal: null, escrow: null, financialWindow: null, completionWindow: null,
      teachingOutcome: null, attendance: null,
    } : { lessonId, decisions: [], appeals: [] };
    return route.fulfill({ json, headers: { 'cache-control': 'private, no-store' } });
  });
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

// Append to a scratch copy of s2-desktop-classes.live.test.mjs. Its hooks provide the same DB, accounts, and four funded lessons.
test('WEB-050 WEB-053 API-mode desktop checks alias, reload, scoped rendering and every funded Lesson', { timeout: 220_000 }, async () => {
  const alias = '/tutor/availability';
  const { page } = tutor;
  const guestContext = await browser.newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  contexts.push(guestContext);
  await guestContext.route('**/*', loadLocalOnly);
  const guest = await guestContext.newPage();
  const streamStarts = Array(3).fill(Date.now());
  const paceNavigation = async () => {
    const windowMs = 61_000;
    const admitted = streamStarts.filter(start => start > Date.now() - windowMs);
    if (admitted.length >= 5) {
      await new Promise(resolve => setTimeout(resolve, Math.max(1, admitted.at(-5) + windowMs - Date.now())));
    }
  };
  const routes = [page, guest, learner.page, otherTutor.page].map(actorPage => {
    const requests = [];
    const expectedHttpErrors = new Set();
    const consoleErrors = [];
    const pageErrors = [];
    const listeners = {
      request: request => {
        const { pathname, searchParams } = new URL(request.url());
        if (pathname === '/api/auth/realtime') streamStarts.push(Date.now());
        const headers = request.headers();
        requests.push({ pathname, searchParams, actorId: headers['x-account-id'], scoped: Boolean(headers['x-account-context']) });
      },
      response: response => {
        const path = new URL(response.url()).pathname;
        if (response.status() === 401 && ['/api/auth/me', '/api/auth/refresh'].includes(path)) expectedHttpErrors.add(response.url());
        // Native ownership denial has an API response and is also intentionally rendered as a no-access UI.
        if (actorPage === otherTutor.page && response.status() === 404 && /^\/api\/(?:requests|classes)\//.test(path)) {
          expectedHttpErrors.add(response.url());
        }
      },
      console: message => {
        if (message.type() === 'error') consoleErrors.push({ location: message.location().url, text: message.text() });
      },
      pageerror: error => pageErrors.push(error.name),
    };
    for (const [event, listener] of Object.entries(listeners)) actorPage.on(event, listener);
    return { requests, expectedHttpErrors, consoleErrors, pageErrors,
      stop: () => { for (const [event, listener] of Object.entries(listeners)) actorPage.off(event, listener); } };
  });

  const verifyDesktop = async actorPage => {
    expect(await actorPage.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight,
      horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth }))).toEqual({ width: 1440, height: 900, horizontalOverflow: false });
  };

  try {
    await paceNavigation();
    await page.goto('/tutor/classes');
    const classLink = page.getByRole('link', { name: 'Quản lý lớp & Nhật ký học tập' });
    await expect(classLink).toHaveCount(1);
    const detail = await classLink.getAttribute('href');
    expect(detail).toMatch(/^\/tutor\/classes\/[a-f0-9-]{36}$/);
    expect(lessons.map(lesson => lesson.status)).toEqual(Array(4).fill('scheduled'));
    expect(lessons.slice(1).map((lesson, index) => lesson.starts_at - lessons[index].starts_at)).toEqual(Array(3).fill(7 * 86400_000));
    await page.clock.setFixedTime(new Date(lessons[0].starts_at.getTime() - 60 * 60_000));

    for (const reload of [false, true]) {
      await paceNavigation();
      const start = routes[0].requests.length;
      const response = reload ? await page.reload() : await page.goto(alias);
      expect(response.status()).toBe(200);
      await expect(page).toHaveURL(url => url.pathname === timetablePath.tutor);
      const schedule = page.getByRole('region', { name: 'Thời khóa biểu giảng dạy chính thức' });
      await expect(schedule).toBeVisible();
      await expect(schedule.getByRole('alert')).toHaveCount(0);
      await expect(schedule.locator('.timetable-kpi-card--coral')).toContainText('1 buổi');
      await expect(schedule.locator('.timetable-kpi-card--sky')).toContainText('1 buổi');
      await expect(schedule.locator('.timetable-kpi-card--lime')).toContainText('0 buổi');
      await expect.poll(() => routes[0].requests.slice(start).some(row => row.pathname === '/api/lessons'
        && row.searchParams.has('from') && row.searchParams.has('to') && row.scoped && row.actorId === tutor.id)).toBe(true);
      await verifyDesktop(page);
    }

    for (const [index, lesson] of lessons.entries()) {
      const day = lesson.starts_at.toISOString().slice(0, 10);
      const event = page.locator('.weekly-timeline').getByRole('button', { name: new RegExp(`${disciplineName}.*${day}`) });
      await expect(event).toHaveCount(1);
      await event.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toContainText('17:00');
      await expect(dialog.getByRole('link', { name: 'Mở chi tiết lớp học' })).toHaveAttribute('href', `/tutor/classes/${lesson.id}`);
      await dialog.getByRole('button', { name: /Đóng/ }).click();
      if (index + 1 < lessons.length) await page.getByRole('button', { name: 'Tuần sau' }).click();
    }

    for (const reload of [false, true]) {
      await paceNavigation();
      const response = reload ? await page.reload() : await page.goto(detail);
      expect(response.status()).toBe(200);
      await expect(page).toHaveURL(url => url.pathname === detail);
      const progress = page.getByRole('progressbar', { name: 'Tiến độ lớp học' });
      await expect(progress).toHaveAttribute('max', '4');
      await expect(progress).toHaveAttribute('value', '0');
      const milestones = page.locator('.tutor-lesson-milestones');
      await expect(milestones.getByRole('tab')).toHaveCount(4);
      for (const [index, tab] of (await milestones.getByRole('tab').all()).entries()) {
        await expect(tab).toHaveAccessibleName(`Buổi ${index + 1}`);
        await tab.click();
        await expect(tab).toHaveAttribute('aria-selected', 'true');
      }
      await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
      await verifyDesktop(page);
    }

    for (const path of [alias, detail]) {
      for (const [actorPage, trace] of [[guest, routes[1]], [learner.page, routes[2]]]) {
        await paceNavigation();
        const start = trace.requests.length;
        await actorPage.goto(path);
        await expect(actorPage).toHaveURL(url => actorPage === guest
          ? url.pathname === '/login' && url.searchParams.get('redirect') === path : url.pathname === '/learner/search');
        await expect(actorPage.getByRole('region', { name: 'Thời khóa biểu giảng dạy chính thức' })).toHaveCount(0);
        await expect(actorPage.locator('.tutor-lesson-milestones')).toHaveCount(0);
        expect(trace.requests.slice(start).filter(row => row.pathname.startsWith('/api/tutors/me/')
          || row.pathname === '/api/lessons' && row.searchParams.has('from') && row.searchParams.has('to'))).toEqual([]);
      }
    }
    await paceNavigation();
    await otherTutor.page.goto(detail);
    await expect(otherTutor.page.getByRole('link', { name: 'Về danh sách lớp dạy' })).toBeVisible();
    await expect(otherTutor.page.getByRole('progressbar', { name: 'Tiến độ lớp học' })).toHaveCount(0);
    await expect(otherTutor.page.locator('.tutor-lesson-milestones')).toHaveCount(0);

    expect(lessons.map(lesson => lesson.ends_at - lesson.starts_at)).toEqual(Array(4).fill(45 * 60000));
    expect(routes[0].requests.filter(row => /\/api\/.*(?:availability|conversations|commercial-offers)(?:\/|$)/.test(row.pathname))).toEqual([]);
    for (const trace of routes) {
      expect(trace.pageErrors).toEqual([]);
      expect(trace.consoleErrors.filter(({ location, text }) => !text.startsWith('Failed to load resource:')
        || !trace.expectedHttpErrors.has(location))).toEqual([]);
    }
    console.log('WEB-050 WEB-053 desktop PASS: 1440×900, alias/F5, scoped lessons, 4/4 timetable events, 4/4 class tabs, guest/wrong role/other Tutor denied');
  } finally {
    for (const trace of routes) trace.stop();
  }
});

