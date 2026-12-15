import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { startLiveBackend } from '../../../../../../apps/web/tests/v4/s1-live/harness.mjs'
import { startPortableAuthProfile } from '../../../../../../apps/web/tests/v4/s1-live/gotrue-profile.mjs'
import {
  seedPolicies,
  seedAccount,
  signIn,
} from '../../../../../../apps/web/tests/v4/s2-live/marketplace-fixture.mjs'
import { browserFixture } from '../../../../../../apps/web/tests/v4/s0-browser-fixture.js'
const { expect } = createRequire(new URL('../../../../../../apps/web/package.json', import.meta.url))(
  '@playwright/test',
)
const { parse } = createRequire(new URL('../../../../../../apps/api/package.json', import.meta.url))('dotenv')
const log = (data) => console.log('TNM-CROSS ' + JSON.stringify(data))
const key = parse(readFileSync('apps/api/.env')).HERE_API_KEY
assert(key && process.env.NODE_USE_SYSTEM_CA === '1')
const endpoints = [
  { lat: 10.77979, lng: 106.69902 },
  { lat: 10.77199, lng: 106.69835 },
]
let browser,
  live,
  stage = 'init'
const net = globalThis.fetch,
  records = []
globalThis.fetch = async (input, options) => {
  const u = new URL(input.url || input)
  if (u.hostname === '127.0.0.1') return net(input, options)
  if (
    u.origin + u.pathname !== 'https://matrix.router.hereapi.com/v8/matrix' ||
    records.length > 1 ||
    u.searchParams.get('apiKey') !== key
  )
    throw Error('External request denied')
  const body = JSON.parse(options.body)
  assert.deepEqual(body.origins, [endpoints[0]])
  assert.deepEqual(body.destinations, [endpoints[1]])
  const status = {}
  records.push(status)
  try {
    const r = await net(input, { ...options, redirect: 'error' })
    status.http = r.status
    const data = await r.clone().json()
    status.metres = data.matrix?.distances?.[0]
    status.seconds = data.matrix?.travelTimes?.[0]
    return r
  } catch (e) {
    status.error = String(e.cause?.code ?? e.name)
      .replace(/[^A-Za-z_]/g, '')
      .slice(0, 40)
    throw e
  }
}
try {
  live = await startLiveBackend(async (args) => {
    const profile = await startPortableAuthProfile(args)
    process.env.HERE_API_KEY = key
    return profile
  })
  delete process.env.HERE_API_KEY
  assert(new URL(live.profile.runtimeDatabaseUrl).hostname === '127.0.0.1')
  const db = live.profile.operator
  const insert = async (sql, params) => (await db.query(sql, params)).rows[0].id
  stage = 'seed'
  await seedPolicies(db)
  const t = await seedAccount(db, 'tutor', 'Gia sư thử bản đồ', 765)
  const l = await seedAccount(db, 'learner', 'Học viên thử bản đồ', 766)
  const disciplineId = await insert(
    "insert into public.disciplines(name,slug,level_scheme) values('Đại số cơ bản','local-here-algebra','academic') returning id",
  )
  const level = await insert(
    "insert into public.education_levels(name,code) values('Cấp đại số','LOCAL_HERE_GRADE') returning id",
  )
  const ids = []
  for (const [i, a] of [t, l].entries())
    ids.push(
      await insert(
        'insert into public.user_addresses(user_id,address_line,latitude,longitude) values($1,$2,$3,$4) returning id',
        [a.id, 'Vị trí tổng hợp thứ ' + (i + 1), endpoints[i].lat, endpoints[i].lng],
      ),
    )
  await db.query('update public.tutor_profiles set base_address_id=$2 where id=$1', [t.tutorId, ids[0]])
  await db.query('update public.users set default_address_id=$2 where id=$1', [l.id, ids[1]])
  await db.query(
    'update tnm_private.learner_student_profiles set education_level_id=$2 where account_id=$1',
    [l.id, level],
  )
  await db.query('BEGIN')
  const offer = randomUUID()
  await db.query(
    "INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,description,session_minutes,status) VALUES($1,$2,$3,'Ôn tập đại số','Phương pháp luyện giải bài tập đại số lớp học.',45,'active')",
    [offer, t.tutorId, disciplineId],
  )
  await db.query(
    'INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES($1,180000)',
    [offer],
  )
  await db.query(
    'INSERT INTO public.tutor_offering_education_levels(offering_id,education_level_id) VALUES($1,$2)',
    [offer, level],
  )
  await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES($1,'in_person')", [
    offer,
  ])
  await db.query(
    "INSERT INTO tnm_private.offering_schedule_proposals(offering_id,weekday,starts_local,timezone,revision) VALUES($1,6,'10:00','Asia/Ho_Chi_Minh',1)",
    [offer],
  )
  await db.query('COMMIT')
  stage = 'signin'
  browser = await browserFixture()
  async function open(a, role, path) {
    const ctx = await browser.newContext({
      baseURL: live.origin,
      viewport: { width: 1440, height: 900 },
      reducedMotion: 'reduce',
      serviceWorkers: 'block',
    })
    await ctx.route('**/*', (r) =>
      new URL(r.request().url()).origin === live.origin ? r.continue() : r.abort(),
    )
    const p = await ctx.newPage()
    const headers = await signIn(p, a, role, path)
    return { p, headers }
  }
  const { p: learner, headers } = await open(l, 'learner', '/learner/my-classes')
  stage = 'publish'
  const csrf = await learner.request.get('/api/auth/csrf/session', { headers })
  const title = 'Lớp đại số trực tiếp cuối tuần'
  const post = await learner.request.post('/api/classes', {
    headers: { ...headers, Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken },
    data: {
      operationId: randomUUID(),
      title,
      disciplineId,
      educationLevelIds: [level],
      format: 'in_person',
      addressId: ids[1],
      learningGoal: 'Luyện tập giải các bài toán đại số và trình bày lời giải.',
      sessionMinutes: 45,
      feePerSessionMinor: '180000',
      schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday: 6, startsAt: '10:00' }] },
    },
  })
  assert.equal(post.status(), 201)
  const created = await post.json()
  assert.equal(created.moderation_status, 'approved')
  stage = 'tutor'
  const { p } = await open(t, 'tutor', '/tutor/find-students')
  const form = p.getByRole('form', { name: 'Bộ lọc tìm lớp' })
  await form.getByRole('combobox', { name: 'Hình thức', exact: true }).selectOption('offline')
  await form.getByText('Bộ lọc nâng cao · Chọn nhiều môn và khu vực', { exact: true }).click()
  const radius = form.getByRole('combobox', { name: 'Bán kính di chuyển', exact: true })
  await radius.selectOption('10')
  const response = p.waitForResponse(
    (r) =>
      new URL(r.url()).pathname === '/api/classes' &&
      new URL(r.url()).searchParams.get('maxDistanceKm') === '10',
    { timeout: 15000 },
  )
  stage = 'search'
  await form.getByRole('button', { name: 'Tìm kiếm', exact: true }).click()
  const r = await response,
    body = await r.json()
  log({ stage: 'search', http: r.status(), code: body.code, records })
  assert.equal(r.status(), 200)
  assert.equal(body.data.length, 1)
  const row = body.data[0]
  assert.equal(row.id, created.id)
  assert.equal(row.distanceStatus, 'available')
  assert(records.length > 0 && records.every((m) => m.http === 200))
  assert(Math.abs(row.distanceKm - records[0].metres / 1000) < 0.002)
  assert(Math.abs(row.travelMinutes - records[0].seconds / 60) < 1)
  stage = 'redaction'
  assert(!/Vị trí tổng hợp|10\.77199|106\.69835|10\.77979|106\.69902/.test(JSON.stringify(body)))
  assert(!JSON.stringify(body).includes(key))
  stage = 'ui'
  const card = p
    .getByRole('region', { name: 'Danh sách lớp học mở' })
    .getByRole('article')
    .filter({ hasText: created.id })
  await expect(card).toBeVisible()
  await expect(card).toContainText(/km[\s\S]*phút/)
  const rendered = await card.innerText()
  const snippet = rendered.match(/\d+(?:[.,]\d+)?\s*km[^\n]{0,20}?\d+\s*phút/)?.[0]
  assert(snippet)
  log({
    stage: 'verified',
    km: row.distanceKm,
    minutes: row.travelMinutes,
    snippet,
    privateCoordinatesHidden: true,
  })
  stage = 'learner-radius'
  await learner.goto('/learner/search')
  const search = learner.getByRole('search', { name: 'Tìm kiếm gia sư' })
  await search.getByRole('combobox', { name: 'Hình thức' }).selectOption({ label: 'Tại nhà' })
  await search.getByRole('combobox', { name: 'Bán kính' }).selectOption('10')
  const [reply] = await Promise.all([
    learner.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === '/api/tutors' &&
        new URL(r.url()).searchParams.get('maxDistanceKm') === '10',
      { timeout: 9000 },
    ),
    search.locator('button[type=submit]').click({ timeout: 7000 }),
  ])
  assert.equal(reply.status(), 200)
  const data = await reply.json()
  const projection = data.data[0]
  log({
    stage: 'learner-list',
    http: reply.status(),
    rows: data.data.length,
    km: projection?.distanceKm,
    status: projection?.distanceStatus,
  })
  assert.equal(data.data.length, 1)
  assert(JSON.stringify(projection).includes(offer))
  assert(!/Vị trí tổng hợp|10\.77199|106\.69835|10\.77979|106\.69902/.test(JSON.stringify(data)))
  assert.equal(projection.distanceStatus, 'available')
  assert.equal(projection.distanceKm, row.distanceKm)
  assert.equal(projection.travelMinutes, row.travelMinutes)
  const rounded = projection.distanceKm.toLocaleString('vi-VN', { maximumFractionDigits: 1 })
  await expect(learner.getByText(rounded + ' km', { exact: false }).first()).toBeVisible({ timeout: 6000 })
  log({ stage: 'learner-ui', distanceShown: true, externalRequests: records.length })
} catch (e) {
  log({
    stage,
    type: e.name,
    at: e.stack?.match(/here-live\.mjs:\d+/)?.[0],
    records,
    dbCode: /^\w{5}$/.test(e.code) ? e.code : undefined,
  })
  process.exitCode = 1
} finally {
  delete process.env.HERE_API_KEY
  await browser?.close()
  await live?.stop()
  globalThis.fetch = net
}
