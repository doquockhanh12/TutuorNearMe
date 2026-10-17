import test from 'node:test';
import assert from 'node:assert/strict';
import { invitationPayload } from '../src/api/invitations.js';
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
    { operationId: 'op', format: 'online', offeringId: 'offering', availabilitySlotIds: ['a', 'b'] });
  assert.throws(() => invitationPayload('op', { offeringId: 'offering', proposals: [{ id: 'a' }, { id: 'a' }] }, { thread: { id: 'thread' } }), /slot/);
});
