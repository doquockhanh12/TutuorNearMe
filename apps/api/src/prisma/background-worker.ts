import { HttpException } from '@nestjs/common';
import { databaseErrorCode } from '../common/database-error.js';

/** Phase recurring database work across the interval instead of starting it all at once. */
export function scheduleBackgroundWorker(tick: () => void, intervalMs: number, firstRunMs: number): () => void {
  let interval: ReturnType<typeof setInterval> | undefined;
  const firstRun = setTimeout(() => {
    interval = setInterval(tick, intervalMs);
    interval.unref();
    tick();
  }, firstRunMs);
  firstRun.unref();
  return () => {
    clearTimeout(firstRun);
    clearInterval(interval);
  };
}

/** Keep database errors, provider bodies, identifiers and parameters out of worker logs. */
export function workerRetryDiagnostic(diagnostic: string, stage: string, error: unknown): string {
  const underlying = error instanceof Error && error.cause ? error.cause : error;
  const databaseCode = databaseErrorCode(underlying);
  const response = error instanceof HttpException ? error.getResponse() : undefined;
  const serviceCode = response && typeof response === 'object' && 'code' in response ? response.code : undefined;
  return JSON.stringify({
    diagnostic,
    stage,
    databaseCode: databaseCode && /^[A-Z0-9]{5}$/.test(databaseCode) ? databaseCode : undefined,
    code: typeof serviceCode === 'string' && /^(?:ATTENDANCE|DOCUMENT|VIDEO)_[A-Z_]{1,48}$/.test(serviceCode)
      ? serviceCode : undefined,
  });
}
