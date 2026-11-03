import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
import { SchedulingService, type SchedulingBatch, type SchedulingProcessor } from './scheduling.service.js';

const batch: SchedulingBatch = { id: 'batch', tutorId: 'tutor', leaseToken: 'lease', attempt: 1,
  members: [{ requestId: 'request', actorId: 'actor', operationId: 'operation' }] };
const input = { candidates: [{ id: 'request', learnerId: 'learner', expectedTutorNetIncome: 100n,
  sessions: [{ startsAt: new Date('2030-01-01T09:00:00Z'), endsAt: new Date('2030-01-01T10:00:00Z'), locationId: 'site' }] }],
  tutorCommitments: [], learnerCommitments: {}, travelSeconds: () => undefined };

function harness() {
  const events: string[] = [];
  let inTransaction = false;
  const tx = {
    $executeRaw: vi.fn(async (strings: TemplateStringsArray) => { events.push(strings.join('?').includes('assert_scheduling_lease') ? 'lease' : strings.join('?').includes('complete_scheduling_batch') ? 'complete' : 'actor'); return 1; }),
    $queryRaw: vi.fn(async (_strings: TemplateStringsArray, ..._values: unknown[]) => [{ result: { requestId: 'request', batchId: 'batch', status: 'queued' } }]),
  };
  const prisma = {
    $queryRaw: vi.fn(async () => { events.push('claim'); return [{ result: batch }]; }),
    $executeRaw: vi.fn(async (_strings: TemplateStringsArray, ..._values: unknown[]) => { events.push('retry'); return 1; }),
    $transaction: vi.fn(async (run: (value: typeof tx) => Promise<unknown>) => {
      expect(inTransaction).toBe(false); inTransaction = true; events.push('begin');
      try { const result = await run(tx); events.push('commit'); return result; }
      finally { inTransaction = false; }
    }),
  };
  const processor: SchedulingProcessor = {
    prepare: vi.fn(async () => { expect(inTransaction).toBe(false); events.push('prepare'); return { input, snapshotToken: 'snapshot' }; }),
    commit: vi.fn(async (_tx, _batch, solution, token) => {
      expect(inTransaction).toBe(true); expect(token).toBe('snapshot'); expect(solution.winnerIds).toEqual(['request']); events.push('confirm');
    }),
  };
  return { service: new SchedulingService(prisma as unknown as PrismaService), prisma, tx, processor, events };
}

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('durable microbatch worker boundary', () => {
  it('binds the actor before SQL admission and returns its persisted receipt', async () => {
    const { service, tx, events } = harness();
    const receipt = await service.enqueueInTransaction(tx as never, 'actor', 'request', 'operation');
    expect(receipt.status).toBe('queued');
    expect(events).toEqual(['actor']);
    expect(tx.$queryRaw.mock.calls[0]?.[0].join('?')).toContain('enqueue_scheduling_candidate');
  });

  it('prepares outside transactions and finalizes confirmation/result together under lease', async () => {
    const { service, processor, events } = harness();
    expect(await service.drainOne(processor)).toBe(true);
    expect(events).toEqual(['claim', 'prepare', 'begin', 'lease', 'confirm', 'complete', 'commit']);
  });

  it('does not open a booking transaction for missing trusted travel data', async () => {
    const { service, processor, prisma, events } = harness();
    processor.prepare = vi.fn(async () => ({ snapshotToken: 'snapshot', input: {
      ...input, tutorCommitments: [{ startsAt: new Date('2030-01-01T11:00:00Z'), endsAt: new Date('2030-01-01T12:00:00Z'), locationId: 'elsewhere' }],
    } }));
    await service.drainOne(processor);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(processor.commit).not.toHaveBeenCalled();
    expect(events).toEqual(['claim', 'retry']);
    expect(prisma.$executeRaw.mock.calls[0]?.[0].join('?')).toContain('retry_scheduling_batch');
  });

  it('rejects snapshot membership changes before any booking transaction', async () => {
    const { service, processor, prisma } = harness();
    processor.prepare = vi.fn(async () => ({ snapshotToken: 'snapshot', input: { ...input, candidates: [] } }));
    await service.drainOne(processor);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(processor.commit).not.toHaveBeenCalled();
    expect(prisma.$executeRaw).toHaveBeenCalled();
  });

  it('retries snapshot/lease failure without publishing a completed result', async () => {
    const { service, processor, events } = harness();
    processor.commit = vi.fn(async () => { throw new Error('Snapshot changed'); });
    await service.drainOne(processor);
    expect(events).toEqual(['claim', 'prepare', 'begin', 'lease', 'retry']);
    expect(events).not.toContain('complete');
  });

  it('recovers durable work with a new service instance rather than in-memory membership', async () => {
    const { service, processor, prisma, events } = harness();
    processor.commit = vi.fn(async () => { throw new Error('Transient conflict'); });
    await service.drainOne(processor);
    const restarted = new SchedulingService(prisma as unknown as PrismaService);
    processor.commit = vi.fn(async () => {});
    await restarted.drainOne(processor);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
    expect(events.filter(event => event === 'complete')).toHaveLength(1);
  });

  it('bounds preparation time and records retry without holding a transaction', async () => {
    vi.useFakeTimers();
    const { service, processor, prisma } = harness();
    processor.prepare = vi.fn(() => new Promise<Awaited<ReturnType<SchedulingProcessor['prepare']>>>(() => {}));
    const work = service.drainOne(processor);
    await vi.advanceTimersByTimeAsync(20_000);
    await work;
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.$executeRaw).toHaveBeenCalled();
  });

  it('has no worker without a registered processor and prevents overlapping local drains', async () => {
    const { service, processor, prisma } = harness();
    let release!: (value: { input: typeof input; snapshotToken: string }) => void;
    processor.prepare = vi.fn(() => new Promise<Awaited<ReturnType<SchedulingProcessor['prepare']>>>(resolve => { release = resolve; }));
    const work = service.drainOne(processor);
    await Promise.resolve();
    expect(await service.drainOne(processor)).toBe(false);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    release({ input, snapshotToken: 'snapshot' });
    await work;
    await service.onModuleDestroy();
    expect(await service.drainOne(processor)).toBe(false);
  });

  it('reduces idle claim round trips over a measured fake minute with a two-second ceiling', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(1);
    const { service, processor, prisma } = harness();
    prisma.$queryRaw.mockResolvedValue([{ result: null }] as never);
    const baseline = vi.fn();
    const oldTimer = setInterval(baseline, 250);
    service.startWorker(processor);
    service.startWorker(processor);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(baseline).toHaveBeenCalledTimes(240);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(32);
    expect(processor.prepare).not.toHaveBeenCalled();
    clearInterval(oldTimer);
    await service.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(32);
  });

  it('wakes a locally admitted batch at its persisted close time while GET status remains read-only', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(1);
    const { service, processor, prisma, tx } = harness();
    prisma.$queryRaw.mockResolvedValue([{ result: null }] as never);
    service.startWorker(processor);
    await vi.advanceTimersByTimeAsync(10_000);
    const claims = prisma.$queryRaw.mock.calls.length;
    await service.status('actor', 'request');
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(claims);
    tx.$queryRaw.mockResolvedValueOnce([{ result: { requestId: 'request', batchId: 'batch', status: 'queued',
      openedAt: new Date().toISOString(), closesAt: new Date(Date.now() + 1000).toISOString() } }] as never);
    await service.enqueueInTransaction(tx as never, 'actor', 'request', 'operation');
    await vi.advanceTimersByTimeAsync(999);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(claims);
    await vi.advanceTimersByTimeAsync(1);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(claims + 1);
    await service.onModuleDestroy();
  });

  it('waits for an active preparation on shutdown and retries without confirming or restarting polling', async () => {
    vi.useFakeTimers();
    const { service, processor, prisma } = harness();
    let release!: (value: { input: typeof input; snapshotToken: string }) => void;
    processor.prepare = vi.fn(() => new Promise<Awaited<ReturnType<SchedulingProcessor['prepare']>>>(resolve => { release = resolve; }));
    service.startWorker(processor);
    await vi.advanceTimersByTimeAsync(250);
    await vi.advanceTimersByTimeAsync(1000);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    let stopped = false;
    const stop = service.onModuleDestroy().then(() => { stopped = true; });
    await Promise.resolve();
    expect(stopped).toBe(false);
    release({ input, snapshotToken: 'snapshot' });
    await stop;
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
    expect(processor.commit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
  });
});
