import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service.js';
import { CredentialReviewService } from './credential-review.service.js';
import { TutorDocumentsService } from './tutor-documents.service.js';
import { CredentialReviewDecisionDto } from './dto/credential-review.dto.js';

const id = '11111111-1111-4111-8111-111111111111';
const lease = '22222222-2222-4222-8222-222222222222';
const bytes = Buffer.from('safe certificate');
const reference = { storageKey: `${id}/${lease}`, sha256: createHash('sha256').update(bytes).digest('hex'),
  document: { id, mimeType: 'image/png', sizeBytes: bytes.length } };
const decision = { operationId: id, leaseToken: lease, reason: 'Content has been inspected', decision: 'approved' as const,
  evidenceReviewed: true as const };
function setup() {
  const raw = vi.fn(); const execute = vi.fn(); const retryDeletion = vi.fn();
  const transaction = vi.fn(async (work: (tx: unknown) => Promise<unknown>) => work({ $queryRaw: raw, $executeRaw: execute }));
  const service = new CredentialReviewService({ $transaction: transaction } as unknown as PrismaService,
    new ConfigService({ SUPABASE_URL: 'https://project.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'test-secret' }),
    { retryDeletion } as unknown as TutorDocumentsService);
  const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
  const bucket = () => new Response(JSON.stringify({ id: 'tutor-credentials-private', public: false }));
  return { service, raw, execute, retryDeletion, fetch, bucket };
}
afterEach(() => vi.unstubAllGlobals());
describe('Blind credential review and publication delivery', () => {
  it('claims without a tutor target and records actor context', async () => {
    const { service, raw, execute } = setup(); raw.mockResolvedValue([{ data: { taskId: id } }]);
    expect(await service.claim('admin', id)).toEqual({ taskId: id });
    expect(raw.mock.calls[0].slice(1)).toEqual(['claim', null, id, '{}']);
    expect(execute.mock.calls[0].slice(1)).toEqual(['admin']);
  });
  it('returns actual evidence only after reauthorization and a server viewed receipt', async () => {
    const { service, raw, fetch, bucket } = setup(); raw.mockResolvedValue([{ data: reference }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response(bytes));
    expect(await service.evidence('admin', id, lease)).toEqual({ buffer: bytes, mimeType: 'image/png' });
    expect(raw.mock.calls.map(call => call[1])).toEqual(['access', 'access', 'viewed']);
    expect(raw.mock.calls[2].at(-1)).toEqual(JSON.stringify({ leaseToken: lease }));
  });
  it('does not mark viewed or return bytes when an assignment expires during download', async () => {
    const { service, raw, fetch, bucket } = setup(); raw.mockResolvedValueOnce([{ data: reference }]).mockRejectedValueOnce({ code: 'TC004' });
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response(bytes));
    await expect(service.evidence('admin', id, lease)).rejects.toMatchObject({ status: 409 });
    expect(raw).toHaveBeenCalledTimes(2);
  });
  it('fails closed on an empty reauthorization response after download', async () => {
    const { service, raw, fetch, bucket } = setup(); raw.mockResolvedValueOnce([{ data: reference }]).mockResolvedValueOnce([]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response(bytes));
    await expect(service.evidence('admin', id, lease)).rejects.toMatchObject({ status: 503 });
    expect(raw).toHaveBeenCalledTimes(2);
  });
  it('rejects different storage bytes before viewed receipt', async () => {
    const { service, raw, fetch, bucket } = setup(); raw.mockResolvedValue([{ data: reference }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response('malicious different bytes'));
    await expect(service.evidence('admin', id, lease)).rejects.toMatchObject({ status: 503 });
    expect(raw).toHaveBeenCalledTimes(1);
  });
  it('content approval leaves issuer authenticity unverified', async () => {
    const { service, raw } = setup(); raw.mockResolvedValue([{ data: {} }]);
    await service.decide('admin', id, decision);
    expect(JSON.parse(raw.mock.calls[0].at(-1))).toMatchObject({ authenticityStatus: 'unverified', decision: 'approved' });
  });
  it('requests durable hard deletion after rejected decision', async () => {
    const { service, raw, retryDeletion } = setup(); raw.mockResolvedValue([{ data: { taskId: id, status: 'rejected', documentId: id, storageKey: 'private' } }]);
    retryDeletion.mockResolvedValue(true);
    expect(await service.decide('admin', id, { ...decision, decision: 'rejected' })).toEqual({ taskId: id, status: 'rejected', cleanupPending: false });
    expect(retryDeletion).toHaveBeenCalledWith(id);
  });
  it('reports pending cleanup truthfully after storage failure', async () => {
    const { service, raw, retryDeletion } = setup(); raw.mockResolvedValue([{ data: { taskId: id, status: 'rejected', documentId: id } }]);
    retryDeletion.mockResolvedValue(false);
    expect(await service.decide('admin', id, { ...decision, decision: 'rejected' })).toEqual({ taskId: id, status: 'rejected', cleanupPending: true });
  });
  it('rechecks learner authorization after downloading and never mints a storage URL', async () => {
    const { service, raw, fetch, bucket } = setup(); raw.mockResolvedValueOnce([{ data: reference }]).mockRejectedValueOnce({ code: 'TC003' });
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response(bytes));
    await expect(service.readPublished('learner', id, id)).rejects.toMatchObject({ status: 404 });
    expect(fetch.mock.calls.every(call => !String(call[0]).includes('/sign/'))).toBe(true);
  });
  it('paginates finite SQL learner metadata', async () => {
    const { service, raw } = setup(); raw.mockResolvedValue([{ data: [{ id }, { id: lease }] }]);
    expect(await service.listPublished('learner', id, { page: 1, limit: 1, order: 'desc' })).toEqual({
      data: [{ id }], meta: { page: 1, limit: 1, hasMore: true },
    });
  });
  it('requires viewed confirmation and rejects client authenticity assertions', async () => {
    expect(await validate(plainToInstance(CredentialReviewDecisionDto, decision))).toHaveLength(0);
    expect(await validate(plainToInstance(CredentialReviewDecisionDto, { ...decision, evidenceReviewed: false }))).not.toHaveLength(0);
    expect(await validate(plainToInstance(CredentialReviewDecisionDto, { ...decision, authenticityStatus: 'authenticated' }),
      { whitelist: true, forbidNonWhitelisted: true })).not.toHaveLength(0);
  });
});
