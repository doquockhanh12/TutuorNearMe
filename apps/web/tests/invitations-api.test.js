import test from 'node:test';
import assert from 'node:assert/strict';
import { invitationPayload, loadInvitationOfferings } from '../src/api/invitations.js';
const thread = { id: 'thread', classPostId: 'class' };
const post = { id: 'class', status: 'open', moderationStatus: 'approved', format: 'Online' };
test('class invitation omits caller price, schedule and availability IDs', () => {
  assert.deepEqual(invitationPayload('operation', { offeringId: 'offering', sessionFee: '1', proposals: [{ id: 'slot' }], format: 'in_person', addressId: 'forged' }, { thread, classPosts: [post] }),
    { operationId: 'operation', offeringId: 'offering', format: 'online' });
});
test('class invitation never falls back to generic slot booking', () => {
  assert.throws(() => invitationPayload('op', {}, { thread, classPosts: [{ ...post, id: 'other' }] }), /Không tải/);
  assert.throws(() => invitationPayload('op', {}, { thread, classPosts: [{ ...post, format: 'offline' }] }), /địa chỉ/);
  assert.throws(() => invitationPayload('op', {}, { thread, classPosts: [{ ...post, status: 'matched' }] }), /không còn mở/);
});
test('generic invitation keeps complete original slot IDs and no price', () => {
  assert.deepEqual(invitationPayload('op', { offeringId: 'offering', sessionFee: '1', proposals: [{ id: 'a' }, { id: 'b' }] }, { thread: { id: 'thread' } }),
    { operationId: 'op', format: 'online', offeringId: 'offering', scheduleSlotIds: ['a', 'b'] });
  assert.throws(() => invitationPayload('op', { offeringId: 'offering', proposals: [{ id: 'a' }, { id: 'a' }] }, { thread: { id: 'thread' } }), /khung lịch/);
});

test('invitation offering selector reads the requested server page and exactly one owned detail', async () => {
  const previous = globalThis.fetch, calls = [];
  const rows = ['offering-a', 'offering-b'].map(id => ({ id, status: 'active', tutor_offering_formats: [{ format: 'online' }] }));
  const meta = { page: 3, limit: 20, hasMore: true };
  globalThis.fetch = async path => {
    const url = new URL(path, 'http://localhost'); calls.push(url);
    return new Response(JSON.stringify(url.pathname === '/api/tutors/me/offerings'
      ? { data: rows, meta } : { ...rows[1], schedule: { timezone: 'Asia/Ho_Chi_Minh', weeklySlots: [{ id: 'slot' }] } }), { status: 200 });
  };
  try {
    const result = await loadInvitationOfferings({ page: 3, offeringId: 'offering-b' });
    assert.equal(result.ok, true);
    assert.deepEqual(result.meta, meta);
    assert.equal(result.selectedOfferingId, 'offering-b');
    assert.equal(result.data[1].schedule.weeklySlots[0].id, 'slot');
    assert.equal(calls.length, 2);
    assert.equal(calls[0].searchParams.get('page'), '3');
    assert.equal(calls[0].searchParams.get('status'), 'active');
    assert.equal(calls[0].searchParams.get('limit'), '20');
    assert.equal(calls[1].pathname, '/api/tutors/me/offerings/offering-b');
    assert.equal(calls.some(url => url.pathname.includes('availability')), false);
  } finally { globalThis.fetch = previous; }
});

test('failed or stale-page invitation selection provides no sendable offering data', async () => {
  const previous = globalThis.fetch, calls = [];
  globalThis.fetch = async path => {
    calls.push(path);
    return new Response(JSON.stringify({ data: [{ id: 'current', tutor_offering_formats: [{ format: 'online' }] }], meta: { page: 2, limit: 20, hasMore: false } }), { status: 200 });
  };
  try {
    const stale = await loadInvitationOfferings({ page: 2, offeringId: 'previous-page' });
    assert.equal(stale.ok, false);
    assert.equal(stale.data, undefined);
    assert.equal(calls.length, 1, 'a selection outside the current page never reads a detail');
    globalThis.fetch = async path => new Response(JSON.stringify(path.includes('?') ? { data: [{ id: 'current', tutor_offering_formats: [{ format: 'online' }] }], meta: { page: 2, limit: 20, hasMore: false } } : { message: 'Unavailable' }), { status: path.includes('?') ? 200 : 503 });
    const failed = await loadInvitationOfferings({ page: 2 });
    assert.equal(failed.ok, false);
    assert.equal(failed.selectedOfferingId, undefined);
  } finally { globalThis.fetch = previous; }
});
