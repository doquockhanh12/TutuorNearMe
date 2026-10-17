import { createHash } from 'node:crypto';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { Prisma } from '../generated/prisma/client.js';

type Operation = { userId: string; kind: string; input: { operationId: string } };

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => [key, canonical(item)]));
  }
  return value;
}

// Receipt and business writes share the caller's transaction and actor lock policy.
export async function withMutationReceipt<T>(tx: Prisma.TransactionClient, operation: Operation,
  onReplay: () => Promise<void>, work: () => Promise<T>): Promise<T> {
  if (!isUUID(operation.input.operationId, '4')) throw new BadRequestException('Creation requires a UUIDv4 operationId');
  const operationId = operation.input.operationId.toLowerCase();
  const { operationId: _key, ...payload } = operation.input;
  const hash = createHash('sha256').update(JSON.stringify(canonical(payload))).digest('hex');
  const lockKey = `core_api_mutation:${operation.userId.toLowerCase()}:${operationId}`;
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))::text`;
  const receipts = await tx.$queryRaw<Array<{ operation_kind: string; payload_hash: string; response: T }>>`
    SELECT operation_kind, payload_hash, response FROM public.core_api_mutation_receipts
    WHERE actor_user_id = ${operation.userId}::uuid AND operation_id = ${operationId}::uuid`;
  if (receipts[0]) {
    if (receipts[0].operation_kind !== operation.kind || receipts[0].payload_hash !== hash) {
      throw new ConflictException('Operation ID was already used for another request');
    }
    await onReplay();
    return receipts[0].response;
  }
  const result = await work();
  await tx.$executeRaw`
    INSERT INTO public.core_api_mutation_receipts (actor_user_id, operation_id, operation_kind, payload_hash, response)
    VALUES (${operation.userId}::uuid, ${operationId}::uuid, ${operation.kind}, ${hash}, ${JSON.stringify(result)}::jsonb)`;
  return result;
}
