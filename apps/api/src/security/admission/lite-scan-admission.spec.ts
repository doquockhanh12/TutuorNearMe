import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdmissionError, LiteScanAdmission, type ScanLease, type ScanTicket, type StopEvidence } from './lite-scan-admission.js';

function confirmed(coordinator: LiteScanAdmission) {
  coordinator.confirmStartup({ instanceId: coordinator.instanceId, exclusiveEngineIdle: true, resourcesClosed: true });
  return coordinator;
}

function stopped(lease: ScanLease): StopEvidence {
  return { generation: lease.generation, engine: 'confirmed-stopped', resourcesClosed: true };
}

describe('single-process LITE scan admission', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }));
  afterEach(() => vi.useRealTimers());

  it('requires independent startup evidence after coordinator replacement', () => {
    const first = confirmed(new LiteScanAdmission());
    const next = new LiteScanAdmission();
    expect(() => next.confirmStartup({ instanceId: first.instanceId, exclusiveEngineIdle: true, resourcesClosed: true }))
      .toThrow('unverified');
    expect(() => next.admit('learner', 'upload')).toThrow('verification');
  });

  it('shares one active scan and eight FIFO waiting tickets across upload and download', () => {
    const lane = confirmed(new LiteScanAdmission());
    const lease = lane.acquire(lane.admit('tutor', 'upload'))!;
    const tickets = Array.from({ length: 8 }, (_, n) => lane.admit('learner' + n, 'download'));
    expect(Object.keys(tickets[0]).sort()).toEqual(['admittedAt', 'id', 'purpose', 'userId']);
    expect(() => lane.admit('another', 'upload')).toThrow(expect.objectContaining({ status: 503, retryAfterSeconds: 5 }));
    expect(lane.acquire(tickets[1])).toBeUndefined();
    expect(lane.acquire(tickets[0])).toBeUndefined();
    expect(lane.acknowledgeStop(lease, stopped(lease))).toEqual({ completedWithinBudget: true });
    expect(lane.acquire(tickets[1])).toBeUndefined();
    expect(lane.acquire(tickets[0])!.ticket).toBe(tickets[0]);
  });

  it.each([100, 1_000])('bounds a burst of %i mixed admissions without opening files', (size) => {
    const lane = confirmed(new LiteScanAdmission());
    const lease = lane.acquire(lane.admit('owner-0', 'upload'))!;
    const waiting: ScanTicket[] = [];
    let refused = 0;
    for (let user = 1; user < size; user++) {
      try {
        waiting.push(lane.admit(`owner-${user}`, user % 2 === 0 ? 'upload' : 'download'));
      } catch (error) {
        if (!(error instanceof AdmissionError)) throw error;
        expect([error.status, error.retryAfterSeconds]).toEqual([503, 5]);
        refused++;
      }
    }
    expect(waiting).toHaveLength(8);
    expect(refused).toBe(size - 9);
    lane.acknowledgeStop(lease, stopped(lease));
    for (const ticket of waiting) {
      const next = lane.acquire(ticket)!;
      expect(next.ticket).toBe(ticket);
      lane.acknowledgeStop(next, stopped(next));
    }
  });

  it('applies the user burst and refill across purposes, with at most two waiting per user', () => {
    const lane = confirmed(new LiteScanAdmission());
    const lease = lane.acquire(lane.admit('a', 'upload'))!;
    lane.admit('a', 'download');
    expect(() => lane.admit('a', 'upload')).toThrow(expect.objectContaining({ status: 429 }));
    vi.advanceTimersByTime(10_000);
    lane.admit('a', 'upload');
    lane.admit('b', 'download');
    lane.admit('b', 'upload');
    vi.advanceTimersByTime(10_000);
    expect(() => lane.admit('b', 'download')).toThrow('User scan queue is full');
    expect(lease.signal.aborted).toBe(false);
  });

  it('charges downloads even without a scan and refills one token per two seconds', () => {
    const lane = confirmed(new LiteScanAdmission());
    for (let i = 0; i < 10; i++) lane.chargeDownload('a');
    expect(() => lane.chargeDownload('a')).toThrow(expect.objectContaining({ status: 429, retryAfterSeconds: 5 }));
    lane.chargeDownload('b');
    vi.advanceTimersByTime(1_999);
    expect(() => lane.chargeDownload('a')).toThrow('rate limit');
    vi.advanceTimersByTime(1);
    lane.chargeDownload('a');
    expect(() => lane.chargeDownload('a')).toThrow('rate limit');
  });

  it('withdraws only the named ticket and expires waiting metadata at fifteen seconds', () => {
    const lane = confirmed(new LiteScanAdmission());
    const first = lane.admit('a', 'upload');
    const second = lane.admit('b', 'download');
    lane.cancel(first);
    expect(() => lane.acquire(first)).toThrow('withdrawn');
    vi.advanceTimersByTime(15_000);
    expect(() => lane.acquire(second)).toThrow('expired');
    expect(lane.acquire(lane.admit('c', 'upload'))).toBeDefined();
  });

  it('holds the slot on ambiguous cancellation until evidence names the exact generation', () => {
    const lane = confirmed(new LiteScanAdmission());
    const lease = lane.acquire(lane.admit('a', 'upload'))!;
    const next = lane.admit('b', 'download');
    lane.cancel(lease.ticket);
    expect(lease.signal.aborted).toBe(true);
    expect(() => lane.acknowledgeStop(lease)).toThrow('unverified');
    expect(() => lane.acknowledgeStop(lease, { ...stopped(lease), generation: 'older' })).toThrow('unverified');
    expect(() => lane.acquire(next)).toThrow('verification');
    expect(lane.acknowledgeStop(lease, stopped(lease))).toEqual({ completedWithinBudget: false });
    const second = lane.acquire(next)!;
    expect(() => lane.acknowledgeStop(lease, stopped(lease))).toThrow('Stale');
    expect(second.signal.aborted).toBe(false);
  });

  it('preserves the original watchdog across one transient retry and fences the first attempt', () => {
    const lane = confirmed(new LiteScanAdmission());
    const ticket = lane.admit('a', 'upload');
    vi.advanceTimersByTime(14_999);
    const first = lane.acquire(ticket)!;
    expect(first.deadline - ticket.admittedAt).toBe(59_999);
    vi.advanceTimersByTime(40_000);
    const retry = lane.retryTransient(first, stopped(first));
    expect(retry.attempt).toBe(2);
    expect(retry.deadline).toBe(first.deadline);
    expect(retry.generation).not.toBe(first.generation);
    expect(() => lane.acknowledgeStop(first, stopped(first))).toThrow('Stale');
    vi.advanceTimersByTime(5_000);
    expect(retry.signal.aborted).toBe(true);
    expect(() => lane.admit('b', 'upload')).toThrow('verification');
    expect(() => lane.retryTransient(retry, stopped(retry))).toThrow('retry budget');
    expect(lane.acquire(lane.admit('b', 'upload'))).toBeDefined();
  });
});
