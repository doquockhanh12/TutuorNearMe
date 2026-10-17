# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: local-api-integration.spec.js >> D-07 browser warning, real HTTP race, rollback and explicit manual leftover
- Location: tests\e2e\local-api-integration.spec.js:233:1

# Error details

```
Test timeout of 90000ms exceeded.
```

```
Error: locator.click: Test timeout of 90000ms exceeded.
Call log:
  - waiting for getByRole('button', { name: 'Nhận yêu cầu', exact: true })

```

# Test source

```ts
  178 |   await api(request, unverified, 'POST', 'identity/verification/start', { operationId: randomUUID(), nfc: true, liveness: true, cccd: 'SYNTHETIC-NOT-A-DOCUMENT' }, 400);
  179 |   expect((await runtime.query('SELECT role,status,identity_verification_status FROM public.users WHERE id=$1', [unverified.userId])).rows).toEqual(snapshot);
  180 |   const post = (await runtime.query("SELECT id FROM public.class_posts WHERE status='open' AND moderation_status='approved' ORDER BY id LIMIT 1")).rows[0];
  181 |   expect(post).toBeTruthy();
  182 |   for (const email of ['tutor08@example.test', 'tutor13@example.test']) {
  183 |     const actor = await realLogin(ctx, account(accounts, email));
  184 |     const draft = (await runtime.query("SELECT id,status FROM public.tutor_offerings WHERE tutor_id=$1 AND status='draft' ORDER BY id LIMIT 1", [actor.tutorId])).rows[0];
  185 |     expect(draft).toBeTruthy();
  186 |     const applications = (await runtime.query('SELECT id,status FROM public.class_applications WHERE tutor_id=$1 ORDER BY id', [actor.tutorId])).rows;
  187 |     const expected = actor.kyc === 'verified' ? 409 : 403;
  188 |     await api(request, actor, 'POST', `tutors/me/offerings/${draft.id}/publish`, {}, expected);
  189 |     await api(request, actor, 'POST', `classes/${post.id}/applications`, { operationId: randomUUID(), offeringId: draft.id }, expected);
  190 |     expect((await runtime.query('SELECT status FROM public.tutor_offerings WHERE id=$1', [draft.id])).rows[0].status).toBe('draft');
  191 |     expect((await runtime.query('SELECT id,status FROM public.class_applications WHERE tutor_id=$1 ORDER BY id', [actor.tutorId])).rows).toEqual(applications);
  192 |   }
  193 | });
  194 | 
  195 | test('wallet/request/lesson IDOR and financial mutation routes are denied', async ({ request }) => {
  196 |   const { ctx, accounts, runtime } = await fixtures();
  197 |   const learner = await realLogin(ctx, account(accounts, 'learner02@example.test'));
  198 |   const tutor = await realLogin(ctx, account(accounts, 'tutor02@example.test'));
  199 |   const owner = account(accounts, 'learner01@example.test');
  200 |   const before = (await runtime.query('SELECT id,status,tutor_id FROM public.tutoring_requests WHERE learner_id=$1 ORDER BY id', [owner.userId])).rows;
  201 |   const privateRequest = before.find(row => row.tutor_id !== tutor.tutorId);
  202 |   expect(privateRequest).toBeTruthy();
  203 |   await api(request, learner, 'GET', `requests/${privateRequest.id}`, undefined, 404);
  204 |   await api(request, tutor, 'POST', `requests/${privateRequest.id}/accept`, {}, 404);
  205 |   await api(request, learner, 'GET', `wallet/me?userId=${owner.userId}`, undefined, 400);
  206 |   await api(request, learner, 'POST', 'wallet/deposit', { amount: '30000000' }, 404);
  207 |   await api(request, learner, 'POST', 'payments/webhook', { status: 'paid' }, 404);
  208 |   await api(request, tutor, 'POST', 'wallet/payout', { amount: '1' }, 404);
  209 |   const lesson = (await runtime.query(`SELECT l.id FROM public.lessons l WHERE l.learner_id=$1 AND l.tutor_id<>$2 ORDER BY l.id LIMIT 1`, [owner.userId, tutor.tutorId])).rows[0];
  210 |   expect(lesson).toBeTruthy();
  211 |   await api(request, tutor, 'GET', `lessons/${lesson.id}/notes`, undefined, 404);
  212 |   expect((await runtime.query('SELECT id,status,tutor_id FROM public.tutoring_requests WHERE learner_id=$1 ORDER BY id', [owner.userId])).rows).toEqual(before);
  213 | });
  214 | 
  215 | test('runtime restricted role and ledger preserve synthetic 1.2 billion total', async () => {
  216 |   const { accounts, runtime } = await fixtures();
  217 |   const role = (await runtime.query('SELECT current_user,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user')).rows[0];
  218 |   expect(role).toEqual({ current_user: 'tnm_backend', rolsuper: false, rolbypassrls: false });
  219 |   const balances = (await runtime.query(`SELECT balance_minor::text AS amount FROM public.financial_account_balances
  220 |     WHERE owner_user_id=ANY($1::uuid[]) AND account_type='user_available'`, [accounts.map(row => row.userId)])).rows;
  221 |   expect(balances).toHaveLength(40);
  222 |   expect(balances.every(row => row.amount === '30000000')).toBe(true);
  223 |   expect(balances.reduce((sum, row) => sum + BigInt(row.amount), 0n)).toBe(1200000000n);
  224 |   const unbalanced = await runtime.query(`SELECT e.transaction_id FROM public.ledger_entries e
  225 |     JOIN public.ledger_transactions t ON t.id=e.transaction_id WHERE t.status='posted'
  226 |     GROUP BY e.transaction_id HAVING sum(e.amount_minor)<>0`);
  227 |   expect(unbalanced.rowCount).toBe(0);
  228 |   for (const sql of ['SELECT * FROM auth.users LIMIT 1', 'SELECT document_number_ciphertext FROM public.user_identity_documents LIMIT 1']) {
  229 |     await expect(runtime.query(sql)).rejects.toMatchObject({ code: '42501' });
  230 |   }
  231 | });
  232 | 
  233 | test('D-07 browser warning, real HTTP race, rollback and explicit manual leftover', async ({ page, request }) => {
  234 |   const { ctx, accounts, runtime } = await fixtures();
  235 |   const learner = await realLogin(ctx, account(accounts, 'learner01@example.test'));
  236 |   const other = await realLogin(ctx, account(accounts, 'learner02@example.test'));
  237 |   const tutor = await realLogin(ctx, account(accounts, 'tutor01@example.test'));
  238 |   const offerings = (await runtime.query(`SELECT o.id,o.session_minutes,p.fee_per_session_minor::text AS fee
  239 |     FROM public.tutor_offerings o JOIN public.class_listing_prices p ON p.tutor_offering_id=o.id
  240 |     WHERE o.tutor_id=$1 AND o.status='active' ORDER BY o.id`, [tutor.tutorId])).rows;
  241 |   const math = offerings.find(row => row.session_minutes === 60), english = offerings.find(row => row.session_minutes === 120);
  242 |   expect(math && english).toBeTruthy();
  243 |   let nextTime = new Date((await runtime.query(`SELECT greatest(now()+interval '250 days',
  244 |     coalesce((SELECT max(ends_at)+interval '2 days' FROM public.tutor_availability_slots),now()),
  245 |     coalesce((SELECT max(ends_at)+interval '2 days' FROM public.lessons),now())) AS starts_at`)).rows[0].starts_at);
  246 |   const shift = (value, minutes) => new Date(new Date(value).getTime() + minutes * 60_000).toISOString();
  247 |   const next = () => { nextTime = new Date(nextTime.getTime() + 86400000); return { startsAt: nextTime.toISOString(), endsAt: shift(nextTime, 120) }; };
  248 |   const publish = async intervals => {
  249 |     const from = intervals[0].startsAt, to = shift(intervals.at(-1).endsAt, 1);
  250 |     const current = (await api(request, tutor, 'GET', `tutors/me/availability?from=${from}&to=${to}`)).body;
  251 |     const saved = (await api(request, tutor, 'PUT', 'tutors/me/availability', {
  252 |       from, to, expectedRevision: current.availability_revision, slots: intervals,
  253 |     })).body;
  254 |     return intervals.map(interval => {
  255 |       const row = saved.slots.find(slot => slot.status === 'available' && slot.starts_at === interval.startsAt && slot.ends_at === interval.endsAt);
  256 |       expect(row).toBeTruthy(); return { ...interval, id: row.id };
  257 |     });
  258 |   };
  259 |   const propose = async (offering, slots, actor = learner) => {
  260 |     const input = { operationId: randomUUID(), offeringId: offering.id, availabilitySlotIds: slots.map(row => row.id), format: 'online' };
  261 |     return { input, body: (await api(request, actor, 'POST', 'requests', input, 201)).body };
  262 |   };
  263 |   const booked = async id => (await runtime.query(`SELECT id,starts_at,ends_at,fee_per_session_minor::text AS fee
  264 |     FROM public.lessons WHERE request_id=$1 ORDER BY starts_at`, [id])).rows;
  265 |   const state = async id => (await runtime.query('SELECT status FROM public.tutor_availability_slots WHERE id=$1', [id])).rows[0].status;
  266 |   const [first] = await publish([next()]);
  267 |   const initial = await propose(math, [first]);
  268 |   await browserLogin(page, tutor, `/tutor/requests/${initial.body.id}`);
  269 |   const acceptanceCalls = [];
  270 |   page.on('request', outgoing => {
  271 |     if (outgoing.method() === 'POST' && outgoing.url().endsWith(`/requests/${initial.body.id}/accept`)) acceptanceCalls.push(outgoing.url());
  272 |   });
  273 |   const warning = new Promise(resolve => page.once('dialog', async dialog => {
  274 |     const message = dialog.message();
  275 |     await dialog.dismiss();
  276 |     resolve(message);
  277 |   }));
> 278 |   await page.getByRole('button', { name: 'Nhận yêu cầu', exact: true }).click();
      |                                                                         ^ Error: locator.click: Test timeout of 90000ms exceeded.
  279 |   expect(await warning).toMatch(/lịch rảnh|slot|khung/i);
  280 |   expect(acceptanceCalls).toEqual([]);
  281 |   expect((await runtime.query('SELECT status FROM public.tutoring_requests WHERE id=$1', [initial.body.id])).rows[0].status).toBe('pending');
  282 |   await api(request, tutor, 'POST', `requests/${initial.body.id}/accept`, {});
  283 |   const snapshot = await booked(initial.body.id);
  284 |   expect(snapshot).toHaveLength(1);
  285 |   expect(snapshot[0].starts_at.toISOString()).toBe(first.startsAt);
  286 |   expect(snapshot[0].ends_at.toISOString()).toBe(shift(first.startsAt, 60));
  287 |   expect(snapshot[0].fee).toBe(math.fee);
  288 |   expect(await state(first.id)).toBe('invalidated');
  289 |   expect((await runtime.query("SELECT id FROM public.tutor_availability_slots WHERE tutor_id=$1 AND status='available' AND starts_at=$2", [tutor.tutorId, shift(first.startsAt, 60)])).rowCount).toBe(0);
  290 |   expect((await api(request, learner, 'POST', 'requests', initial.input, 201)).body).toEqual(initial.body);
  291 |   await publish([{ startsAt: shift(first.startsAt, 60), endsAt: first.endsAt }]);
  292 |   expect(await booked(initial.body.id)).toEqual(snapshot);
  293 |   const [raceSlot] = await publish([next()]);
  294 |   const a = await propose(math, [raceSlot]), b = await propose(english, [raceSlot], other);
  295 |   const race = await Promise.all([a, b].map(proposal => api(request, tutor, 'POST', `requests/${proposal.body.id}/accept`, {}, [200, 409])));
  296 |   expect(race.map(result => result.response.status()).sort()).toEqual([200, 409]);
  297 |   expect((await booked(a.body.id)).length + (await booked(b.body.id)).length).toBe(1);
  298 |   const one = next(), two = { startsAt: shift(one.startsAt, 180), endsAt: shift(one.startsAt, 300) };
  299 |   const slots = await publish([one, two]);
  300 |   const multi = await propose(math, slots), competing = await propose(english, [slots[1]]);
  301 |   await api(request, tutor, 'POST', `requests/${competing.body.id}/accept`, {});
  302 |   const confirmed = await booked(competing.body.id);
  303 |   await api(request, tutor, 'POST', `requests/${multi.body.id}/accept`, {}, 409);
  304 |   expect(await booked(multi.body.id)).toEqual([]);
  305 |   expect(await state(slots[0].id)).toBe('available');
  306 |   expect(await booked(competing.body.id)).toEqual(confirmed);
  307 | });
  308 | 
  309 | test('wrong passwords, expired and revoked real sessions reject access', async ({ request }) => {
  310 |   const { ctx, accounts, admin } = await fixtures();
  311 |   const user = account(accounts, 'learner03@example.test');
  312 |   const wrong = await fetch(`${ctx.authUrl}/token?grant_type=password`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
  313 |     body: JSON.stringify({ email: user.email, password: 'Intentionally-Wrong-Synthetic-Password!42' }) });
  314 |   expect(wrong.status).toBe(400);
  315 |   const expired = await realLogin(ctx, user);
  316 |   const claims = JSON.parse(Buffer.from(expired.token.split('.')[1], 'base64url').toString());
  317 |   expect(claims.sub).toBe(user.authUserId);
  318 |   const expiry = await admin.query("UPDATE auth.sessions SET not_after=now()-interval '1 minute' WHERE id=$1 AND user_id=$2 RETURNING not_after", [claims.session_id, claims.sub]);
  319 |   expect(expiry.rowCount).toBe(1);
  320 |   expect(expiry.rows[0].not_after.getTime()).toBeLessThan(Date.now());
  321 |   await api(request, expired, 'GET', 'users/me/profile', undefined, 401);
  322 |   const revoked = await realLogin(ctx, account(accounts, 'learner04@example.test'));
  323 |   await api(request, revoked, 'POST', 'auth/logout', undefined, 204);
  324 |   await api(request, revoked, 'GET', 'users/me/profile', undefined, 401);
  325 | });
  326 | 
  327 | test('browser cookies require CSRF; refresh preserves real session; cross-site is denied', async ({ page }) => {
  328 |   const { accounts, runtime } = await fixtures();
  329 |   const user = account(accounts, 'learner01@example.test');
  330 |   await browserLogin(page, user, '/learner/wallet');
  331 |   const before = (await runtime.query('SELECT display_name FROM public.users WHERE id=$1', [user.userId])).rows;
  332 |   const origin = new URL(page.url()).origin;
  333 |   await api(page.request, null, 'PATCH', 'learners/me/profile', { displayName: 'FORBIDDEN SYNTHETIC CHANGE' }, 403, { Origin: origin });
  334 |   const csrf = await api(page.request, null, 'GET', 'auth/csrf/session');
  335 |   await api(page.request, null, 'PATCH', 'learners/me/profile', { displayName: 'FORBIDDEN SYNTHETIC CHANGE' }, 403,
  336 |     { Origin: 'https://attacker.example.test', 'X-CSRF-Token': csrf.body.csrfToken, 'Sec-Fetch-Site': 'cross-site' });
  337 |   expect((await runtime.query('SELECT display_name FROM public.users WHERE id=$1', [user.userId])).rows).toEqual(before);
  338 |   await api(page.request, null, 'POST', 'auth/refresh', undefined, 403, { Origin: origin, 'X-CSRF-Token': csrf.body.csrfToken });
  339 |   const anonymous = await api(page.request, null, 'GET', 'auth/csrf');
  340 |   await api(page.request, null, 'POST', 'auth/refresh', undefined, 200, { Origin: origin, 'X-CSRF-Token': anonymous.body.csrfToken });
  341 |   await api(page.request, null, 'GET', 'wallet/me');
  342 |   await page.reload();
  343 |   await expect(page.locator('main')).toContainText('30.000.000');
  344 | });
  345 | 
  346 | test('Tutor detail hydration from Learner map has no runtime exception', async ({ page }) => {
  347 |   const { accounts } = await fixtures();
  348 |   const user = account(accounts, 'learner01@example.test');
  349 |   const tutor = account(accounts, 'tutor01@example.test');
  350 |   await browserLogin(page, user, '/learner/map');
  351 |   const { runtime } = await fixtures();
  352 |   const tutorName = (await runtime.query('SELECT display_name FROM public.users WHERE id=$1', [tutor.userId])).rows[0].display_name;
  353 |   await auditRoutes(page, 'learner', [{ path: `/tutors/${tutor.tutorId}`, heading: tutorName }]);
  354 | });
  355 | 
```