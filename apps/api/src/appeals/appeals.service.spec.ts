import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AppealsService } from './appeals.service.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { PageQueryDto } from '../common/read-api.js';

const userId = '11111111-1111-4111-8111-111111111111';
const issueId = '22222222-2222-4222-8222-222222222222';
const appealId = '33333333-3333-4333-8333-333333333333';
const canonicalId = '33333333-3333-4333-8333-333333333334';
const operationId = '44444444-4444-4444-8444-444444444444';
const actor = { userId, role: 'learner', sessionId: '11111111-0000-4000-8000-000000000002' } as AuthPrincipal;
function fixture() {
  const tx = {
    $queryRaw: vi.fn(async (parts: TemplateStringsArray, ..._params: unknown[]) => {
      const sql = parts.join('?');
      if (sql.includes('SELECT role, status')) return [{ role: 'learner', status: 'active' }];
      if (sql.includes('auth_v5_session_lookup')) return [{ allowed: true }];
      if (sql.includes('teaching_appeal_issue')) return [{ data: { id: issueId, lessonId: issueId, expectedRevision: 2 } }];
      if (sql.includes('WITH appeal_refs')) return [{ id: canonicalId, canonical: true }, { id: appealId, canonical: false }];
      if (sql.includes('unnest')) return [{ id: canonicalId, data: { id: canonicalId, canonicalCaseId: canonicalId, issueKind: 'absence' } }];
      if (sql.includes('canonical_teaching_appeal_read')) return [{ data: { id: appealId, lessonId: issueId } }];
      if (sql.includes('class_independent_appeal_anchor')) return [{ lesson_id: issueId }];
      if (sql.includes('submit_class_independent_appeal')) return [{ data: { canonicalCaseId: appealId, lessonId: issueId } }];
      if (sql.includes('submit_early_teaching_appeal') || sql.includes('canonical_teaching_appeal_mutate') || sql.includes('submit_class_absence_appeal')) {
        return [{ data: { canonicalCaseId: appealId, lessonId: issueId } }];
      }
      return [];
    }),
    $executeRaw: vi.fn().mockResolvedValue(1),
    issues: { findFirst: vi.fn().mockResolvedValue({ id: issueId }), findMany: vi.fn().mockResolvedValue([]) },
    appeals: { findMany: vi.fn().mockResolvedValue([]), create: vi.fn().mockResolvedValue({ id: appealId, issue_id: issueId, appellant_id: userId,
      reason: 'misunderstanding', content: 'A sufficiently long appeal explanation.', status: 'pending', created_at: new Date('2026-10-21T00:00:00Z') }),
      findFirst: vi.fn().mockResolvedValue({ id: appealId }) },
    appeal_evidence: { createMany: vi.fn().mockResolvedValue({ count: 1 }) },
    appeal_responses: { create: vi.fn().mockResolvedValue({ id: '55555555-5555-4555-8555-555555555555',
      user_id: userId, content: 'A sufficiently long response explanation.', created_at: new Date('2026-10-21T00:00:00Z') }) },
  };
  const prisma = { $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)) };
  return { tx, prisma, service: new AppealsService(prisma as never) };
}
const evidence = [{ url: 'https://evidence.example/document', description: 'Public record for comparison.' }];

