import { ConflictException, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { PageQueryDto } from '../common/read-api.js';
import { MessagingService } from './messaging.service.js';

const actor = { userId: '11111111-1111-4111-8111-111111111111', role: 'learner' } as AuthPrincipal;
const id = '22222222-2222-4222-8222-222222222222';
const input = { operationId: '33333333-3333-4333-8333-333333333333', text: 'A private message' };
function fixture(conversation: { id: string; closed_at: Date | null } | null = null) {
  const tx = {
    $queryRaw: vi.fn(async (parts: TemplateStringsArray): Promise<unknown[]> => {
      const sql = parts.join('?');
      if (sql.includes('SELECT role, status')) return [{ role: 'learner', status: 'active' }];
      if (sql.includes('SELECT c.id,c.closed_at')) return conversation ? [conversation] : [];
      return [];
    }),
    $executeRaw: vi.fn().mockResolvedValue(1),
    conversations: { findFirst: vi.fn().mockResolvedValue(null), update: vi.fn() },
    messages: { findMany: vi.fn().mockResolvedValue([]) },
  };
  const service = new MessagingService({ $transaction: async (work: (client: typeof tx) => unknown) => work(tx) } as never, {} as never);
  return { tx, service };
}
describe('Messaging participant boundary and receipt replay', () => {
  it('does not read a transcript without active membership', async () => {
    const h = fixture();
    await expect(h.service.messages(actor, id, new PageQueryDto())).rejects.toBeInstanceOf(NotFoundException);
    expect(h.tx.conversations.findFirst).toHaveBeenCalledWith({ where: { id, kind: 'tutoring',
      conversation_participants: { some: { user_id: actor.userId, left_at: null } } }, select: { id: true } });
    expect(h.tx.messages.findMany).not.toHaveBeenCalled();
  });
  it.each([null, { id, closed_at: new Date() }])('does not insert a message into a missing/foreign/closed conversation', async conversation => {
    const h = fixture(conversation);
    await expect(h.service.send(actor, id, input)).rejects.toBeInstanceOf(conversation ? ConflictException : NotFoundException);
    const calls = h.tx.$queryRaw.mock.calls.map(([parts]) => parts.join('?'));
    expect(calls.some(sql => sql.includes('p.user_id=?::uuid AND p.left_at IS NULL'))).toBe(true);
    expect(calls.some(sql => sql.includes('INSERT INTO public.messages'))).toBe(false);
    expect(h.tx.conversations.update).not.toHaveBeenCalled();
  });
  it('revalidates membership on receipt replay without inserting the message twice', async () => {
    const h = fixture({ id, closed_at: null });
    const response = { id: 'message-id', body: input.text };
    const payloadHash = createHash('sha256').update(JSON.stringify({ conversationId: id, text: input.text })).digest('hex');
    const query = h.tx.$queryRaw.getMockImplementation()!;
    h.tx.$queryRaw.mockImplementation(async parts => parts.join('?').includes('FROM public.core_api_mutation_receipts')
      ? [{ operation_kind: 'chat_message', payload_hash: payloadHash, response }] : query(parts));
    await expect(h.service.send(actor, id, input)).resolves.toEqual(response);
    expect(h.tx.$queryRaw.mock.calls.some(([parts]) => parts.join('?').includes('SELECT c.id,c.closed_at'))).toBe(true);
    expect(h.tx.$queryRaw.mock.calls.some(([parts]) => parts.join('?').includes('INSERT INTO public.messages'))).toBe(false);
    expect(h.tx.conversations.update).not.toHaveBeenCalled();
  });
});
