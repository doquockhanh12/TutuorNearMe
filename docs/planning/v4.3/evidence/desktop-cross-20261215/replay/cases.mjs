import assert from 'node:assert/strict'
import { randomUUID as uuid } from 'node:crypto'
export default async function exercise(q) {
  const { log, db, learners, tutors, all, live, wait } = q
  const rows = async (sql, params) => (await db.query(sql, params)).rows
  const one = async (...args) => {
    const r = await rows(...args)
    assert.equal(r.length, 1)
    return r[0]
  }
  const app = (l) => '/api/classes/' + l.classId + '/applications'
  const sorted = (x) => [...x].sort()
  const fee = 180000
  async function call(a, path, data = undefined, code = 200) {
    assert(/^\/api\//.test(path))
    const headers = { ...a.headers }
    if (data !== undefined) {
      if (!a.token) a.token = (await call(a, '/api/auth/csrf/session')).csrfToken
      assert(a.token)
      Object.assign(headers, { 'X-CSRF-Token': a.token, Origin: live.origin })
    }
    for (let n = 0; n < 2; n++) {
      const r = await a.req.fetch(path, {
        method: data === undefined ? 'GET' : 'POST',
        headers,
        data,
        maxRedirects: 0,
      })
      const value = await r.json()
      if (r.status() === 429 && n === 0) {
        const ms = Math.min(65000, Math.max(2000, 1000 * (Number(r.headers()['retry-after']) || 61) + 1000))
        log('limited', { ms, role: a.role })
        await wait(ms)
        continue
      }
      if (![code].flat().includes(r.status())) {
        log('http', {
          role: a.role,
          position: a.i,
          path: path.split('?')[0].replace(/[a-f0-9-]{36}/gi, '#'),
          status: r.status(),
          code: /^[A-Z0-9_]{1,64}$/.test(value?.code) ? value.code : undefined,
        })
        throw Error('HTTP')
      }
      if (r.status() >= 400) assert(!value.data)
      return value
    }
  }
  const reqId = (p) => p.requestId
  Object.assign(q, { rows, one, call, app, sorted, fee, reqId })
  log('seed-market')
  const subject = 'Đại số liên lớp',
    level = 'Đại số căn bản'
  const disciplineId = (
    await one(
      "INSERT INTO public.disciplines(name,slug,level_scheme) values($1,'desk-algebra-multi','academic') returning id",
      [subject],
    )
  ).id
  const levelId = (
    await one("INSERT INTO public.education_levels(name,code) values($1,'QA_ALGEBRA_MULTI') returning id", [
      level,
    ])
  ).id
  Object.assign(q, { disciplineId, levelId, subject })
  await db.query(
    'UPDATE tnm_private.learner_student_profiles SET education_level_id=$1 WHERE account_id=ANY($2::uuid[])',
    [levelId, learners.map((a) => a.id)],
  )
  await db.query('INSERT INTO tnm_private.wallet_sandbox_users(user_id) SELECT unnest($1::uuid[])', [
    all.map((a) => a.id),
  ])
  for (const l of learners) {
    await db.query(
      "INSERT INTO public.financial_accounts(owner_user_id,account_type,currency) VALUES($1,'user_available','VND')",
      [l.id],
    )
    const dep = uuid()
    await db.query(
      "SELECT tnm_private.wallet_sandbox_post('deposit',$2,(SELECT id FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type='payment_clearing' AND currency='VND'),(SELECT id FROM public.financial_accounts WHERE owner_user_id=$1 AND account_type='user_available' AND currency='VND'),$3,$4)",
      [l.id, dep, fee * 4, 'multi-' + dep],
    )
  }
  for (const t of tutors) {
    const id = (t.offeringId = uuid())
    await db.query('BEGIN')
    try {
      await db.query(
        "INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,session_minutes,status) VALUES($1,$2,$3,$4,45,'active')",
        [id, t.tutorId, disciplineId, 'Đại số nâng cao nhóm ' + (t.i + 1)],
      )
      await db.query(
        'INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES($1,$2)',
        [id, fee],
      )
      await db.query(
        'INSERT INTO public.tutor_offering_education_levels(offering_id,education_level_id) VALUES($1,$2)',
        [id, levelId],
      )
      await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES($1,'online')", [
        id,
      ])
      await db.query(
        "INSERT INTO tnm_private.offering_schedule_proposals(id,offering_id,weekday,starts_local,timezone,revision) VALUES($1,$2,2,'17:00','Asia/Ho_Chi_Minh',1)",
        [uuid(), id],
      )
      await db.query('COMMIT')
    } catch (e) {
      await db.query('ROLLBACK')
      throw e
    }
  }
  log('create-classes')
  for (const l of learners) {
    l.title = 'Lớp đại số nhóm ' + String(l.i + 1).padStart(2, '0')
    l.create = {
      operationId: uuid(),
      title: l.title,
      disciplineId,
      educationLevelIds: [levelId],
      format: 'online',
      learningGoal: 'Luyện tập đại số và trình bày lời giải từng bước.',
      sessionMinutes: 45,
      feePerSessionMinor: String(fee),
      schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday: 2, startsAt: '17:00' }] },
    }
    const data = await call(l, '/api/classes', l.create, 201)
    assert.equal(data.status, 'open')
    assert.equal(data.moderation_status, 'approved')
    l.classId = data.id
    l.apps = []
  }
  log('classes', { open: learners.length })
  for (const t of tutors) {
    const list = await call(t, '/api/classes?page=1&limit=50')
    assert.deepEqual(sorted(list.data.map((a) => a.id)), sorted(learners.map((l) => l.classId)))
  }
  log('visible-classes', { pairs: 100 })
  for (const t of tutors) {
    for (const l of learners) {
      const input = {
        operationId: uuid(),
        offeringId: t.offeringId,
        coverNote: 'Đề xuất luyện đại số cùng học viên theo mức học phí của tin.',
      }
      const result = await call(t, app(l), input, 201)
      assert(result.id)
      l.apps.push({ t, id: result.id, input })
    }
    const mine = await call(t, '/api/tutors/me/applications?limit=50')
    assert.deepEqual(sorted(mine.data.map((x) => x.id)), sorted(learners.map((l) => l.apps[t.i].id)))
    assert(mine.data.every((x) => x.tutor_id === t.tutorId && x.status === 'submitted'))
  }
  log('applications', { http201: 100, privateTutorLists: 10 })
  const dbTotal = await one(
    'select count(*)::int as n,count(distinct (class_post_id,tutor_id))::int as pairs from public.class_applications',
  )
  assert.deepEqual(dbTotal, { n: 100, pairs: 100 })
  for (const l of learners) {
    const list = await call(l, app(l) + '?limit=50')
    assert.deepEqual(sorted(list.data.map((a) => a.id)), sorted(l.apps.map((a) => a.id)))
    assert(list.data.every((a) => a.class_post_id === l.classId && a.status === 'submitted'))
    const duplicate = l.apps[(l.i + 2) % 10]
    const repeated = await call(duplicate.t, app(l), duplicate.input, 201)
    assert.equal(repeated.id, duplicate.id)
    for (const other of learners) if (other !== l) await call(other, app(l), undefined, 404)
  }
  assert.equal((await one('SELECT count(*)::int as n FROM public.class_applications')).n, 100)
  log('ownership', { privateOwnerLists: 10, otherLearner404: 90, replays: 10, dbPairs: 100 })
  return await (await import('./match.mjs')).default(q)
}
