import { describe, expect, it, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { CompletionService } from './completion.service.js';

function fixture(allowed = true) {
 const summary = { events: [{ attendanceId: 'event', eventType: 'check_in', verificationResult: 'review_required', recordedAt: '2030-01-01T10:00:00Z', anomalyFlags: ['geofence_review_required'] }], lateSeconds: 0, actualSeconds: null, missingSeconds: null };
 const tx = { $executeRaw: vi.fn(), $queryRaw: vi.fn(async (parts: TemplateStringsArray) => {
  const sql = parts.join('?');
  if (sql.includes('SELECT role, status FROM public.users')) return [{ role: 'learner', status: 'active' }];
  if (sql.includes('lesson_workflow_access')) return [{ allowed }];
  if (sql.includes('lesson_completion_escrow')) return [{ data: null }];
  if (sql.includes('lesson_financial_window')) return [{ data: { disputeDeadline: null } }];
  if (sql.includes('lesson_attendance_summary')) return [{ data: summary }];
  return [];
 }) };
 const prisma = { $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)) };
 const payments = { assertEnabled: vi.fn(), run: <T>(work: () => Promise<T>) => work() };
 return { service: new CompletionService(prisma as never, payments as never, {} as never), tx, summary };
}
describe('participant completion attendance read (transaction mocks)', () => {
 it('returns server-derived attendance metadata without private coordinates', async () => {
  const h = fixture(); const result = await h.service.completion({ userId: 'learner', role: 'learner' } as never, 'lesson');
  expect(result.attendance).toEqual(h.summary);
  expect(JSON.stringify(result)).not.toMatch(/latitude|longitude|object_path/);
  expect(h.tx.$queryRaw.mock.calls.at(-1)?.[0].join('')).toContain('lesson_attendance_summary');
 });
 it('does not read evidence or attendance for another participant', async () => {
  const h = fixture(false);
  await expect(h.service.completion({ userId: 'stranger', role: 'learner' } as never, 'lesson')).rejects.toThrow(NotFoundException);
  expect(h.tx.$queryRaw).toHaveBeenCalledTimes(3);
  expect(h.tx.$queryRaw.mock.calls.some(([parts]) => parts.join('?').includes('FROM tnm_private.lesson_evidence'))).toBe(false);
  expect(h.tx.$queryRaw.mock.calls.some(([parts]) => parts.join('?').includes('lesson_attendance_summary'))).toBe(false);
 });
});
