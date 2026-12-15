import { describe, expect, it, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { CompletionService } from './completion.service.js';

function fixture(allowed = vi.fn().mockReturnValue(true)) {
 const summary = { events: [{ attendanceId: 'event', eventType: 'check_in', verificationResult: 'review_required', recordedAt: '2030-01-01T10:00:00Z', anomalyFlags: ['geofence_review_required'] }], lateSeconds: 0, actualSeconds: null, missingSeconds: null };
 const tx = { $executeRaw: vi.fn(), $queryRaw: vi.fn(async (parts: TemplateStringsArray) => {
  const sql = parts.join('?');
  if (sql.includes('SELECT role, status FROM public.users')) return [{ role: 'learner', status: 'active' }];
  if (sql.includes('lesson_workflow_access')) return [{ allowed: allowed() }];
  if (sql.includes('FROM tnm_private.lesson_evidence')) return [{
    status:'submitted', evidence:[{id:'evidence',uploaded_at:'2030-01-01T10:01:00Z',ownedByMe:true}],
    assessment:{decision:'approve',created_at:'2030-01-01T10:02:00Z'},
  }];
  if (sql.includes('lesson_completion_escrow')) return [{
    escrow: null, financial_window: { disputeDeadline: null },
    completion_window:{ revision:3 }, teaching_outcome:{outcome:'completed'}, lesson_rating:{canWrite:true,review:null},
  }];
  if (sql.includes('lesson_attendance_summary')) return [{ data: summary }];
  return [];
 }) };
 const prisma = { $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)) };
 const payments = { assertEnabled: vi.fn(), run: <T>(work: () => Promise<T>) => work() };
 return { service: new CompletionService(prisma as never, payments as never, {} as never), tx, summary, prisma, allowed };
}
describe('participant completion attendance read (transaction mocks)', () => {
 it('returns server-derived attendance metadata without private coordinates', async () => {
  const h = fixture(); const result = await h.service.completion({ userId: 'learner', role: 'learner' } as never, 'lesson');
  expect(result.attendance).toEqual(h.summary);
  expect(result).toMatchObject({
    status:'submitted', financialWindow:{disputeDeadline:null}, completionWindow:{revision:3},
    teachingOutcome:{outcome:'completed'},lessonRating:{canWrite:true,review:null},
    assessment:{decision:'approve',created_at:new Date('2030-01-01T10:02:00Z')},
    evidence:[{id:'evidence',uploaded_at:new Date('2030-01-01T10:01:00Z'),ownedByMe:true}],
  });
  expect(h.tx.$executeRaw.mock.calls[0][0].join('?')).toContain("set_config('idle_in_transaction_session_timeout'");
  expect(h.tx.$queryRaw.mock.calls.find(([parts]) => parts.join('').includes('FROM tnm_private.lesson_evidence'))?.[0].join('')).toContain("purpose<>'appeal'");
  expect(JSON.stringify(result)).not.toMatch(/latitude|longitude|object_path/);
  expect(h.tx.$queryRaw.mock.calls.at(-1)?.[0].join('')).toContain('lesson_attendance_summary');
 });
 it('does not read evidence or attendance for another participant', async () => {
  const h = fixture(vi.fn().mockReturnValue(false));
  await expect(h.service.completion({ userId: 'stranger', role: 'learner' } as never, 'lesson')).rejects.toThrow(NotFoundException);
  expect(h.prisma.$transaction).toHaveBeenCalledOnce();
  expect(h.tx.$queryRaw).toHaveBeenCalledTimes(3);
  expect(h.tx.$queryRaw.mock.calls.some(([parts]) => parts.join('?').includes('FROM tnm_private.lesson_evidence'))).toBe(false);
  expect(h.tx.$queryRaw.mock.calls.some(([parts]) => parts.join('?').includes('lesson_attendance_summary'))).toBe(false);
 });
 it('reruns the actor and participant checks after a transaction timeout', async () => {
  const h = fixture(vi.fn().mockReturnValueOnce(true).mockReturnValue(false));
  h.prisma.$transaction.mockImplementationOnce(async work => {
   await work(h.tx);
   throw Object.assign(new Error('Transaction expired'), { code: 'P2028' });
  });
  await expect(h.service.completion({ userId: 'learner', role: 'learner' } as never, 'lesson')).rejects.toThrow(NotFoundException);
  expect(h.prisma.$transaction).toHaveBeenCalledTimes(2);
  expect(h.allowed).toHaveBeenCalledTimes(2);
  expect(h.tx.$queryRaw.mock.calls.filter(([parts]) => parts.join('?').includes('SELECT role, status FROM public.users'))).toHaveLength(2);
  expect(h.tx.$queryRaw.mock.calls.filter(([parts]) => parts.join('?').includes('lesson_attendance_summary'))).toHaveLength(1);
 });
});
