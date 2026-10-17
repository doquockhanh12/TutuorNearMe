import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/prisma/prisma.service.js';
import { TutorsService } from '../src/tutors/tutors.service.js';

const from = '2035-01-01T00:00:00Z';
const to = '2035-01-02T00:00:00Z';
const slot = { startsAt: '2035-01-01T10:00:00Z', endsAt: '2035-01-01T10:45:00Z' };
function harness() {
  const state = { role: 'tutor', status: 'active', pending: false, application: false };
  const tx = {
    $queryRaw: vi.fn(async (sql: TemplateStringsArray) => sql.join('').includes('FROM public.users')
      ? [{ role: state.role, status: state.status }]
      : sql.join('').includes('FROM public.tutor_profiles') ? [{ id: 'tutor' }]
      : [{ has_pending_request: state.pending, has_application: state.application }]),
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
  it.each(['pending', 'application'] as const)('protects %s schedule dependencies', async (key) => {
    const h = harness(); h.state[key] = true;
    await expect(h.service.updateOwnAvailability('owner', input())).rejects.toMatchObject({ status: 409 }); assertNoWrites(h);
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
