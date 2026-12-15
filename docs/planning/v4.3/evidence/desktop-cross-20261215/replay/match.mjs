import assert from 'node:assert/strict'
import { randomUUID as uuid } from 'node:crypto'
export default async function match(q) {
  const { log, one, rows, learners, tutors, app, call, live, wait } = q
  const winner = (l) => l.apps[(l.i + 3) % 10]
  for (const l of learners) {
    const picked = (l.chosen = winner(l))
    const rejected = l.apps[l.i]
    await call(l, app(l) + '/' + rejected.id + '/reject', {}, 200)
    l.payment = { operationId: uuid(), paymentConsent: true }
    const data = await call(l, app(l) + '/' + picked.id + '/accept', l.payment)
    assert(data.requestId)
    l.linked = data.requestId
  }
  log('selected', { learners: 10, acceptedChoices: 10, rejections: 10 })
  const start = Date.now()
  let count = 0
  while (Date.now() - start < 52000) {
    count = (
      await one('select count(*)::int as n from public.lessons where request_id=any($1::uuid[])', [
        learners.map((l) => l.linked),
      ])
    ).n
    if (count === 40) break
    await wait(900)
  }
  log('scheduling', { lessons: count })
  assert.equal(count, 40)
  const seen = new Set()
  for (const l of learners) {
    const chosen = l.chosen
    const req = await one(
      'select id,status,learner_id,tutor_id from public.tutoring_requests where class_post_id=$1',
      [l.classId],
    )
    assert.deepEqual(req, { id: l.linked, status: 'accepted', learner_id: l.id, tutor_id: chosen.t.tutorId })
    const post = await one('select status,selected_application_id from public.class_posts where id=$1', [
      l.classId,
    ])
    assert.deepEqual(post, { status: 'matched', selected_application_id: chosen.id })
    const money = await one(
      'select r.status,r.amount_minor::text as held,r.session_count as n from tnm_private.request_tuition_reservations r where request_id=$1',
      [l.linked],
    )
    assert.deepEqual(money, { status: 'bound', held: '720000', n: 4 })
    const tx = await one(
      "select count(*)::int as n,sum(e.amount_minor)::text as net,min(e.amount_minor)::text as debit,max(e.amount_minor)::text as credit from public.ledger_transactions t join public.ledger_entries e on t.id=e.transaction_id where t.reference_id=$1 and t.transaction_type='escrow_hold' and t.status='posted'",
      [l.linked],
    )
    assert.deepEqual(tx, { n: 2, net: '0', debit: '-720000', credit: '720000' })
    const lessons = (l.lessons = await rows(
      'select l.id,l.starts_at,l.ends_at,l.status,a.amount_minor::text as amount from public.lessons l join tnm_private.request_tuition_allocations a on a.lesson_id=l.id and a.request_id=l.request_id where l.request_id=$1 order by l.starts_at,l.id',
      [l.linked],
    ))
    assert.equal(lessons.length, 4)
    for (const [i, b] of lessons.entries()) {
      assert.equal(b.status, 'scheduled')
      assert.equal(b.amount, '180000')
      assert.equal(b.ends_at - b.starts_at, 2700000)
      if (i > 0) assert.equal(b.starts_at - lessons[i - 1].starts_at, 7 * 86400000)
      seen.add(b.id)
    }
  }
  assert.equal(seen.size, 40)
  log('reconciliation', { matches: 10, holds: 10, balanced: true, allocations: 40, uniqueLessons: 40 })
  return (await import('./calendars.mjs')).default(q)
}
