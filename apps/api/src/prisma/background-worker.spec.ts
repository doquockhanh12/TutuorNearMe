import { ServiceUnavailableException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { scheduleBackgroundWorker, workerRetryDiagnostic } from './background-worker.js';

afterEach(() => vi.useRealTimers());

describe('background worker scheduling', () => {
  it('keeps workers at distinct phases with the same recurring interval', async () => {
    vi.useFakeTimers();
    const credentialCleanup = vi.fn();
    const attendanceCleanup = vi.fn();
    const stopCredentials = scheduleBackgroundWorker(credentialCleanup, 60_000, 10_000);
    const stopAttendance = scheduleBackgroundWorker(attendanceCleanup, 60_000, 19_000);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(credentialCleanup).toHaveBeenCalledTimes(1);
    expect(attendanceCleanup).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(9_000);
    expect(attendanceCleanup).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(credentialCleanup).toHaveBeenCalledTimes(2);
    expect(attendanceCleanup).toHaveBeenCalledTimes(2);

    stopCredentials();
    stopAttendance();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(credentialCleanup).toHaveBeenCalledTimes(2);
    expect(attendanceCleanup).toHaveBeenCalledTimes(2);
  });

  it('cancels a pending first run during shutdown', async () => {
    vi.useFakeTimers();
    const tick = vi.fn();
    const stop = scheduleBackgroundWorker(tick, 60_000, 10_000);
    stop();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(tick).not.toHaveBeenCalled();
  });
});

describe('background worker retry diagnostics', () => {
  it('reports the worker stage and Prisma code without raw error data', () => {
    const cause = Object.assign(new Error('postgres://user:secret@db/object-id'), { code: 'P2028' });
    const error = new ServiceUnavailableException({ code: 'VIDEO_DATABASE_UNAVAILABLE' }, { cause });
    expect(JSON.parse(workerRetryDiagnostic('VIDEO_WORKER_RETRY', 'claim', error))).toEqual({
      diagnostic: 'VIDEO_WORKER_RETRY', stage: 'claim', databaseCode: 'P2028', code: 'VIDEO_DATABASE_UNAVAILABLE',
    });
  });
});
