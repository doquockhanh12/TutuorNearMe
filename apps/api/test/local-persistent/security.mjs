import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { decodeJwt } from 'jose';
import { loadContext, pool } from './runtime.mjs';
import { readAccounts } from './accounts.mjs';
import { startApi } from './api.mjs';
import { runFinanceSecurity } from './finance.spec.mjs';

const ctx = await loadContext();
ctx.users = readAccounts(ctx);
const admin = pool(ctx), runtime = pool(ctx, { runtime: true });
const results = [], calls = [];
const { app, base } = await startApi(ctx);
async function check(name, fn) {
  try { await fn(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', error: String(error.message).replace(/postgres(?:ql)?:\/\/\S+/g, '[database URL]').slice(0, 260) }); }
}
async function login(account, password = account.password) {
  const response = await fetch(`${ctx.authUrl}/token?grant_type=password`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: account.email, password }),
  });
  const body = await response.json();
  calls.push({ endpoint: 'LOCAL AUTH /token?grant_type=password', actor: account.email,
    expected: password === account.password ? 200 : 400, actual: response.status, code: body.error_code ?? body.code });
  assert.equal(response.status, password === account.password ? 200 : 400);
  return { ...account, token: body.access_token };
}
async function api(actor, method, path, body, expected = 200, headers = {}) {
  const response = await fetch(`${base}/api/${path}`, { method,
    headers: { ...(actor?.token ? { Authorization: `Bearer ${actor.token}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  let data; try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  calls.push({ endpoint: `${method} /api/${path}`, actor: actor?.email ?? 'anonymous', expected,
    actual: response.status, code: data?.code, requestId: data?.requestId });
  assert.equal(response.status, expected, `${method} ${path}: expected ${expected}, got ${response.status} (${data?.code ?? data?.error ?? 'no code'})`);
  return { body: data, response };
}
const account = email => { const value = ctx.users.find(user => user.email === email); assert.ok(value); return value; };
const shift = (time, minutes) => new Date(new Date(time).getTime() + minutes * 60000).toISOString();
let learner, outsider, tutor, otherTutor, math, english, firstLesson;
let day = new Date((await admin.query(`SELECT greatest(now()+interval '250 days',
  coalesce((SELECT max(ends_at)+interval '7 days' FROM public.tutor_availability_slots),now()),
  coalesce((SELECT max(ends_at)+interval '7 days' FROM public.lessons),now())) AS starts_at`)).rows[0].starts_at);
day.setUTCHours(11, 0, 0, 0);
const next = () => { day = new Date(day.getTime() + 86400000); return { startsAt: day.toISOString(), endsAt: shift(day, 120) }; };
async function available(intervals) {
  const from = intervals[0].startsAt, to = shift(intervals.at(-1).endsAt, 1);
  const current = (await api(tutor, 'GET', `tutors/me/availability?from=${from}&to=${to}`)).body;
  const saved = (await api(tutor, 'PUT', 'tutors/me/availability', {
    from, to, expectedRevision: current.availability_revision, slots: intervals,
  })).body;
  return intervals.map(interval => {
    const slot = saved.slots.find(row => row.status === 'available' && row.starts_at === interval.startsAt && row.ends_at === interval.endsAt);
    assert.ok(slot, 'Published slot missing'); return { ...interval, id: slot.id };
  });
}
async function propose(offering, slots, who = learner) {
  const input = { operationId: randomUUID(), offeringId: offering.id, availabilitySlotIds: slots.map(slot => slot.id), format: 'online' };
  return { input, body: (await api(who, 'POST', 'requests', input, 201)).body };
}
const booked = async id => (await admin.query(`SELECT id,starts_at,ends_at,fee_per_session_minor::text AS fee
  FROM public.lessons WHERE request_id=$1 ORDER BY starts_at`, [id])).rows;
const slotState = async id => (await admin.query('SELECT status FROM public.tutor_availability_slots WHERE id=$1', [id])).rows[0].status;
async function unchanged(query, values, fn) {
  const before = (await admin.query(query, values)).rows, firstCall = calls.length; await fn();
  assert.deepEqual((await admin.query(query, values)).rows, before, 'Denied request changed DB state');
  for (const call of calls.slice(firstCall)) call.databaseChanged = false;
}

try {
  await check('Runtime DB is restricted tnm_backend; private Auth/KYC inaccessible', async () => {
    const role = (await runtime.query('SELECT current_user,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user')).rows[0];
    assert.deepEqual(role, { current_user: 'tnm_backend', rolsuper: false, rolbypassrls: false });
    for (const sql of ['SELECT * FROM auth.users LIMIT 1', 'SELECT document_number_ciphertext FROM public.user_identity_documents LIMIT 1']) {
      await assert.rejects(runtime.query(sql), error => error.code === '42501');
    }
  });
  await check('Real GoTrue password login and wrong-password rejection', async () => {
    learner = await login(account('learner01@example.test')); outsider = await login(account('learner02@example.test'));
    tutor = await login(account('tutor01@example.test')); otherTutor = await login(account('tutor02@example.test'));
    await login(account('learner01@example.test'), 'Definitely-Wrong-Password!42');
    await api(learner, 'GET', 'users/me/profile');
  });
  await check('Unverified Learner lists Tutors but cannot read detail/availability; DB unchanged', async () => {
    const unverified = await login(account('learner08@example.test'));
    await api(unverified, 'GET', 'tutors');
    await unchanged('SELECT identity_verification_status,status FROM public.users WHERE id=$1', [unverified.userId], async () => {
      await api(unverified, 'GET', `tutors/${tutor.tutorId}`, undefined, 403);
      await api(unverified, 'GET', `tutors/${tutor.tutorId}/availability?from=${day.toISOString()}&to=${shift(day, 1440)}`, undefined, 403);
    });
  });
  await check('Client cannot PATCH identity/approval/admin or forge provider evidence', async () => {
    await unchanged('SELECT role,identity_verification_status,status FROM public.users WHERE id=$1', [learner.userId], async () => {
      await api(learner, 'PATCH', 'learners/me/profile', { role: 'admin', identity_verification_status: 'verified' }, 400);
      await api(learner, 'POST', 'identity/verification/start', { operationId: randomUUID(), nfc: true, liveness: true, cccd: 'NOT-A-REAL-DOCUMENT' }, 400);
    });
    await unchanged('SELECT moderation_status FROM public.tutor_profiles WHERE id=$1', [tutor.tutorId], async () => {
      await api(tutor, 'PATCH', 'tutors/me/profile', { moderation_status: 'approved', role: 'admin' }, 400);
    });
  });
  await check('Suspended, disabled, deactivated accounts denied without DB change', async () => {
    for (const status of ['suspended', 'disabled', 'deactivated']) {
      const who = await login(ctx.users.find(user => user.status === status));
      await unchanged('SELECT status FROM public.users WHERE id=$1', [who.userId], () => api(who, 'GET', 'wallet/me', undefined, 403));
      await unchanged('SELECT id,status FROM public.tutoring_requests WHERE learner_id=$1 ORDER BY id', [who.userId], () =>
        api(who, 'POST', 'requests', { operationId: randomUUID(), offeringId: randomUUID(), availabilitySlotIds: [randomUUID()], format: 'online' }, 403));
    }
  });
  await check('Unverified or unapproved Tutor cannot publish/apply', async () => {
    const post = (await admin.query("SELECT id FROM public.class_posts WHERE status='open' AND moderation_status='approved' LIMIT 1")).rows[0];
    assert.ok(post, 'Need open approved class');
    for (const email of ['tutor08@example.test', 'tutor13@example.test']) {
      const who = await login(account(email));
      const draft = (await admin.query("SELECT id FROM public.tutor_offerings WHERE tutor_id=$1 AND status='draft' LIMIT 1", [who.tutorId])).rows[0];
      assert.ok(draft, 'Need setup-only offering');
      const deniedStatus = who.kyc === 'verified' ? 409 : 403;
      await unchanged('SELECT status FROM public.tutor_offerings WHERE id=$1', [draft.id], () => api(who, 'POST', `tutors/me/offerings/${draft.id}/publish`, {}, deniedStatus));
      await unchanged('SELECT id,status FROM public.class_applications WHERE tutor_id=$1', [who.tutorId], () =>
        api(who, 'POST', `classes/${post.id}/applications`, { operationId: randomUUID(), offeringId: draft.id }, deniedStatus));
    }
  });
  await check('40 initial wallets are exact decimal strings; cross-account wallet reads rejected', async () => {
    const a = (await api(learner, 'GET', 'wallet/me')).body.data;
    const b = (await api(outsider, 'GET', 'wallet/me')).body.data;
    assert.equal(a[0].balance_minor, '30000000'); assert.equal(b[0].balance_minor, '30000000');
    assert.notEqual(a[0].financial_account_id, b[0].financial_account_id);
    await api(learner, 'GET', `wallet/me?userId=${outsider.userId}`, undefined, 400);
    await api(learner, 'POST', 'wallet/deposit', { amount: '30000000' }, 404);
    await api(learner, 'POST', 'payments/webhook', { status: 'paid' }, 404);
    await api(tutor, 'POST', 'wallet/payout', { amount: '1' }, 404);
  });
  await check('Missing credentials, wrong roles, forged prices, invalid UUID and CSRF rejected', async () => {
    await api(null, 'GET', 'wallet/me', undefined, 401);
    await api(learner, 'GET', 'tutors/me/offerings', undefined, 403);
    await api(learner, 'GET', 'requests/not-a-uuid', undefined, 400);
    await api(learner, 'POST', 'requests', { operationId: randomUUID(), offeringId: randomUUID(), availabilitySlotIds: [randomUUID()], format: 'online', feePerSessionMinor: '1' }, 400);
    await api(learner, 'PATCH', 'learners/me/profile', {}, 403, { Origin: 'https://attacker.example.test', 'Sec-Fetch-Site': 'cross-site' });
    await api(null, 'POST', 'auth/login', { email: learner.email, password: learner.password }, 403, { Origin: 'https://127.0.0.1:3300' });
  });
  await check('Browser cookie login requires real CSRF; secure cookies and authenticated wallet work', async () => {
    const bootstrap = await api(null, 'GET', 'auth/csrf');
    const cookie = bootstrap.response.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
    const signedIn = await api(null, 'POST', 'auth/login', { email: learner.email, password: learner.password }, 200,
      { Cookie: cookie, Origin: 'https://127.0.0.1:3300', 'X-CSRF-Token': bootstrap.body.csrfToken });
    const issued = signedIn.response.headers.getSetCookie();
    assert.ok(issued.some(value => value.includes('HttpOnly') && value.includes('Secure')));
    const browserCookie = issued.map(value => value.split(';')[0]).join('; ');
    await api(null, 'GET', 'wallet/me', undefined, 200, { Cookie: browserCookie });
    await api(null, 'PATCH', 'learners/me/profile', {}, 403, { Cookie: browserCookie, Origin: 'https://127.0.0.1:3300' });
  });
  await check('Every active seeded account sees only its own30m wallet; restricted accounts denied', async () => {
    const walletIds = new Set();
    for (const user of ctx.users) {
      const who = await login(user), expected = user.status === 'active' ? 200 : 403;
      const wallet = (await api(who, 'GET', 'wallet/me', undefined, expected)).body;
      if (expected === 200) {
        assert.equal(wallet.data.length, 1); assert.equal(wallet.data[0].balance_minor, '30000000');
        assert.equal(walletIds.has(wallet.data[0].financial_account_id), false);
        walletIds.add(wallet.data[0].financial_account_id);
      }
    }
    assert.equal(walletIds.size, 34);
  });
  await check('Shared slot 120m / offering60m: IDOR, concurrent retry, whole invalidation, manual leftover', async () => {
    const offerings = (await admin.query("SELECT o.id,o.discipline_id,o.session_minutes,p.fee_per_session_minor::text AS fee FROM public.tutor_offerings o JOIN public.class_listing_prices p ON p.tutor_offering_id=o.id WHERE o.tutor_id=$1 AND o.status='active' ORDER BY o.session_minutes", [tutor.tutorId])).rows;
    math = offerings.find(row => row.session_minutes === 60); english = offerings.find(row => row.session_minutes === 120);
    assert.ok(math && english, 'Need published 60m and120m offerings');
    const [slot] = await available([next()]); const proposed = await propose(math, [slot]);
    await unchanged('SELECT status FROM public.tutoring_requests WHERE id=$1', [proposed.body.id], async () => {
      await api(outsider, 'GET', `requests/${proposed.body.id}`, undefined, 404);
      await api(otherTutor, 'POST', `requests/${proposed.body.id}/accept`, {}, 404);
    });
    const detail = (await api(tutor, 'GET', `requests/${proposed.body.id}`)).body;
    assert.ok(detail.availabilityWarnings.some(row => row.code === 'ENTIRE_AVAILABILITY_SLOT_INVALIDATED'));
    await Promise.all([api(tutor, 'POST', `requests/${proposed.body.id}/accept`, {}), api(tutor, 'POST', `requests/${proposed.body.id}/accept`, {})]);
    const lessons = await booked(proposed.body.id); assert.equal(lessons.length, 1); firstLesson = lessons[0];
    assert.equal(firstLesson.fee, math.fee); assert.equal(firstLesson.starts_at.toISOString(), slot.startsAt);
    assert.equal(firstLesson.ends_at.toISOString(), shift(slot.startsAt, 60)); assert.equal(await slotState(slot.id), 'invalidated');
    assert.equal((await admin.query("SELECT id FROM public.tutor_availability_slots WHERE tutor_id=$1 AND status='available' AND starts_at=$2", [tutor.tutorId, shift(slot.startsAt, 60)])).rowCount, 0);
    await available([{ startsAt: shift(slot.startsAt, 60), endsAt: slot.endsAt }]);
    assert.deepEqual(await booked(proposed.body.id), lessons);
    assert.deepEqual((await api(learner, 'POST', 'requests', proposed.input, 201)).body, proposed.body);
  });
  await check('Two concurrent accepts across offerings cannot double book', async () => {
    assert.ok(math && english); const [slot] = await available([next()]);
    const a = await propose(math, [slot]), b = await propose(english, [slot], outsider);
    const outcomes = await Promise.all([a, b].map(async proposed => {
      const response = await fetch(`${base}/api/requests/${proposed.body.id}/accept`, { method: 'POST', headers: { Authorization: `Bearer ${tutor.token}`, 'Content-Type': 'application/json' }, body: '{}' });
      const body = await response.json(); calls.push({ endpoint: `POST /api/requests/${proposed.body.id}/accept`, expected: 'one200/one409', actual: response.status, code: body.code }); return response.status;
    }));
    assert.deepEqual(outcomes.sort((a, b) => a - b), [200, 409]);
    assert.equal((await booked(a.body.id)).length + (await booked(b.body.id)).length, 1);
  });
  await check('Multi-session conflict rolls back all lessons and preserves confirmed snapshot', async () => {
    assert.ok(math && english); const first = next(), second = { startsAt: shift(first.startsAt, 180), endsAt: shift(first.startsAt, 300) };
    const slots = await available([first, second]); const multi = await propose(math, slots), competing = await propose(english, [slots[1]]);
    await api(tutor, 'POST', `requests/${competing.body.id}/accept`, {});
    const before = await booked(competing.body.id);
    await api(tutor, 'POST', `requests/${multi.body.id}/accept`, {}, 409);
    assert.deepEqual(await booked(multi.body.id), []); assert.equal(await slotState(slots[0].id), 'available');
    assert.deepEqual(await booked(competing.body.id), before);
  });
  await check('Learner18:30–19:15 applies without consumption; Accept keeps Learner fee/schedule', async () => {
    assert.ok(math); const [slot] = await available([next()]);
    const levels = (await admin.query('SELECT education_level_id FROM public.tutor_offering_education_levels WHERE offering_id=$1', [math.id])).rows.map(row => row.education_level_id);
    const exact = { startsAt: shift(slot.startsAt, 30), endsAt: shift(slot.startsAt, 75) };
    const post = (await api(learner, 'POST', 'classes', { operationId: randomUUID(), disciplineId: math.discipline_id,
      title: 'LOCAL SECURITY exact fixed schedule', learningGoal: 'Synthetic authorization exercise', feePerSessionMinor: '175000', sessionMinutes: 45,
      format: 'online', educationLevelIds: levels, slots: [exact] }, 201)).body;
    await admin.query("UPDATE public.class_posts SET moderation_status='approved' WHERE id=$1 AND learner_id=$2", [post.id, learner.userId]);
    const applied = (await api(tutor, 'POST', `classes/${post.id}/applications`, { operationId: randomUUID(), offeringId: math.id }, 201)).body;
    assert.equal(await slotState(slot.id), 'available');
    await api(outsider, 'POST', `classes/${post.id}/applications/${applied.id}/accept`, {}, 404);
    const accepted = (await api(learner, 'POST', `classes/${post.id}/applications/${applied.id}/accept`, {})).body;
    const [lesson] = await booked(accepted.id); assert.equal(lesson.starts_at.toISOString(), exact.startsAt);
    assert.equal(lesson.ends_at.toISOString(), exact.endsAt); assert.equal(lesson.fee, '175000');
    assert.equal(await slotState(slot.id), 'invalidated');
  });
  await check('Private lesson notes and future completion enforce participant/time; no finance side effects', async () => {
    assert.ok(firstLesson); const before = (await admin.query('SELECT count(*)::text AS n FROM public.ledger_transactions')).rows;
    await api(learner, 'GET', `lessons/${firstLesson.id}/notes`, undefined, 403);
    await api(otherTutor, 'GET', `lessons/${firstLesson.id}/notes`, undefined, 404);
    await api(tutor, 'POST', `lessons/${firstLesson.id}/complete`, { operationId: randomUUID() }, 409);
    assert.deepEqual((await admin.query('SELECT count(*)::text AS n FROM public.ledger_transactions')).rows, before);
  });
  await check('Expired and revoked real GoTrue sessions are denied', async () => {
    const expired = await login(account('learner03@example.test')), session = decodeJwt(expired.token).session_id;
    await admin.query("UPDATE auth.sessions SET not_after=now()-interval '1 minute' WHERE id=$1", [session]);
    await api(expired, 'GET', 'users/me/profile', undefined, 401);
    const revoked = await login(account('learner04@example.test'));
    await api(revoked, 'POST', 'auth/logout', undefined, 204);
    await api(revoked, 'GET', 'users/me/profile', undefined, 401);
  });
  await check('Finance posting rules, pending exclusion, rollback, seed idempotence, restricted role', async () => {
    const finance = await runFinanceSecurity(ctx); results.push({ name: 'Finance detailed evidence', status: 'PASS', evidence: finance });
  });
} finally {
  await app.close(); await runtime.end(); await admin.end();
  const report = { environment: ctx.namespace, time: new Date().toISOString(),
    status: results.some(result => result.status === 'FAIL') ? 'FAIL' : 'PASS', results, calls,
    boundaries: ['Trusted KYC fixtures test authorization only; real provider verification remains BLOCKED.',
      'tnm_backend is a server-trusted role; per-user HTTP guards supplement broad server-side RLS.',
      'No payment/payout provider is configured or invoked.'] };
  writeFileSync(`${ctx.artifactDir}/security-results.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ status: report.status, results }, null, 2));
  if (report.status === 'FAIL') process.exitCode = 1;
}
