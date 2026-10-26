import { ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { PaymentsService } from '../payments/payments.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { TutorEvaluationService } from './tutor-evaluation.service.js';

const requestId = '00000000-0000-4000-8000-000000000002';
const operationId = '00000000-0000-4000-8000-000000000003';
const actor: AuthPrincipal = { userId: '00000000-0000-4000-8000-000000000001', authUserId: 'auth', sessionId: 'session', role: 'tutor', expiresAt: 2000000000 };

async function harness() {
  const state = {
    receipt: null as null | { operation_kind: string; payload_hash: string; response: unknown },
    rankError: false, rankMissing: false, evaluationMissing: false,
    calls: [] as Array<{ sql: string; values: unknown[] }>,
  };
  const rank = { rankCode: 'elite', qualifyingWeeks: 4, reconciliationRequired: false };
  const query = vi.fn(async (parts: TemplateStringsArray, ...values: unknown[]) => {
    const sql = parts.join('?'); state.calls.push({ sql, values });
    if (sql.includes('pg_advisory_xact_lock')) return [];
    if (sql.includes('FROM public.core_api_mutation_receipts')) return state.receipt ? [state.receipt] : [];
    if (sql.includes('tutor_class_evaluate')) return state.evaluationMissing ? [] : [{ data: { requestId, evaluationComplete: false } }];
    if (sql.includes('tutor_rank_projection')) {
      if (state.rankError) throw new ServiceUnavailableException('Projection unavailable');
      return state.rankMissing ? [] : [{ data: rank }];
    }
    throw new Error('Unexpected evaluation query');
  });
  const execute = vi.fn(async (parts: TemplateStringsArray, ...values: unknown[]) => {
    const sql = parts.join('?');
    if (sql.includes('INSERT INTO public.core_api_mutation_receipts')) {
      state.receipt = { operation_kind: String(values[2]), payload_hash: String(values[3]), response: JSON.parse(String(values[4])) };
    }
    return 1;
  });
  const tx = { $queryRaw: query, $executeRaw: execute };
  const transaction = vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => {
    const receipt = state.receipt;
    try { return await work(tx); } catch (error) { state.receipt = receipt; throw error; }
  });
  const module = await Test.createTestingModule({ providers: [TutorEvaluationService,
    { provide: PrismaService, useValue: { $transaction: transaction } },
    { provide: PaymentsService, useValue: { assertEnabled: vi.fn(), run: (work: () => Promise<unknown>) => work() } },
  ] }).compile();
  return { service: module.get(TutorEvaluationService), state, rank, transaction };
}

describe('Evaluation/rank transaction adapter (unit; no database integration claim)', () => {
  it('reads class and rank with the same authenticated actor and transaction without persisting', async () => {
    const h = await harness();
    expect(await h.service.evaluation(actor, requestId)).toMatchObject({ requestId, rankProjection: h.rank });
    expect(h.transaction).toHaveBeenCalledTimes(1);
    expect(h.state.calls).toEqual([
      { sql: expect.stringContaining('tutor_class_evaluate'), values: [actor.userId, requestId, false] },
      { sql: expect.stringContaining('tutor_rank_projection'), values: [actor.userId, requestId, false] },
    ]);
    expect(h.state.receipt).toBeNull();
  });
  it('stores the combined result in one receipt and reauthorizes both reads on replay', async () => {
    const h = await harness(), admin: AuthPrincipal = { ...actor, role: 'admin' };
    const first = await h.service.evaluation(admin, requestId, { operationId });
    expect(h.state.receipt?.response).toEqual(first);
    expect(await h.service.evaluation(admin, requestId, { operationId })).toEqual(first);
    for (const name of ['tutor_class_evaluate', 'tutor_rank_projection']) {
      expect(h.state.calls.filter(call => call.sql.includes(name)).map(call => call.values)).toEqual([
        [actor.userId, requestId, true], [actor.userId, requestId, false],
      ]);
    }
  });
  it('fails without a success receipt when projection cannot be confirmed', async () => {
    const h = await harness(); h.state.rankError = true;
    await expect(h.service.evaluation({ ...actor, role: 'admin' }, requestId, { operationId })).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(h.state.receipt).toBeNull();
  });
  it.each(['rankMissing', 'evaluationMissing'] as const)('fails closed for %s rather than returning a partial result', async field => {
    const h = await harness(); h.state[field] = true;
    await expect(h.service.evaluation(actor, requestId)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(h.state.receipt).toBeNull();
  });
  it.each(['tutor', 'learner', 'super_admin'] as const)('does not let %s persist administrative rank results', async role => {
    const h = await harness();
    await expect(h.service.evaluation({ ...actor, role }, requestId, { operationId })).rejects.toBeInstanceOf(ForbiddenException);
    expect(h.transaction).not.toHaveBeenCalled();
  });
});
