import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AdminIdentityService } from './admin-identity.service.js';
import { AdminDataService } from '../admin-data.service.js';
import { EkycEvidenceService } from '../../identity/ekyc-evidence.service.js';
import type { AuthPrincipal } from '../../auth/supabase-auth.guard.js';

const actor: AuthPrincipal = {
  userId: '10000000-0000-4000-8000-000000000001', authUserId: '10000000-0000-4000-8000-000000000002',
  sessionId: '10000000-0000-4000-8000-000000000003', role: 'admin', expiresAt: 2000000000,
};
const operationId = '10000000-0000-4000-8000-000000000004';
const assignmentId = '10000000-0000-4000-8000-000000000005';
const review = { assignmentId, verificationId: operationId, similarityPercent: 82 };

function setup(value: unknown = review) {
  const tx = { $queryRaw: vi.fn().mockResolvedValue([{ review: value }]) };
  const run = vi.fn(async (_actor: AuthPrincipal, work: (client: typeof tx) => Promise<unknown>) => work(tx));
  const readAssigned = vi.fn().mockResolvedValue({ buffer: Buffer.from('private-image'), mimeType: 'image/jpeg' });
  const service = new AdminIdentityService({ run } as unknown as AdminDataService, { readAssigned } as unknown as EkycEvidenceService);
  return { service, tx, run, readAssigned };
}

describe('Admin blind identity review (offline RPC doubles)', () => {
  it('claims atomically through the private RPC using only the authenticated actor and idempotency key', async () => {
    const { service, tx, run } = setup();
    await expect(service.claimNext(actor, { operationId }, 'request')).resolves.toEqual(review);
    expect(run).toHaveBeenCalledWith(actor, expect.any(Function));
    const [parts, ...values] = tx.$queryRaw.mock.calls[0] as unknown as [TemplateStringsArray, ...unknown[]];
    expect(parts.join('?')).toContain('tnm_private.ekyc_review_claim');
    expect(values).toEqual([actor.userId, operationId, 'request']);
  });

  it('reads the current assignment without assigning on GET and preserves an empty queue', async () => {
    const { service, tx } = setup(null);
    await expect(service.current(actor)).resolves.toBeNull();
    const [parts, ...values] = tx.$queryRaw.mock.calls[0] as unknown as [TemplateStringsArray, ...unknown[]];
    expect(parts.join('?')).toContain('tnm_private.ekyc_review_current');
    expect(values).toEqual([actor.userId]);
  });

  it.each(['approve', 'reject'] as const)('delegates %s, expected assignment, evidence confirmation, reason and audit request to one database transaction', async decision => {
    const { service, tx } = setup();
    const input = { operationId, expectedAssignmentId: assignmentId, reason: '  Reviewed trusted evidence  ', evidenceReviewed: decision === 'approve' };
    await service.decide(actor, decision, input, 'request');
    const [parts, ...values] = tx.$queryRaw.mock.calls[0] as unknown as [TemplateStringsArray, ...unknown[]];
    expect(parts.join('?')).toContain('tnm_private.ekyc_review_decide');
    expect(values).toEqual([actor.userId, operationId, decision, 'Reviewed trusted evidence', input.evidenceReviewed, 'request', assignmentId]);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it.each([['TF002', ForbiddenException], ['TF003', NotFoundException], ['TF004', ConflictException]] as const)(
    'maps private policy error %s without exposing provider or SQL detail', async (code, exception) => {
      const { service, tx } = setup();
      tx.$queryRaw.mockRejectedValueOnce({ code, message: 'private provider payload' });
      const result = service.current(actor);
      await expect(result).rejects.toBeInstanceOf(exception);
      await expect(result).rejects.not.toHaveProperty('message', 'private provider payload');
    });

  it('reads only assigned evidence and includes the exact assignment from the displayed case', async () => {
    const { service, readAssigned } = setup();
    await expect(service.readEvidence(actor, 'nfc_portrait', assignmentId)).resolves.toHaveProperty('mimeType', 'image/jpeg');
    expect(readAssigned).toHaveBeenCalledWith(actor.userId, 'nfc_portrait', assignmentId);
    expect(() => service.readEvidence({ ...actor, role: 'super_admin' }, 'nfc_portrait', assignmentId)).toThrow(ForbiddenException);
    expect(readAssigned).toHaveBeenCalledTimes(1);
  });

  it('propagates evidence lease failures as 409 without returning bytes', async () => {
    const { service, readAssigned } = setup();
    readAssigned.mockRejectedValueOnce({ code: 'TF004' });
    await expect(service.readEvidence(actor, 'document_front', assignmentId)).rejects.toBeInstanceOf(ConflictException);
  });
});
