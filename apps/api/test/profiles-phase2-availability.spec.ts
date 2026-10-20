import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/prisma/prisma.service.js';
import { TutorsService } from '../src/tutors/tutors.service.js';

const from = '2035-01-01T00:00:00Z';
const to = '2035-01-02T00:00:00Z';
const slot = { startsAt: '2035-01-01T10:00:00Z', endsAt: '2035-01-01T10:45:00Z' };
function harness() {
  const state = { role: 'tutor', status: 'active', pending: false, application: false, offer: false, pendingSlotIds: [] as string[], offerSlotIds: [] as string[] };
  const tx = {
    $queryRaw: vi.fn(async (sql: TemplateStringsArray, ...values: unknown[]) => {
      const query = sql.join('');
      if (query.includes('FROM public.users')) return [{ role: state.role, status: state.status }];
      if (query.includes('FROM public.tutor_profiles')) return [{ id: 'tutor' }];
      const affected = JSON.parse(values[0] as string) as Array<{ id: string }>;
      return [{
        has_pending_request: state.pending || affected.some(row => state.pendingSlotIds.includes(row.id)),
        has_application: state.application,
        has_pending_offer: state.offer || affected.some(row => state.offerSlotIds.includes(row.id)),
      }];
    }),
    tutor_profiles: { findUniqueOrThrow: vi.fn().mockResolvedValue({ id: 'tutor', session_minutes: 45, availability_revision: 3n }) },
    tutor_availability_slots: { findMany: vi.fn().mockResolvedValue([]), updateMany: vi.fn().mockResolvedValue({ count: 1 }), createMany: vi.fn().mockResolvedValue({ count: 1 }) },
    confirmed_schedule_slots: { findFirst: vi.fn().mockResolvedValue(null) },
  };
  const prisma = { $transaction: vi.fn(async (work: (tx: unknown) => unknown) => work(tx)) };
  return { state, tx, service: new TutorsService(prisma as unknown as PrismaService) };
}
const input = (slots = [slot], expectedRevision = '3') => ({ from, to, slots, expectedRevision });
const assertNoWrites = (h: ReturnType<typeof harness>) => {
  expect(h.tx.tutor_availability_slots.updateMany).not.toHaveBeenCalled();
  expect(h.tx.tutor_availability_slots.createMany).not.toHaveBeenCalled();
};
describe('phase 2 owned availability mutation', () => {
  it('publishes independently supplied adjacent intervals without merging or profile duration', async () => {
    const h = harness();
    const submitted = [slot, { startsAt: slot.endsAt, endsAt: '2035-01-01T12:22:30Z' }];
    const result = await h.service.updateOwnAvailability('owner', input(submitted));
    expect(result.availability_revision).toBe('3');
    expect(h.tx.tutor_availability_slots.createMany).toHaveBeenCalledExactlyOnceWith({ data: submitted.map(row => ({
      tutor_id: 'tutor', starts_at: new Date(row.startsAt), ends_at: new Date(row.endsAt), status: 'available',
    })) });
    expect(h.tx.$queryRaw.mock.calls[0][0].join('')).toContain('FOR UPDATE');
  });
  it.each([1, 60000, 30 * 60000, 120 * 60000, 600 * 60000])('accepts any positive slot duration: %i milliseconds', async duration => {
    const h = harness(); const startsAt = new Date(from).getTime();
    const requested = { startsAt: from, endsAt: new Date(startsAt + duration).toISOString() };
    await h.service.updateOwnAvailability('owner', input([requested]));
    expect(h.tx.tutor_availability_slots.createMany).toHaveBeenCalledExactlyOnceWith({ data: [{
      tutor_id: 'tutor', starts_at: new Date(requested.startsAt), ends_at: new Date(requested.endsAt), status: 'available',
    }] });
  });
  it.each([
    [slot, slot],
    [{ startsAt: slot.startsAt, endsAt: slot.startsAt }],
    [{ startsAt: slot.endsAt, endsAt: slot.startsAt }],
    [{ startsAt: '2034-12-31T23:30:00Z', endsAt: '2035-01-01T00:15:00Z' }],
    [{ startsAt: '2035-01-01T23:30:00Z', endsAt: '2035-01-02T00:15:00Z' }],
    [{ startsAt: 'invalid', endsAt: slot.endsAt }],
  ])('rejects invalid, overlapping or nonpositive intervals %j', async (...slots) => {
    const h = harness(); await expect(h.service.updateOwnAvailability('owner', input(slots))).rejects.toMatchObject({ status: 400 }); assertNoWrites(h);
  });
  it('rejects stale revision and malformed revision', async () => {
    const h = harness();
    await expect(h.service.updateOwnAvailability('owner', input([slot], '2'))).rejects.toMatchObject({ status: 409 });
    await expect(h.service.updateOwnAvailability('owner', input([slot], '-1'))).rejects.toMatchObject({ status: 400 }); assertNoWrites(h);
  });
  it('rejects a replacement boundary that intersects only part of an existing available slot', async () => {
    const h = harness(); h.tx.tutor_availability_slots.findMany.mockResolvedValue([{ id: 'old', starts_at: new Date('2034-12-31T23:45:00Z'), ends_at: new Date('2035-01-01T00:30:00Z') }]);
    await expect(h.service.updateOwnAvailability('owner', input())).rejects.toMatchObject({ status: 409 }); assertNoWrites(h);
  });
  const existingSlot = { id: 'old', starts_at: new Date(slot.startsAt), ends_at: new Date(slot.endsAt) };
  const later = { startsAt: '2035-01-01T14:00:00Z', endsAt: '2035-01-01T15:00:00Z' };
  it('preserves IDs and revision on a no-op even with pending requests, offers and selected application history', async () => {
    const h = harness(); Object.assign(h.state, { pending: true, offer: true, application: true });
    h.tx.tutor_availability_slots.findMany.mockResolvedValue([existingSlot]);
    const result = await h.service.updateOwnAvailability('owner', input());
    expect(result.availability_revision).toBe('3'); assertNoWrites(h);
    expect(h.tx.$queryRaw).toHaveBeenCalledTimes(2);
  });
  it('adds an unrelated slot without cancelling or replacing the slot used by a pending relationship', async () => {
    const h = harness(); Object.assign(h.state, { pending: true, offer: true, application: true });
    h.tx.tutor_availability_slots.findMany.mockResolvedValue([existingSlot]);
    await h.service.updateOwnAvailability('owner', input([slot, later]));
    expect(h.tx.tutor_availability_slots.updateMany).not.toHaveBeenCalled();
    expect(h.tx.tutor_availability_slots.createMany).toHaveBeenCalledWith({ data: [{
      tutor_id: 'tutor', starts_at: new Date(later.startsAt), ends_at: new Date(later.endsAt), status: 'available',
    }] });
    expect(h.tx.$queryRaw).toHaveBeenCalledTimes(2);
  });
  it.each(['pending', 'offer'] as const)('protects only changed slots with %s dependencies', async (key) => {
    const h = harness(); h.state[key] = true;
    h.tx.tutor_availability_slots.findMany.mockResolvedValue([existingSlot]);
    await expect(h.service.updateOwnAvailability('owner', input([]))).rejects.toMatchObject({
      status: 409, response: { code: 'AVAILABILITY_HAS_ACTIVE_DEPENDENCIES' },
    }); assertNoWrites(h);
  });
  it('allows changing an unrelated slot while another preserved slot has a pending request and invitation', async () => {
    const h = harness();
    const kept = { id: 'kept', starts_at: new Date(later.startsAt), ends_at: new Date(later.endsAt) };
    h.state.pendingSlotIds.push('kept'); h.state.offerSlotIds.push('kept');
    h.tx.tutor_availability_slots.findMany.mockResolvedValue([existingSlot, kept]);
    await h.service.updateOwnAvailability('owner', input([later]));
    expect(h.tx.tutor_availability_slots.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['old'] }, tutor_id: 'tutor', status: 'available' }, data: { status: 'cancelled' },
    });
    expect(h.tx.tutor_availability_slots.createMany).not.toHaveBeenCalled();
  });
  it.each(['pending', 'offer'] as const)('does not replace a %s source slot even when only its unused tail would change', async key => {
    const h = harness(); h.state[key] = true;
    h.tx.tutor_availability_slots.findMany.mockResolvedValue([existingSlot]);
    await expect(h.service.updateOwnAvailability('owner', input([{
      startsAt: slot.startsAt, endsAt: '2035-01-01T10:30:00Z',
    }]))).rejects.toMatchObject({ status: 409, response: { code: 'AVAILABILITY_HAS_ACTIVE_DEPENDENCIES' } });
    assertNoWrites(h);
  });
  it('checks removed source IDs, including whole-slot tails beyond a requested lesson, not the full replacement window', async () => {
    const h = harness(); const kept = { id: 'kept', starts_at: new Date(later.startsAt), ends_at: new Date(later.endsAt) };
    h.tx.tutor_availability_slots.findMany.mockResolvedValue([existingSlot, kept]);
    await h.service.updateOwnAvailability('owner', input([later]));
    const call = h.tx.$queryRaw.mock.calls[2] as unknown as [TemplateStringsArray, string, string, string];
    expect(JSON.parse(call[1])).toEqual([{ id: 'old', starts_at: existingSlot.starts_at.toISOString(), ends_at: existingSlot.ends_at.toISOString() }]);
    expect(call[0].join('')).toContain('a.id = rss.source_tutor_availability_slot_id');
    expect(call[0].join('')).toContain('a.id = oss.source_tutor_availability_slot_id');
    expect(call[0].join('')).toContain("co.status = 'pending'");
    expect(call[0].join('')).toContain('co.expires_at > clock_timestamp()');
    expect(call[0].join('')).not.toContain('class_applications');
    expect(h.tx.tutor_availability_slots.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['old'] }, tutor_id: 'tutor', status: 'available' }, data: { status: 'cancelled' },
    });
  });
  it('allows slot removal despite submitted or historical selected applications: apply does not consume availability', async () => {
    const h = harness(); h.state.application = true;
    h.tx.tutor_availability_slots.findMany.mockResolvedValue([existingSlot]);
    await h.service.updateOwnAvailability('owner', input([]));
    expect(h.tx.tutor_availability_slots.updateMany).toHaveBeenCalledTimes(1);
    expect(h.tx.confirmed_schedule_slots.findFirst).not.toHaveBeenCalled();
  });
  it('checks a changed interval against confirmed lessons even when the application was selected', async () => {
    const h = harness(); h.state.application = true;
    h.tx.tutor_availability_slots.findMany.mockResolvedValue([existingSlot]);
    h.tx.confirmed_schedule_slots.findFirst.mockResolvedValue({ id: 'confirmed' });
    await expect(h.service.updateOwnAvailability('owner', input([{ startsAt: slot.startsAt, endsAt: later.endsAt }]))).rejects.toMatchObject({
      status: 409, response: { code: 'CONFIRMED_SCHEDULE_CONFLICT' },
    }); assertNoWrites(h);
  });
  it('fails closed when a removed slot changes before its conditional cancellation', async () => {
    const h = harness(); h.tx.tutor_availability_slots.findMany.mockResolvedValue([existingSlot]);
    h.tx.tutor_availability_slots.updateMany.mockResolvedValue({ count: 0 });
    await expect(h.service.updateOwnAvailability('owner', input([later]))).rejects.toMatchObject({
      status: 409, response: { code: 'AVAILABILITY_REVISION_CONFLICT' },
    });
    expect(h.tx.tutor_availability_slots.createMany).not.toHaveBeenCalled();
  });
  it.each(['revision', 'confirmed', 'pending', 'offer'] as const)('rechecks %s after waiting for the shared booking lock', async (change) => {
    const h = harness(); h.tx.tutor_availability_slots.findMany.mockResolvedValue([existingSlot]);
    let release!: () => void;
    const locked = new Promise<void>(resolve => { release = resolve; });
    h.tx.$queryRaw.mockImplementationOnce(async () => { await locked; return [{ role: 'tutor', status: 'active' }]; });
    const editing = h.service.updateOwnAvailability('owner', input([later]));
    assertNoWrites(h);
    if (change === 'revision') h.tx.tutor_profiles.findUniqueOrThrow.mockResolvedValue({ id: 'tutor', session_minutes: 45, availability_revision: 4n });
    else if (change === 'confirmed') h.tx.confirmed_schedule_slots.findFirst.mockResolvedValue({ id: 'confirmed' });
    else h.state[change] = true;
    const rejected = expect(editing).rejects.toMatchObject({ status: 409 });
    release(); await rejected; assertNoWrites(h);
  });
  it('rejects a slot which starts while waiting for participant locks', async () => {
    const h = harness();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(new Date(slot.startsAt).getTime());
    try {
      await expect(h.service.updateOwnAvailability('owner', input())).rejects.toMatchObject({
        status: 409, response: { code: 'AVAILABILITY_SLOT_EXPIRED' },
      }); assertNoWrites(h);
    } finally { clock.mockRestore(); }
  });
  it('protects confirmed lessons and leaves all history intact', async () => {
    const h = harness(); h.tx.confirmed_schedule_slots.findFirst.mockResolvedValue({ id: 'confirmed' });
    await expect(h.service.updateOwnAvailability('owner', input())).rejects.toMatchObject({ status: 409 }); assertNoWrites(h);
  });
  it.each([{ role: 'learner', status: 'active', expected: 404 }, { role: 'tutor', status: 'suspended', expected: 403 }])('checks account authority inside the transaction: %j', async ({ role, status, expected }) => {
    const h = harness(); Object.assign(h.state, { role, status });
    await expect(h.service.updateOwnAvailability('owner', input())).rejects.toMatchObject({ status: expected }); assertNoWrites(h);
  });
  it('cancels only owned available records, preserving confirmed and invalidated history', async () => {
    const h = harness(); h.tx.tutor_availability_slots.findMany.mockResolvedValue([{ id: 'old', starts_at: new Date(slot.startsAt), ends_at: new Date(slot.endsAt) }]);
    await h.service.updateOwnAvailability('owner', input([]));
    expect(h.tx.tutor_availability_slots.updateMany).toHaveBeenCalledWith({ where: { id: { in: ['old'] }, tutor_id: 'tutor', status: 'available' }, data: { status: 'cancelled' } });
    expect(h.tx.tutor_availability_slots.createMany).not.toHaveBeenCalled();
  });
});
