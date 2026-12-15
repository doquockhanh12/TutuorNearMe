import { strict as assert } from 'node:assert'
import { setTimeout as wait } from 'node:timers/promises'
import { startLiveBackend } from '../../../../../../apps/web/tests/v4/s1-live/harness.mjs'
import { startPortableAuthProfile } from '../../../../../../apps/web/tests/v4/s1-live/gotrue-profile.mjs'
import {
  seedAccount,
  seedPolicies,
  signIn,
} from '../../../../../../apps/web/tests/v4/s2-live/marketplace-fixture.mjs'
import { browserFixture } from '../../../../../../apps/web/tests/v4/s0-browser-fixture.js'

let browser,
  live,
  stage = 'launch'
const log = (label, data = {}) =>
  console.log('TNM-CROSS ' + JSON.stringify({ time: new Date().toISOString().slice(11, 19), label, ...data }))
const local = (url) => new URL(url).hostname === '127.0.0.1'
const real = globalThis.fetch
globalThis.fetch = (url, init) => {
  assert(local(url.url || url))
  return real(url, init)
}
const learners = [],
  tutors = [],
  errors = [],
  sessionCodes = []
const safe = (error) => ({
  type: error?.name,
  code: String(error?.code ?? '')
    .replace(/[^A-Z0-9_]/g, '')
    .slice(0, 30),
  at: error?.stack?.match(/(?:run|cases|marketplace-fixture|harness|checks)\.mjs:\d+:\d+/)?.[0],
})
try {
  live = await startLiveBackend(startPortableAuthProfile, undefined, undefined, undefined, {
    controlScheduling: true,
  })
  assert(local(live.origin) && local(live.profile.runtimeDatabaseUrl))
  const db = live.profile.operator
  browser = await browserFixture()
  await seedPolicies(db)
  stage = 'seed'
  for (let i = 0; i < 10; i++) {
    learners.push({
      ...(await seedAccount(db, 'learner', 'Học viên đại số ' + (i + 1), 710 + i)),
      i,
      role: 'learner',
    })
    tutors.push({
      ...(await seedAccount(db, 'tutor', 'Gia sư đại số ' + (i + 1), 730 + i)),
      i,
      role: 'tutor',
    })
  }
  const all = learners.flatMap((l, i) => [l, tutors[i]])
  assert.equal(new Set(all.map((a) => a.id)).size, 20)
  const {
    rows: [row],
  } = await db.query(
    'select count(distinct auth_user_id)::int as distinctuids from public.users where id=any($1::uuid[])',
    [all.map((a) => a.id)],
  )
  assert.equal(row.distinctuids, 20)
  log('seeded', { learners: 10, tutors: 10, uniqueIdentities: row.distinctuids })
  stage = 'signin'
  let started = Date.now()
  for (let i = 0; i < all.length; i++) {
    if (i % 5 === 0) {
      if (i > 0) await wait(Math.max(0, 63000 - (Date.now() - started)))
      started = Date.now()
    }
    const a = all[i]
    a.ctx = await browser.newContext({
      baseURL: live.origin,
      timezoneId: 'Asia/Ho_Chi_Minh',
      viewport: { width: 1440, height: 900 },
      serviceWorkers: 'block',
      reducedMotion: 'reduce',
    })
    await a.ctx.route('**/*', (r) =>
      new URL(r.request().url()).origin === live.origin ? r.continue() : r.abort(),
    )
    const p = await a.ctx.newPage()
    p.on('pageerror', (e) => errors.push(e.name))
    p.on('response', (r) => {
      if (new URL(r.url()).pathname === '/api/auth/login') sessionCodes.push(r.status())
    })
    a.headers = await signIn(
      p,
      a,
      a.role,
      a.role === 'learner' ? '/learner/my-classes' : '/tutor/find-students',
    )
    delete a.password
    delete a.email
    await p.close()
    a.req = a.ctx.request
    if ((i + 1) % 5 === 0) log('signed-in', { total: i + 1, errors: errors.length })
  }
  assert.equal(sessionCodes.filter((s) => s === 200).length, 20)
  stage = 'exercise'
  const args = { db, learners, tutors, all, live, log, wait, browser, errors }
  assert.equal(await (await import('./cases.mjs')).default(args), 'done')
  log('completed', { errors: errors.length })
} catch (e) {
  log('failed', { stage, ...safe(e), lastAuth: sessionCodes.at(-1), count: sessionCodes.length })
  process.exitCode = 1
} finally {
  try {
    await browser?.close()
  } finally {
    await live?.stop()
    globalThis.fetch = real
    log('cleanup')
  }
}
