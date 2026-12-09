import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import {
  approve, create, db, deposit, expectBound, launchedOfferings, learner, pathFor, post, responseFor, total, tutor,
} from './s2-learner-direct-fixture.mjs';

async function boundRequest(offering, goal) {
  const id = await create(offering, goal);
  await approve(id);
  await post(learner, pathFor(id, 'fund'), { operationId: randomUUID() }, 200);
  await expectBound(id);
  return id;
}

async function readSnapshot(requestId) {
  const { rows: [snapshot] } = await db.query(`SELECT frozen_at, participants
    FROM tnm_private.class_participant_legal_snapshots WHERE request_id=$1`, [requestId]);
  const { rows: [request] } = await db.query(`SELECT offering_id, status, fee_per_session_minor::text AS fee, currency
    FROM public.tutoring_requests WHERE id=$1`, [requestId]);
  const { rows: lessons } = await db.query(`SELECT id, starts_at, ends_at, fee_per_session_minor::text AS fee, currency
    FROM public.lessons WHERE request_id=$1 ORDER BY starts_at,id`, [requestId]);
  return { snapshot, request, lessons };
}

test('TUT-23 desktop occupation changes are reflected only in a new agreement and preserve the fee and bound lessons on the earlier class', { timeout: 120_000 }, async () => {
  await deposit(2 * total);
  const [firstOffering, secondOffering] = launchedOfferings;
  const first = await boundRequest(firstOffering, 'Xếp lịch thỏa thuận đầu tiên để giữ nguyên dữ liệu khi sửa hồ sơ.');
  const before = await readSnapshot(first);
  expect(before.snapshot.participants.tutor).toMatchObject({ accountId: tutor.id, occupation: { kind: 'other', occupation_name: 'Synthetic occupation', workplace_name: 'Synthetic workplace' } });
  expect(before.snapshot.participants.learner.accountId).toBe(learner.id);
  expect(before.request).toEqual({ offering_id: firstOffering.id, status: 'accepted', fee: '180000', currency: 'VND' });
  expect(before.lessons.map(lesson => ({ amount: lesson.fee, currency: lesson.currency }))).toEqual(Array(4).fill({ amount: '180000', currency: 'VND' }));

  const tutorProfile = '/api/tutors/me/profile';
  const newOccupation = 'Nghề nghiệp mới sau giao kết';
  const newWorkplace = 'Đơn vị tổng hợp sau giao kết';
  await tutor.page.goto('/tutor/profile');
  const card = tutor.page.getByTestId('tutor-occupation-profile-card');
  const occupation = card.getByRole('textbox', { name: 'Nghề nghiệp', exact: true });
  await expect(occupation).toHaveValue('Synthetic occupation');
  await occupation.fill(newOccupation);
  await card.getByLabel(/^Đơn vị đang công tác/).fill(newWorkplace);
  const ack = responseFor(tutor.page, 'PATCH', tutorProfile);
  await card.getByRole('button', { name: /Lưu chức vụ/ }).click();
  expect((await ack).status()).toBe(200);
  await expect(card.getByRole('status')).toContainText('Đã lưu');
  await tutor.page.reload();
  await expect(occupation).toHaveValue(newOccupation);

  const second = await boundRequest(secondOffering, 'Xếp lịch thỏa thuận mới dùng nghề và nơi làm việc vừa cập nhật.');
  const after = await readSnapshot(second);
  expect(after.snapshot.participants.tutor).toMatchObject({ accountId: tutor.id, occupation: { kind: 'other', occupation_name: newOccupation, workplace_name: newWorkplace } });
  expect(after.snapshot.frozen_at.getTime()).toBeGreaterThan(before.snapshot.frozen_at.getTime());
  expect(after.request).toEqual({ ...before.request, offering_id: secondOffering.id });
  expect(after.lessons).toHaveLength(4);
  expect(after.lessons.some(next => before.lessons.some(old => next.id === old.id || +next.starts_at === +old.starts_at))).toBe(false);
  expect(await readSnapshot(first)).toEqual(before);

  const oldClass = `/learner/classes/${first}`;
  await learner.page.goto(oldClass);
  await expect(learner.page.locator('.learner-class-detail-identity')).toContainText('Gia sư thử giữ phí');
  await expect(learner.page.locator('.session-milestone-node')).toHaveCount(4);
  await learner.page.reload();
  await expect(learner.page.locator('.session-milestone-node')).toHaveCount(4);
  expect(await readSnapshot(first)).toEqual(before);
  console.log('TUT-23 desktop old agreement retains occupation, VND, four Lesson IDs and dates after profile edit and a second BIND');
});
