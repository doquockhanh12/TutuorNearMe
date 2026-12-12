import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarSlot, offeringView, retryOperation, tutorTransactionLabel, tutorFeeInput, tutorMoney } from '../src/api/tutor.js';

test('offering money preserves decimal strings beyond Number precision', () => {
  assert.equal(tutorFeeInput('9007199254740993'), '9007199254740993');
  assert.equal(tutorMoney('9007199254740993'), '9.007.199.254.740.993 đ');
  assert.equal(tutorFeeInput('9223372036854775807'), '9223372036854775807');
  for (const invalid of ['0', '-1', '1.5', '1e6', '9223372036854775808']) assert.equal(tutorFeeInput(invalid), null);
  assert.equal(tutorMoney(Number.MAX_SAFE_INTEGER + 1), 'Chưa có học phí');
  assert.equal(tutorFeeInput(Number.MAX_SAFE_INTEGER + 1), null);
});

test('ledger labels never misidentify test funding as a payout', () => {
  assert.equal(tutorTransactionLabel('deposit'), 'Nguồn tiền thử nghiệm');
  assert.equal(tutorTransactionLabel('payout'), 'Chi trả');
  assert.equal(tutorTransactionLabel('future_type'), 'Giao dịch sổ cái');
});

test('TUT-04 offering mapper preserves the identity, terms and exact VND fee of sibling offerings', () => {
  const row = { id: 'offering-a', discipline_id: 'math', status: 'active', session_minutes: 73,
    feePerSessionMinor: '9007199254740993', disciplines: { name: 'Toán' },
    tutor_offering_formats: [{ format: 'online' }],
    tutor_offering_education_levels: [{ education_level_id: 'grade-9' }] };
  const mapped = offeringView(row);
  assert.equal(mapped.feePerSessionMinor, row.feePerSessionMinor);
  assert.equal(mapped.sessionMinutes, 73);
  assert.equal(mapped.subjectId, 'math');
  assert.deepEqual(mapped.educationLevelIds, ['grade-9']);
  assert.deepEqual(mapped.teachingFormats, ['online']);
  assert.equal(mapped.published, true);
  const sibling = offeringView({
    id: 'offering-b', discipline_id: 'music', status: 'draft', session_minutes: 30,
    feePerSessionMinor: '180000', disciplines: { name: 'Âm nhạc' },
    tutor_offering_formats: [{ format: 'in_person' }],
  });
  assert.equal(sibling.id, 'offering-b');
  assert.equal(sibling.subjectId, 'music');
  assert.equal(sibling.sessionMinutes, 30);
  assert.equal(sibling.feePerSessionMinor, '180000');
  assert.deepEqual(sibling.teachingFormats, ['in_person']);
  assert.deepEqual(sibling.educationLevelIds, []);
  assert.equal(sibling.published, false);
  assert.equal(tutorMoney(offeringView({ id: 'incomplete' }).feePerSessionMinor), 'Chưa có học phí');
});

test('calendar mapper preserves original slot interval without splitting', () => {
  const row = { id: 'slot-a', starts_at: '2026-11-01T11:00:00.000Z', ends_at: '2026-11-01T13:00:00.000Z' };
  const mapped = calendarSlot(row, 'tutor-a');
  assert.equal(mapped.id, 'slot-a');
  assert.equal(mapped.tutorId, 'tutor-a');
  assert.equal(mapped.end - mapped.start, 120);
  assert.equal(mapped.startsAt, row.starts_at);
  assert.equal(mapped.endsAt, row.ends_at);
});

test('uncertain mutation retries preserve operation id; successful operation releases it', async () => {
  const mutate = retryOperation(); const seen = [];
  const failed = id => { seen.push(id); return Promise.resolve({ ok: false, status: 0, error: 'timeout' }); };
  const succeeded = id => { seen.push(id); return Promise.resolve({ ok: true }); };
  await mutate('apply', { classId: 'a' }, failed);
  await mutate('apply', { classId: 'a' }, succeeded);
  await mutate('apply', { classId: 'a' }, succeeded);
  assert.equal(seen[0], seen[1]);
  assert.notEqual(seen[1], seen[2]);
});

test('calendar mapper keeps end-of-day and cross-midnight durations positive', () => {
  for (const [startsAt, endsAt] of [
    ['2026-11-01T22:00:00+07:00', '2026-11-02T00:00:00+07:00'],
    ['2026-11-01T23:30:00+07:00', '2026-11-02T01:30:00+07:00'],
  ]) {
    const mapped = calendarSlot({ id: 'midnight-slot', startsAt, endsAt }, 'tutor-a');
    assert.equal(mapped.end - mapped.start, 120);
    assert.equal(mapped.endsAt, new Date(endsAt).toISOString());
    assert.ok(mapped.end > mapped.start);
  }
});
