import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const { expect } = createRequire(new URL('../../../../../../apps/web/package.json', import.meta.url))(
  '@playwright/test',
)
export default async function calendar(q) {
  const { log, learners, tutors, call, subject, errors } = q
  for (const l of learners) {
    const path = '/api/requests/' + l.linked
    await call(l, path)
    await call(l.chosen.t, path)
    await call(learners[(l.i + 1) % 10], path, undefined, 404)
    await call(tutors[l.i], path, undefined, 404)
  }
  log('request-ownership', { participant200: 20, nonparticipant404: 20 })
  const counters = (q.ui = { pages: 0, links: 0 })
  async function show(a, l) {
    const p = await a.ctx.newPage()
    p.on('pageerror', (err) => errors.push(err.name))
    try {
      p.setDefaultTimeout(9000)
      await p.clock.setFixedTime(l.lessons[0].starts_at)
      const isLearner = a.role === 'learner'
      const url = isLearner ? '/learner/schedule' : '/tutor/timetable'
      await p.goto(url)
      await p.reload()
      for (const [i, lesson] of l.lessons.entries()) {
        const event = p
          .locator('.weekly-timeline')
          .getByRole('button', {
            name: new RegExp(
              '(?:' + subject + '|' + l.title + ').*' + lesson.starts_at.toISOString().slice(0, 10),
            ),
          })
        await expect(event).toHaveCount(1, { timeout: 8500 })
        await event.click()
        const modal = p.getByRole('dialog')
        await expect(modal.getByRole('link', { name: /Mở chi tiết lớp học/ })).toHaveAttribute(
          'href',
          new RegExp(lesson.id + '$'),
        )
        counters.links++
        await modal.getByRole('button', { name: /Đóng/ }).click()
        if (i < 3) await p.getByRole('button', { name: 'Tuần sau' }).click()
      }
      counters.pages++
    } catch (e) {
      log('ui-block', {
        learner: l.i,
        role: a.role,
        at: e.stack?.match(/calendars\.mjs:\d+/)?.[0],
        auth: new URL(p.url()).pathname === '/login',
        ...counters,
      })
      throw e
    } finally {
      await p.close()
    }
  }
  for (const l of learners) {
    await Promise.all([show(l, l), show(l.chosen.t, l)])
    log('pair-calendars', { pair: l.i + 1, ...counters })
  }
  assert.equal(counters.links, 80)
  assert.equal(errors.length, 0)
  return 'done'
}
