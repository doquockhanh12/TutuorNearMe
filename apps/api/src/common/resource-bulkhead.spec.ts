import { afterEach, describe, expect, it, vi } from 'vitest';
import { ResourceBulkhead } from './resource-bulkhead.js';

afterEach(() => vi.useRealTimers());
describe('resource bulkhead', () => {
  it('waits in FIFO order and release is idempotent', async () => {
    const gate = new ResourceBulkhead(1, 2, 1000);
    const first = await gate.acquire();
    const order: number[] = [];
    const second = gate.acquire().then(release => { order.push(2); return release; });
    const third = gate.acquire().then(release => { order.push(3); return release; });
    await expect(gate.acquire()).rejects.toThrow('queue full');
    first(); first();
    const releaseSecond = await second;
    expect(order).toEqual([2]);
    expect(gate.counts).toEqual({ active: 1, waiting: 1 });
    releaseSecond();
    (await third)();
    expect(order).toEqual([2, 3]);
    expect(gate.counts).toEqual({ active: 0, waiting: 0 });
  });

  it('removes aborted and expired waiters without losing capacity', async () => {
    vi.useFakeTimers();
    const gate = new ResourceBulkhead(1, 2, 100);
    const release = await gate.acquire();
    const controller = new AbortController();
    const aborted = expect(gate.acquire(controller.signal)).rejects.toThrow('aborted');
    controller.abort();
    await aborted;
    const expired = expect(gate.acquire()).rejects.toThrow('timed out');
    await vi.advanceTimersByTimeAsync(100);
    await expired;
    release();
    expect(gate.counts).toEqual({ active: 0, waiting: 0 });
    await expect(gate.acquire(controller.signal)).rejects.toThrow('aborted');
  });
});