describe('Appeals participant API', () => {
  it('uses the same canonical case for a class appeal and its response via /appeals', async () => {
    const h = fixture();
    const content = 'The original teaching outcome requires review.';
    await expect(h.service.create(actor, { operationId, issueId, kind: 'teaching_outcome', reason: 'wrongful',
      content, truthful: true, expectedRevision: 2 })).resolves.toMatchObject({ canonicalCaseId: appealId });
    await expect(h.service.respond(actor, appealId, { operationId, canonicalAction: 'respond',
      content, truthful: true, expectedRevision: 3, evidenceIds: [] })).resolves.toMatchObject({ canonicalCaseId: appealId });
    expect(h.tx.appeals.create).not.toHaveBeenCalled();
    expect(h.tx.appeal_responses.create).not.toHaveBeenCalled();
    const submit = h.tx.$queryRaw.mock.calls.find(([parts]) => parts.join('').includes('submit_early_teaching_appeal'));
    expect(submit?.slice(1,4)).toEqual([actor.userId,actor.sessionId,issueId]);
    expect(JSON.parse(String(submit?.[4]))).toEqual({ operationId,expectedRevision:2,reason:content,evidenceIds:[] });
  });

  it('submits an absence issue to the same database command as the no-show route', async () => {
    const h = fixture();
    const content = 'The underlying absence evidence must be reviewed.';
    const evidenceIds = ['55555555-5555-4555-8555-555555555555'];
    await expect(h.service.create(actor, { operationId, issueId, kind: 'absence', subjectRole: 'tutor', reason: 'wrongful',
      content, truthful: true, expectedRevision: 1, evidenceIds })).resolves.toMatchObject({ canonicalCaseId: appealId });
    const submit = h.tx.$queryRaw.mock.calls.find(([parts]) => parts.join('').includes('submit_class_absence_appeal'));
    expect(JSON.parse(String(submit?.[4]))).toEqual({ operationId,expectedRevision:1,reason:content,evidenceIds,subjectRole:'tutor' });
    expect(h.tx.appeals.create).not.toHaveBeenCalled();
  });

  it.each(['learning_material','financial_calculation'] as const)('routes %s submission through its anchored canonical issue', async kind => {
    const h = fixture();
    const sourceId = '55555555-5555-4555-8555-555555555555';
    const content = 'I dispute this independent authoritative source finding.';
    const input = { operationId, issueId, kind, reason:'wrongful', content, truthful:true as const, expectedRevision:1 };
    expect(() => h.service.create(actor,input)).toThrow(BadRequestException);
    await expect(h.service.create(actor,{...input,sourceId})).resolves.toMatchObject({canonicalCaseId:appealId});
    const submit = h.tx.$queryRaw.mock.calls.find(([parts]) => parts.join('').includes('submit_class_independent_appeal'));
    expect(submit?.slice(1,6)).toEqual([actor.userId,actor.sessionId,sourceId,issueId,kind]);
    expect(JSON.parse(String(submit?.[6]))).toEqual({operationId,expectedRevision:1,reason:content,evidenceIds:[]});
    expect(h.tx.appeals.create).not.toHaveBeenCalled();
  });
  it('creates only for an issue targeted to the authenticated user and stores links as metadata', async () => {
    const h = fixture();
    const created = await h.service.create(actor, { operationId, issueId, reason: 'misunderstanding',
      content: 'A sufficiently long appeal explanation.', truthful: true, evidence });
    expect(h.tx.issues.findFirst).toHaveBeenCalledWith({ where: { id: issueId, target_user_id: userId }, select: { id: true } });
    expect(h.tx.appeals.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ appellant_id: userId, truthful_declared: true }) }));
    const evidenceRows = h.tx.appeal_evidence.createMany.mock.calls[0][0].data;
    expect(evidenceRows[0]).toMatchObject({ submitted_by: userId, kind: 'link', external_url: 'https://evidence.example/document' });
    expect(evidenceRows[0]).not.toHaveProperty('storage_key');
    expect(h.tx.$queryRaw.mock.calls.some(([parts]) => String(parts[0]).includes('core_api_mutation_receipts'))).toBe(true);
    expect(created).toMatchObject({ id: appealId, issueId, status: 'pending' });
  });

  it('rejects private or non-http evidence links before opening a transaction', async () => {
    const h = fixture();
    expect(() => h.service.create(actor, { operationId, issueId, reason: 'other', content: 'A sufficiently long explanation.',
      truthful: true, evidence: [{ url: 'https://user:secret@evidence.example/file', description: 'Source.' }] })).toThrow(BadRequestException);
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('does not create a response unless the actor can access an open appeal', async () => {
    const h = fixture(); h.tx.appeals.findFirst.mockResolvedValue(null);
    await expect(h.service.respond(actor, appealId, { operationId, content: 'A sufficiently long response explanation.', truthful: true, evidence })).rejects.toBeInstanceOf(NotFoundException);
    expect(h.tx.appeal_responses.create).not.toHaveBeenCalled();
    expect(h.tx.appeal_evidence.createMany).not.toHaveBeenCalled();
  });

  it('lists only the authenticated issue parties and selects no private storage keys', async () => {
    const h = fixture();
    h.tx.appeals.findMany.mockResolvedValue([{
      id: appealId, issue_id: issueId, appellant_id: userId, reason: 'other', content: 'A sufficiently long explanation.',
      status: 'pending', review_note: null, reviewed_at: null, created_at: new Date('2026-10-21T00:00:00Z'),
      issues: { code: 'ISSUE-1', category: 'conduct' },
      appeal_evidence: [{ id: 'evidence-1', kind: 'link', external_url: 'https://evidence.example/source',
        description: 'Source.', created_at: new Date('2026-10-21T00:00:00Z') }],
      appeal_responses: [],
    }]);
    const page = await h.service.list(actor, new PageQueryDto());
    expect(h.tx.appeals.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: { in: [appealId] }, OR: [{ appellant_id: userId }, { issues: { reporter_id: userId } }] },
    }));
    const select = h.tx.appeals.findMany.mock.calls[0][0].select;
    expect(select.appeal_evidence.select).not.toHaveProperty('storage_key');
    expect(page.data[0]).toMatchObject({ canonicalCaseId: canonicalId, issueKind: 'absence' });
    expect(page.data[1]).toMatchObject({ evidence: [{ url: 'https://evidence.example/source', description: 'Source.' }] });
    expect(JSON.stringify(page.data)).not.toContain('storage_key');
  });

  it('applies the accepted date window to both eligible issues and appeals while retaining ownership', async () => {
    const h = fixture();
    const query = Object.assign(new PageQueryDto(), { from: '2026-10-01T00:00:00Z', to: '2026-10-21T00:00:00Z' });
    await h.service.eligibleIssues(actor, query);
    await h.service.list(actor, query);
    const created_at = { gte: new Date(query.from), lte: new Date(query.to) };
    expect(h.tx.issues.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ target_user_id: userId, created_at }) }));
    const refs = h.tx.$queryRaw.mock.calls.find(([parts]) => parts.join('').includes('WITH appeal_refs'));
    expect(refs?.slice(1)).toEqual(expect.arrayContaining([userId, created_at.gte, created_at.lte]));
  });

  it('rejects a reversed date range before querying private records', async () => {
    const h = fixture();
    const query = Object.assign(new PageQueryDto(), { from: '2026-10-21T00:00:00Z', to: '2026-10-01T00:00:00Z' });
    await expect(h.service.eligibleIssues(actor, query)).rejects.toBeInstanceOf(BadRequestException);
    await expect(h.service.list(actor, query)).rejects.toBeInstanceOf(BadRequestException);
    expect(h.tx.issues.findMany).not.toHaveBeenCalled();
    expect(h.tx.appeals.findMany).not.toHaveBeenCalled();
  });
});
