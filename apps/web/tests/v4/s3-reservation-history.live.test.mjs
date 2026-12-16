import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { approve, create, db, deposit, expectBound, launchedOfferings, learner, pathFor, post, responseFor, total, tutor } from './s2-learner-direct-fixture.mjs';

test('MAT-07 bound terms, price and both desktop schedules survive later source changes', { timeout: 150000 }, async () => {
  const offering = launchedOfferings[0];
  const id = await create(offering, 'Giữ thỏa thuận khi gói dạy thay đổi.');
  await approve(id); await deposit(total);
  await post(learner, pathFor(id, 'fund'), { operationId: randomUUID() }, 200);
  await expectBound(id);
  async function snapshot() {
    const legal = (await db.query('SELECT frozen_at,participants FROM tnm_private.class_participant_legal_snapshots WHERE request_id=$1', [id])).rows;
    const request = (await db.query('SELECT status,offering_id,fee_per_session_minor::text AS fee,currency FROM public.tutoring_requests WHERE id=$1', [id])).rows;
    const lessons = (await db.query(`SELECT id,starts_at,ends_at,status,fee_per_session_minor::text AS fee,currency
      FROM public.lessons WHERE request_id=$1 ORDER BY starts_at,id`, [id])).rows;
    const slots = (await db.query('SELECT id,starts_at,ends_at,status FROM public.confirmed_schedule_slots WHERE request_id=$1 ORDER BY starts_at,id', [id])).rows;
    const reservation = (await db.query('SELECT amount_minor::text AS amount,session_count,status FROM tnm_private.request_tuition_reservations WHERE request_id=$1', [id])).rows;
    return { legal, request, lessons, slots, reservation };
  }
  const before = await snapshot();
  expect(before.lessons).toHaveLength(4);
  expect(before.lessons.map(row => [row.fee, row.currency])).toEqual(Array(4).fill(['180000', 'VND']));
  expect(before.reservation).toEqual([{ amount: '720000', session_count: 4, status: 'bound' }]);
  expect(before.legal[0].participants.tutor.occupation.occupation_name).toBe('Synthetic occupation');
  await tutor.page.goto('/tutor/profile');
  const card = tutor.page.getByTestId('tutor-occupation-profile-card');
  await card.getByRole('textbox', { name: 'Nghề nghiệp', exact: true }).fill('Nghề mới sau khi chốt');
  await card.getByLabel(/^Đơn vị đang công tác/).fill('Đơn vị mới sau khi chốt');
  const saved = responseFor(tutor.page, 'PATCH', '/api/tutors/me/profile');
  await card.getByRole('button', { name: /Lưu chức vụ/ }).click();
  expect((await saved).status()).toBe(200);
  const csrf = await tutor.page.request.get('/api/auth/csrf/session', { headers: tutor.headers });
  const headers = { ...tutor.headers, Origin: new URL(tutor.page.url()).origin, 'X-CSRF-Token': (await csrf.json()).csrfToken };
  const path = `/api/tutors/me/offerings/${offering.id}`;
  const edited = await tutor.page.request.patch(path, { headers, data: { title: 'Gói dạy đổi sau khi chốt', schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday: 3, startsAt: '10:00' }] } } });
  expect(edited.status()).toBe(409);
  const source = (await db.query(`SELECT o.discipline_id,e.education_level_id FROM public.tutor_offerings o
    JOIN public.tutor_offering_education_levels e ON e.offering_id=o.id WHERE o.id=$1`, [offering.id])).rows[0];
  const later = await tutor.page.request.post('/api/tutors/me/offerings', { headers, data: { operationId: randomUUID(),
    title: 'Gói dạy mới sau khi chốt', description: 'Thỏa thuận mới cho lịch và học phí sau.',
    disciplineId: source.discipline_id, educationLevelIds: [source.education_level_id], sessionMinutes: 45, formats: ['online'],
    feePerSessionMinor: '200000', status: 'draft', schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday: 3, startsAt: '10:00' }] } } });
  expect(later.status(), await later.text()).toBe(201);
  const newOffering = await later.json();
  expect(newOffering).toMatchObject({ feePerSessionMinor: '200000', status: 'draft' });
  expect(newOffering.id).not.toBe(offering.id);
  expect(await snapshot()).toEqual(before);
  for (const [page, route] of [[learner.page, '/learner/schedule'], [tutor.page, '/tutor/timetable']]) {
    await page.clock.setFixedTime(before.lessons[0].starts_at);
    await page.goto(route); await page.reload();
    for (const [index, lesson] of before.lessons.entries()) {
      const event = page.locator('.weekly-timeline').getByRole('button', { name: new RegExp(`Đại số kiểm tra yêu cầu.*${lesson.starts_at.toISOString().slice(0, 10)}`) });
      await expect(event).toHaveCount(1);
      await event.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByRole('link', { name: /Mở chi tiết lớp học/ })).toHaveAttribute('href', page === learner.page ? `/learner/classes/${id}?lesson=${lesson.id}&source=request` : `/tutor/classes/${lesson.id}`);
      await dialog.getByRole('button', { name: /Đóng/ }).click();
      if (index < 3) await page.getByRole('button', { name: 'Tuần sau' }).click();
    }
  }
  expect(await snapshot()).toEqual(before);
});
