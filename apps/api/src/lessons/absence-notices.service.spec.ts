import { ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { AbsenceNoticesService } from './absence-notices.service.js';

const lessonId = '619a5fd6-660a-4f30-9dc4-15d43ae08bd1';
const noticeId = '6753efe0-3e68-49ff-aa1e-85a747d58418';
const operationId = '54c844e4-3e32-4132-869c-8f50aa8e8951';
const actor = {
  userId: 'd4b59827-73c8-4ad6-afd7-bd3fffc1d545',
  sessionId: '669a9cb5-aeec-4135-983e-f75b925ee281',
  role: 'learner',
} as AuthPrincipal;

function fixture() {
  const actions = vi.fn(async (action: string) => ({
    lessonId,
    notices: [{ noticeId, status: action === 'withdraw' ? 'withdrawn' : 'reported' }],
  }));
  const receipts: { operation_kind: unknown; payload_hash: unknown; response: unknown }[] = [];
  const tx = {
    $queryRaw: vi.fn(async (parts: TemplateStringsArray, ...values: unknown[]) => {
      const sql = parts.join('?');
      if (sql.includes('SELECT role, status')) return [{ role: 'learner', status: 'active' }];
      if (sql.includes('core_api_mutation_receipts')) return receipts;
      if (sql.includes('lesson_absence_notice_command')) {
        expect(values[3]).toBe(actor.sessionId);
        return [{ data: await actions(String(values[2])) }];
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
  return { service: new AbsenceNoticesService(prisma as never), actions, receipts };
}

describe('absence notice transaction boundary', () => {
  it.each(['report', 'respond', 'withdraw'] as const)('does not record a successful receipt for %s on a cancelled lesson', async action => {
    const { service, actions, receipts } = fixture();
    actions.mockRejectedValueOnce({ code: 'DA009' });
    const input = { operationId, expectedRevision: 1 };
    await expect(service.mutate(actor, lessonId, action, action === 'report' ? null : noticeId, input))
      .rejects.toMatchObject({ status: 409, response: { code: 'LESSON_CANCELLED' } });
    expect(receipts).toEqual([]);
  });

  it('reads participant access on replay and returns the first withdrawal without invoking it again', async () => {
    const { service, actions, receipts } = fixture();
    const input = { operationId, expectedRevision: 2 };
    const result = await service.mutate(actor, lessonId, 'withdraw', noticeId, input);
    await expect(service.mutate(actor, lessonId, 'withdraw', noticeId, input)).resolves.toEqual(result);
    await expect(service.mutate(actor, lessonId, 'withdraw', noticeId, { ...input, expectedRevision: 3 }))
      .rejects.toThrow(ConflictException);
    expect(actions.mock.calls).toEqual([['withdraw'], ['read']]);
    expect(receipts).toHaveLength(1);
  });

  it('returns a quota conflict without storing a successful receipt', async () => {
    const { service, actions, receipts } = fixture();
    actions.mockRejectedValueOnce({ code: 'TA003' });
    await expect(service.mutate(actor, lessonId, 'withdraw', noticeId, { operationId, expectedRevision: 1 }))
      .rejects.toMatchObject({ status: 409, response: { code: 'ABSENCE_WITHDRAWAL_LIMIT_REACHED' } });
    expect(receipts).toEqual([]);
  });
});
