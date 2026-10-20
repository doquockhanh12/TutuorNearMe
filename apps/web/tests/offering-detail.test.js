import assert from 'node:assert/strict';
import test from 'node:test';
import { mapOfferingDetail, loadOfferingDetail } from '../src/api/offeringDetail.js';
import { offeringProposalRanges, removeSelectedProposal } from '../src/features/learner/profileSelection.js';
import { weekDates } from '../src/data/tutorSchedule.js';

const record = {
  id: 'offering-1', tutorId: 'tutor-1', title: 'Math', description: 'Algebra basics',
  discipline: { id: 'math', name: 'Toán' }, educationLevels: [{ id: 'grade8', name: 'Lớp 8' }],
  formats: ['online'], feePerSessionMinor: '9007199254740993', currency: 'VND', sessionMinutes: 60,
  topics: [{ id: 'algebra', name: 'Algebra' }], skillLevels: [], minAge: null, maxAge: null,
  schedule: { timezone: 'Asia/Ho_Chi_Minh', weeklySlots: [{ id: 'proposal-1', weekday: 1, startsAt: '09:00', sessionMinutes: 60 }] },
  tutor: { id: 'tutor-1', displayName: 'Tutor Name', publicSlug: 'tutor', bio: 'Bio', university: 'University',
    major: 'Math', teachingApproach: 'Practice', experienceMonths: 24, rating: { average: 4.5, count: 8 } },
};

test('rich detail maps one API response to the existing profile and preserves exact offering price and rating', () => {
  const mapped = mapOfferingDetail(record);
  assert.equal(mapped.id, 'tutor-1'); assert.equal(mapped.selectedOffering.id, 'offering-1');
  assert.equal(mapped.selectedOffering.feePerSessionMinor, '9007199254740993'); assert.equal(mapped.price, null);
  assert.equal(mapped.sessionMinutes, 60); assert.deepEqual(mapped.levels, ['Lớp 8']);
  assert.deepEqual(mapped.formats, ['Trực tuyến']); assert.equal(mapped.approach, 'Practice');
  assert.deepEqual(mapped.ratingSummary, { averageRating: 4.5, reviewCount: 8, hasReviews: true });
  assert.equal(mapped.image, null); assert.equal(mapped.location, ''); assert.deepEqual(mapped.areas, []);
});

test('new profile detail loads a single bound offering endpoint without catalog or availability fan-out', async () => {
  const original = globalThis.fetch, calls = [];
  globalThis.fetch = async path => { calls.push(path); return new Response(JSON.stringify(record), { status: 200 }); };
  try {
    const tutor = await loadOfferingDetail('tutor-1', 'offering-1');
    assert.equal(tutor.selectedOffering.id, 'offering-1');
    assert.deepEqual(calls, ['/api/tutors/tutor-1/offerings/offering-1']);
  } finally { globalThis.fetch = original; }
});

test('weekly proposal preview keeps its server ID, individual duration and explicit timezone across weeks', () => {
  const first = offeringProposalRanges(record.schedule, weekDates(0, new Date(2030, 0, 7)));
  const next = offeringProposalRanges(record.schedule, weekDates(1, new Date(2030, 0, 7)));
  assert.equal(first[0].id, 'proposal-1'); assert.equal(next[0].id, first[0].id);
  assert.equal(first[0].start, 540); assert.equal(first[0].end, 600); assert.equal(first[0].timezone, 'Asia/Ho_Chi_Minh');
  assert.notEqual(first[0].date, next[0].date);
  assert.deepEqual(removeSelectedProposal(first, next[0]), []);
  assert.deepEqual(offeringProposalRanges(null, []), []);
});

test('overlapping weekly proposals remain independent choices and are not merged into occupancy', () => {
  const schedule = { ...record.schedule, weeklySlots: [...record.schedule.weeklySlots,
    { id: 'proposal-2', weekday: 1, startsAt: '09:30', sessionMinutes: 90 }] };
  const ranges = offeringProposalRanges(schedule, weekDates(0, new Date(2030, 0, 7)));
  assert.equal(ranges.length, 2); assert.equal(ranges[1].end - ranges[1].start, 90);
  assert.deepEqual(removeSelectedProposal(ranges, ranges[0]), [ranges[1]]);
});
