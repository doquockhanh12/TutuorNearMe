import { describe, expect, it, vi } from 'vitest';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { LessonsService } from './lessons.service.js';

const lessonId = 'aff41425-39f1-4657-a32e-305f4dcf2d3f';
const actor = { role: 'tutor', userId: 'a9998106-bd3a-42fb-82c2-90e63bc5d1de' } as AuthPrincipal;
const time = new Date('2026-11-27T01:00:00Z');
const input = { operationId: '749e661e-5e96-4e7e-b345-fa3f48d61409', expectedRevision: '0', privateNote: 'Tutor note' };

function fixture(initialStatus = 'cancelled') {
  let status = initialStatus;
  const receipts: object[] = [];
  const writes = vi.fn();
  const tx = {
    $queryRaw: vi.fn(async (parts: TemplateStringsArray) => {
      const sql = parts.join('?');
      if (sql.includes('FROM public.users')) return [{ status: 'active', role: 'tutor', identity_verification_status: 'verified' }];
      if (sql.includes('LEFT JOIN public.lesson_learning_records')) {
        expect(sql).toContain('t.user_id=?::uuid');
        return [{ tutor_notes: 'Existing note', note_revision: 1n, updated_at: time }];
      }
      if (sql.includes('FROM public.lessons')) return [{ id: lessonId, status }];
      if (sql.includes('FROM public.core_api_mutation_receipts')) return receipts;
      if (sql.includes('INSERT INTO public.lesson_learning_records')) {
        writes();
        return [{ note_revision: 1n, updated_at: time }];
      }
      return [];
    }),
    $executeRaw: vi.fn(async (parts: TemplateStringsArray, ...values: unknown[]) => {
      if (parts.join('?').includes('INSERT INTO public.core_api_mutation_receipts')) {
        receipts.push({ operation_kind: values[2], payload_hash: values[3], response: JSON.parse(String(values[4])) });
      }
      return 1;
    }),
  };
  const prisma = { $transaction: async (work: (transaction: typeof tx) => unknown) => work(tx) };
  return { service: new LessonsService(prisma as never), tx, writes, receipts, cancel: () => { status = 'cancelled'; } };
}

describe('cancelled Lesson private notes', () => {
  it('rejects fresh edits based on the locked Lesson, before writing a note or receipt', async () => {
    const { service, tx, writes, receipts } = fixture();
    await expect(service.updateNotes(actor, lessonId, input))
      .rejects.toMatchObject({ status: 409, response: { code: 'LESSON_CANCELLED' } });
    expect(tx.$queryRaw.mock.calls.some(([parts]) => parts.join('?').includes('FOR UPDATE OF l'))).toBe(true);
    expect(writes).not.toHaveBeenCalled();
    expect(receipts).toEqual([]);
  });

  it('keeps the existing note readable for its Tutor', async () => {
    const { service, writes } = fixture();
    await expect(service.notes(actor, lessonId)).resolves.toMatchObject({ privateNote: 'Existing note', revision: '1' });
    expect(writes).not.toHaveBeenCalled();
  });

  it('limits a timed-out read to two attempts and never replays an edit', async () => {
    const { service, tx, writes } = fixture('scheduled');
    const expired = Object.assign(new Error('Transaction expired'), { code: 'P2028' });
    tx.$queryRaw.mockRejectedValue(expired);
    await expect(service.notes(actor, lessonId)).rejects.toBe(expired);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
    await expect(service.updateNotes(actor, lessonId, input)).rejects.toBe(expired);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(3);
    expect(writes).not.toHaveBeenCalled();
  });

  it('returns the prior receipt after cancellation without writing again', async () => {
    const { service, writes, cancel } = fixture('scheduled');
    const first = await service.updateNotes(actor, lessonId, input);
    cancel();
    await expect(service.updateNotes(actor, lessonId, input)).resolves.toEqual(first);
    expect(writes).toHaveBeenCalledOnce();
  });
});
