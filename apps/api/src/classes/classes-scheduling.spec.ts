import { offlineRouting } from '../../test/location-fixture.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
import { SchedulingService, type SchedulingBatch } from '../scheduling/scheduling.service.js';
import { solveSchedulingBatch } from '../scheduling/scheduling.js';
import { ClassesService } from './classes.service.js';

const batch: SchedulingBatch = { id: 'batch', tutorId: 'tutor', leaseToken: 'lease', attempt: 1,
  members: [{ requestId: 'request', actorId: 'owner', operationId: 'operation' }] };
function harness() {
  const slots = Array.from({ length: 4 }, (_, week) => ({ id: `slot-${week}`, request_id: 'request', status: 'proposed',
    starts_at: new Date(Date.UTC(2030, 0, 7 + week * 7, 9)), ends_at: new Date(Date.UTC(2030, 0, 7 + week * 7, 10)),
    source_tutor_availability_slot_id: null, source_class_post_schedule_slot_id: null, source_offer_session_slot_id: null }));
  const request = { id: 'request', learner_id: 'learner', tutor_id: 'tutor', source_type: 'direct', status: 'pending',
    class_post_id: null as string | null, class_application_id: null as string | null, commercial_offer_id: null, discipline_id: 'discipline', offering_id: 'offering',
    address_id: 'address' as string | null, fee_per_session_minor: 220001n, currency: 'VND', request_formats: [{ format: 'in_person' }] };
  const wire = { requests: [{ ...request, fundingValid: true, contractValid: true, fee_per_session_minor: '220001', platformFeeBps: 1000 as number | null,
    tutor_profiles: { user_id: 'owner', base_address_id: 'address' }, request_schedule_slots: slots.map(slot => ({ ...slot, starts_at: slot.starts_at.toISOString(), ends_at: slot.ends_at.toISOString() })) }],
    commitments: [] as Array<{ id: string; tutor_id: string; learner_id: string; starts_at: string; ends_at: string;
      tutoring_requests: { address_id: string; request_formats: Array<{ format: string }>; tutor_profiles: { base_address_id: string } } }> };
  let bindFails = false;
  let claimedBatch = batch;
  const query = vi.fn(async (parts: TemplateStringsArray): Promise<unknown[]> => {
    const sql = parts.join('');
    if (sql.includes('scheduling_batch_snapshot')) return [{ data: structuredClone(wire) }];
    if (sql.includes('tutor_new_class_allowed')) return [{ allowed: true }];
    if (sql.includes('claim_scheduling_batch')) return [{ result: claimedBatch }];
    if (sql.includes('class_listing_prices')) return [{ fee_per_session_minor: 220001n, currency: 'VND' }];
    if (sql.includes('bind_request_tuition') && bindFails) throw new Error('binding unavailable');
    return [];
  });
  const tx = { $queryRaw: query, $executeRaw: vi.fn().mockResolvedValue(1),
    tutoring_requests: { findUniqueOrThrow: vi.fn().mockResolvedValue(request), update: vi.fn() },
    tutor_offerings: { findFirst: vi.fn().mockResolvedValue({ id: 'offering' }) },
    user_addresses: { findFirst: vi.fn().mockResolvedValue({ id: 'address', address_line: 'Known address', latitude: '10.123456', longitude: '106.123456' }),
      findMany: vi.fn().mockResolvedValue([{ id: 'address', user_id: 'learner', latitude: 10, longitude: 106, updated_at: new Date('2030-01-01') }]) },
    request_levels: { findMany: vi.fn().mockResolvedValue([{ education_level_id: 'grade' }]) },
    request_schedule_slots: { findMany: vi.fn().mockResolvedValue(slots) },
    confirmed_schedule_slots: { create: vi.fn().mockResolvedValue({ id: 'confirmed' }) }, lessons: { create: vi.fn().mockResolvedValue({ id: 'lesson' }) },
    class_applications: { update: vi.fn() }, class_posts: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
  };
  const db = { $queryRaw: query, $executeRaw: vi.fn().mockResolvedValue(1), user_addresses: tx.user_addresses, $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)) };
  const scheduling = new SchedulingService(db as unknown as PrismaService);
  const start = vi.spyOn(scheduling, 'startWorker').mockImplementation(() => {});
  const routing = offlineRouting();
  const service = new ClassesService(db as unknown as PrismaService, scheduling, routing);
  service.onModuleInit();
  return { db, tx, wire, query, scheduling, routing, setBatch: (next: SchedulingBatch) => { claimedBatch = next; }, processor: start.mock.calls[0][0], failBinding: () => { bindFails = true; } };
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2030-01-01T00:00:00Z')); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
describe('authoritative scheduling processor', () => {
  it('keeps unrelated requests eligible when one request lacks its frozen fee', async () => {
    const h = harness();
    h.wire.requests.push({ ...h.wire.requests[0], id:'older-request', platformFeeBps:null });
    const prepared = await h.processor.prepare(batch);
    expect(prepared.input.candidates.map(candidate => candidate.id)).toEqual(['request']);
    expect(prepared.excludedRequestIds).toEqual(['older-request']);
  });
  it('prepares a four-week optimum from the lease-scoped internal snapshot outside a booking transaction', async () => {
    const h = harness(); const prepared = await h.processor.prepare(batch);
    expect(h.db.$transaction).not.toHaveBeenCalled();
    expect(h.query.mock.calls[0][0].join('')).toContain('tnm_private.scheduling_batch_snapshot');
    expect(prepared.input.candidates[0].sessions).toHaveLength(4);
    expect(prepared.input.candidates[0].expectedTutorNetIncome).toBe(79200360n);
    expect(solveSchedulingBatch(prepared.input).winnerIds).toEqual(['request']);
  });

  it('prepares and solves an online batch without any tutor or learner address', async () => {
    const h = harness();
    h.wire.requests[0].address_id = null;
    h.wire.requests[0].request_formats = [{ format: 'online' }];
    Object.assign(h.wire.requests[0].tutor_profiles, { base_address_id: null });
    h.wire.commitments.push({ id: 'online-before', tutor_id: 'tutor', learner_id: 'other-learner',
      starts_at: '2030-01-07T07:45:00Z', ends_at: '2030-01-07T08:45:00Z',
      tutoring_requests: { address_id: 'stale-ignored-online-address', request_formats: [{ format: 'online' }], tutor_profiles: { base_address_id: 'stale-ignored-base' } } });
    const route = vi.fn(() => undefined);
    const prepare = vi.spyOn(h.routing, 'prepare').mockResolvedValue(route);
    const prepared = await h.processor.prepare(batch);
    expect(h.tx.user_addresses.findMany).not.toHaveBeenCalled();
    expect(prepare.mock.calls[0][1]).toEqual([]);
    expect(prepared.input.candidates[0].sessions).toHaveLength(4);
    expect(prepared.input.candidates[0].sessions.every(slot => slot.locationId === null && slot.online === true)).toBe(true);
    expect(prepared.input.tutorCommitments).toEqual([{ startsAt: new Date('2030-01-07T07:45:00Z'), endsAt: new Date('2030-01-07T08:45:00Z'), locationId: null, online: true }]);
    expect(solveSchedulingBatch(prepared.input).winnerIds).toEqual(['request']);
    expect(route).not.toHaveBeenCalled();
  });

  it('loads routing points once, rejects mismatched owners and rechecks changed coordinates before commit', async () => {
    const h = harness();
    h.wire.requests[0].address_id = 'learner-address';
    h.wire.commitments.push({ id: 'before', tutor_id: 'tutor', learner_id: 'other-learner', starts_at: '2030-01-07T07:00:00Z', ends_at: '2030-01-07T08:00:00Z',
      tutoring_requests: { address_id: 'previous-address', request_formats: [{ format: 'in_person' }], tutor_profiles: { base_address_id: 'unused' } } });
    const locations = [{ id: 'learner-address', user_id: 'learner', latitude: '10.12', longitude: '106.12', updated_at: new Date() },
      { id: 'previous-address', user_id: 'attacker', latitude: '10.13', longitude: '106.13', updated_at: new Date() }];
    h.tx.user_addresses.findMany.mockImplementation(async () => structuredClone(locations));
    const prepare = vi.spyOn(h.routing, 'prepare').mockResolvedValue(() => 0);
    const prepared = await h.processor.prepare(batch);
    expect(h.tx.user_addresses.findMany).toHaveBeenCalledTimes(1);
    expect(prepare.mock.calls[0][1]).toEqual([{ ...locations[0], latitude: 10.12, longitude: 106.12 }]);
    expect(h.db.$transaction).not.toHaveBeenCalled();
    expect(() => solveSchedulingBatch(prepared.input)).toThrow('Physical lesson locations');
    locations[1].user_id = 'other-learner';
    const valid = await h.processor.prepare(batch);
    const solution = solveSchedulingBatch(valid.input);
    locations[0].latitude = '10.14';
    await expect(h.processor.commit(h.tx as never, batch, solution, valid.snapshotToken)).rejects.toMatchObject({ code: 'INVALID_SCHEDULE' });
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
  });

  it('verifies even a single in-person address before using it as a shared venue', async () => {
    const h = harness();
    h.tx.user_addresses.findMany.mockResolvedValue([{ id: 'address', user_id: 'different-owner',
      latitude: 10, longitude: 106, updated_at: new Date() }]);
    await expect(h.processor.prepare(batch)).rejects.toMatchObject({ code: 'TRAVEL_DATA_UNAVAILABLE' });
  });

  it('excludes restricted Tutor candidates before optimizing instead of retrying an unbookable winner forever', async () => {
    const h = harness(); const query = h.query.getMockImplementation()!;
    h.query.mockImplementation(parts => parts.join('').includes('tutor_new_class_allowed') ? Promise.resolve([{ allowed: false }]) : query(parts));
    const prepared = await h.processor.prepare(batch);
    expect(prepared.input.candidates).toEqual([]);
    expect(prepared.excludedRequestIds).toEqual(['request']);
  });

  it('keeps the full fourth-week envelope and only the nearest Tutor neighbors', async () => {
    const h = harness();
    const commitment = (id: string, start: string, end: string, tutorId = 'tutor', learnerId = 'another-learner') => ({
      id, tutor_id: tutorId, learner_id: learnerId, starts_at: start, ends_at: end,
      tutoring_requests: { address_id: 'address', request_formats: [{ format: 'in_person' }], tutor_profiles: { base_address_id: 'address' } },
    });
    h.wire.commitments.push(
      commitment('old', '2030-01-01T07:00:00Z', '2030-01-01T08:00:00Z'),
      commitment('learner-old', '2030-01-02T07:00:00Z', '2030-01-02T08:00:00Z', 'other-tutor', 'learner'),
      commitment('learner-zero-before', '2030-01-07T08:00:00Z', '2030-01-07T09:00:00Z', 'other-tutor', 'learner'),
      commitment('learner-zero-after', '2030-01-07T10:00:00Z', '2030-01-07T11:00:00Z', 'other-tutor', 'learner'),
      commitment('before', '2030-01-07T07:00:00Z', '2030-01-07T08:00:00Z'),
      commitment('inside', '2030-01-14T11:00:00Z', '2030-01-14T12:00:00Z'),
      commitment('learner-inside', '2030-01-28T09:00:00Z', '2030-01-28T10:00:00Z', 'other-tutor', 'learner'),
      commitment('after', '2030-01-28T11:00:00Z', '2030-01-28T12:00:00Z'),
      commitment('far', '2030-01-29T07:00:00Z', '2030-01-29T08:00:00Z'),
      commitment('learner-far', '2030-01-29T09:00:00Z', '2030-01-29T10:00:00Z', 'other-tutor', 'learner'),
    );
    const prepared = await h.processor.prepare(batch);
    expect(prepared.input.tutorCommitments.map(slot => slot.startsAt.toISOString())).toEqual([
      '2030-01-07T07:00:00.000Z', '2030-01-14T11:00:00.000Z', '2030-01-28T11:00:00.000Z',
    ]);
    expect(prepared.input.learnerCommitments.learner).toEqual([
      { startsAt: new Date('2030-01-07T10:00:00Z'), endsAt: new Date('2030-01-07T11:00:00Z') },
      { startsAt: new Date('2030-01-28T09:00:00Z'), endsAt: new Date('2030-01-28T10:00:00Z') },
    ]);
    expect(solveSchedulingBatch(prepared.input).winnerIds).toEqual([]);
  });

  it('revalidates changed commitments before writing even the first lesson', async () => {
    const h = harness(); const prepared = await h.processor.prepare(batch);
    h.wire.commitments.push({ id: 'other', tutor_id: 'other-tutor', learner_id: 'learner', starts_at: h.wire.requests[0].request_schedule_slots[3].starts_at,
      ends_at: h.wire.requests[0].request_schedule_slots[3].ends_at, tutoring_requests: { address_id: 'address', request_formats: [{ format: 'in_person' }], tutor_profiles: { base_address_id: 'address' } } });
    await expect(h.processor.commit(h.tx as never, batch, solveSchedulingBatch(prepared.input), prepared.snapshotToken)).rejects.toMatchObject({ code: 'INVALID_SCHEDULE' });
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
    expect(h.tx.tutoring_requests.update).not.toHaveBeenCalled();
  });

  it('commits every official session and immutable coordinates before binding and publishing acceptance', async () => {
    const h = harness(); const prepared = await h.processor.prepare(batch);
    await h.processor.commit(h.tx as never, batch, solveSchedulingBatch(prepared.input), prepared.snapshotToken);
    expect(h.tx.confirmed_schedule_slots.create).toHaveBeenCalledTimes(4);
    expect(h.tx.lessons.create).toHaveBeenCalledTimes(4);
    expect(h.tx.lessons.create.mock.calls[0][0].data).toMatchObject({ fee_per_session_minor: 220001n, latitude: '10.123456', longitude: '106.123456' });
    const bindIndex = h.query.mock.calls.findIndex(call => call[0].join('').includes('bind_request_tuition'));
    expect(h.tx.lessons.create.mock.invocationCallOrder[3]).toBeLessThan(h.query.mock.invocationCallOrder[bindIndex]);
    expect(h.query.mock.invocationCallOrder[bindIndex]).toBeLessThan(h.tx.tutoring_requests.update.mock.invocationCallOrder[0]);
    expect(h.tx.tutoring_requests.update).toHaveBeenCalledExactlyOnceWith({ where: { id: 'request' }, data: { status: 'accepted', accepted_at: expect.any(Date) } });
    expect(h.tx.$executeRaw.mock.calls.some(call => call[0].join('').includes('tnm.scheduling_lease_token'))).toBe(true);
  });

  it('rejects a fourth-week learner conflict and terminates the loser through the tuition-release status trigger', async () => {
    const h = harness(); const last = h.wire.requests[0].request_schedule_slots[3];
    h.wire.commitments.push({ id: 'foreign', tutor_id: 'other-tutor', learner_id: 'learner', starts_at: last.starts_at, ends_at: last.ends_at,
      tutoring_requests: { address_id: 'address', request_formats: [{ format: 'in_person' }], tutor_profiles: { base_address_id: 'address' } } });
    const prepared = await h.processor.prepare(batch); const solution = solveSchedulingBatch(prepared.input);
    expect(solution.winnerIds).toEqual([]);
    await h.processor.commit(h.tx as never, batch, solution, prepared.snapshotToken);
    expect(h.tx.tutoring_requests.update).toHaveBeenCalledExactlyOnceWith({ where: { id: 'request' }, data: { status: 'schedule_conflict' } });
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
  });

  it('finishes an outdated losing application without clearing a newer selection', async () => {
    const h = harness();
    Object.assign(h.wire.requests[0], { source_type: 'class_application', class_post_id: 'post', class_application_id: 'old', fundingValid: false });
    h.tx.class_posts.updateMany.mockResolvedValue({ count: 0 });
    const prepared = await h.processor.prepare(batch);
    await h.processor.commit(h.tx as never, batch, solveSchedulingBatch(prepared.input), prepared.snapshotToken);
    expect(h.tx.class_posts.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: 'post', selected_application_id: 'old' }, data: { selected_application_id: null },
    });
    expect(h.tx.tutoring_requests.update).toHaveBeenCalledWith({ where: { id: 'request' }, data: { status: 'schedule_conflict' } });
  });

  it.each(['old', null])('aborts the winner transaction if the open post no longer matches selection %s', async applicationId => {
    const h = harness();
    Object.assign(h.wire.requests[0], { source_type: applicationId ? 'class_application' : 'chat_offer', class_post_id: 'post', class_application_id: applicationId });
    h.tx.class_posts.updateMany.mockResolvedValue({ count: 0 });
    const prepared = await h.processor.prepare(batch);
    await expect(h.processor.commit(h.tx as never, batch, solveSchedulingBatch(prepared.input), prepared.snapshotToken))
      .rejects.toMatchObject({ code: 'INVALID_SCHEDULE' });
    expect(h.tx.class_posts.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: 'post', status: 'open', selected_application_id: applicationId }, data: { status: 'matched' },
    });
  });

  it.each(['cancelled', 'stale-funding'])('excludes a %s member while its valid funded sibling completes', async kind => {
    const h = harness();
    h.wire.requests.push({ ...structuredClone(h.wire.requests[0]), id: 'excluded', learner_id: 'other-learner', status: kind === 'cancelled' ? 'cancelled' : 'pending', fundingValid: false });
    const expandedBatch = { ...batch, members: [...batch.members, { requestId: 'excluded', actorId: 'owner', operationId: 'other-operation' }] };
    h.setBatch(expandedBatch);
    const prepared = await h.processor.prepare(expandedBatch);
    expect(prepared.excludedRequestIds).toEqual(['excluded']);
    expect(prepared.input.candidates.map(candidate => candidate.id)).toEqual(['request']);
    await h.scheduling.drainOne(h.processor);
    expect(h.tx.lessons.create).toHaveBeenCalledTimes(4);
    expect(h.tx.tutoring_requests.update.mock.calls[0][0]).toMatchObject({ where: { id: 'request' }, data: { status: 'accepted' } });
    if (kind === 'cancelled') expect(h.tx.tutoring_requests.update).toHaveBeenCalledTimes(1);
    else expect(h.tx.tutoring_requests.update.mock.calls[1][0]).toMatchObject({ where: { id: 'excluded' }, data: { status: 'schedule_conflict' } });
    expect(h.tx.$executeRaw.mock.calls.some(call => call[0].join('').includes('complete_scheduling_batch'))).toBe(true);
  });

  it('keeps binding failure inside one serializable worker transaction and never completes or publishes partial acceptance', async () => {
    const h = harness(); h.failBinding();
    await h.scheduling.drainOne(h.processor);
    expect(h.db.$transaction).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { isolationLevel: 'Serializable', timeout: 5000, maxWait: 2000 });
    expect(h.tx.lessons.create).toHaveBeenCalledTimes(4);
    expect(h.tx.tutoring_requests.update).not.toHaveBeenCalled();
    expect(h.tx.$executeRaw.mock.calls.some(call => call[0].join('').includes('complete_scheduling_batch'))).toBe(false);
    expect(h.db.$executeRaw.mock.calls.some(call => call[0].join('').includes('retry_scheduling_batch'))).toBe(true);
    // This adapter proves transaction scope and ordering; PostgreSQL rollback needs the disposable integration gate.
  });
});
