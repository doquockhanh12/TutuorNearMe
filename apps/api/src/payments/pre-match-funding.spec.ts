import { describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { ConflictException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { PaymentsService } from './payments.service.js';
import { authRequestScope } from '../auth/auth-scope.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';

const userId = '10000000-0000-4000-8000-000000000001';
const operationId = '20000000-0000-4000-8000-000000000001';
function fixture(enabled = true) {
  const prisma = { $transaction: vi.fn() };
  // Synthetic configuration only: no Prisma connection or provider request is constructed.
  const service = new PaymentsService(prisma as never, new ConfigService({
    NODE_ENV: enabled ? 'test' : 'production',
    SUPABASE_URL: 'https://gxplhjprdiomwdrmjwge.supabase.co',
    DATABASE_URL: 'postgresql://tnm_backend.gxplhjprdiomwdrmjwge:unused@aws-1.pooler.supabase.com/postgres',
    CSRF_HMAC_KEY: Buffer.alloc(32).toString('base64url'),
  }));
  return { service, prisma };
}
const actor = { userId } as never;

describe('Pre-match funding compatibility boundary', () => {
  it('locks the complete participant set in UUID order and rejects a revoked V5 session before any financial command', async () => {
    const { service, prisma } = fixture();
    const principal: AuthPrincipal = { userId, authUserId: operationId, sessionId: operationId,
      role: 'tutor', expiresAt: Math.floor(Date.now()/1000)+60, context: operationId, grantId: operationId,
      loginMethod: 'email_password', credentialRevision: '1', grantRevision: '1' };
    const queries: string[] = [];
    const tx = { $executeRaw: vi.fn().mockResolvedValue(1), $queryRaw: vi.fn(async (parts:TemplateStringsArray) => {
      const sql=parts.join('?'); queries.push(sql);
      if(sql.includes('SELECT u.id FROM public.users')) return [{id:userId}];
      if(sql.includes('SELECT role, status FROM public.users')) return [{role:'tutor',status:'active'}];
      if(sql.includes('auth_v5_session_lookup')) return [];
      throw new Error('Financial command must not be reached');
    }) };
    prisma.$transaction.mockImplementation(async work => work(tx));
    await expect(authRequestScope.run({principal},()=>service.command(principal,'payout',{operationId,amountMinor:'10000',currency:'VND'})))
      .rejects.toMatchObject({status:401,response:{code:'AUTH_SESSION_INVALID'}});
    expect(queries[0]).toContain('ORDER BY u.id FOR UPDATE OF u');
    expect(queries[0]).toContain('o.beneficiary_user_id');
    expect(queries).toHaveLength(3);
    expect(queries.some(sql=>sql.includes('wallet_sandbox_command('))).toBe(false);
    expect(tx.$executeRaw.mock.calls.every(([parts])=>parts.join('?').includes('set_config'))).toBe(true);
  });

  it.each([
    { code: 'TF008' },
    { code: 'P2010', meta: { driverAdapterError: { cause: { originalCode: 'TF008' } } } },
  ])('maps the migrated late-hold rejection to a stable conflict without retrying writes', async failure => {
    const { service, prisma } = fixture();
    prisma.$transaction.mockRejectedValue(failure);
    const error = await service.command(actor, 'hold', { operationId, lessonId: operationId }).catch(e => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect(error.getStatus()).toBe(409);
    expect(error.getResponse()).toMatchObject({ code: 'PRE_MATCH_FUNDING_REQUIRED' });
    expect(prisma.$transaction).toHaveBeenCalledOnce();
  });

  it('does not disable legacy holds before the migration supplies the rejection', async () => {
    const { service, prisma } = fixture();
    const held = { id: operationId, kind: 'escrow', status: 'held' };
    prisma.$transaction.mockResolvedValue(held);
    expect(await service.command(actor, 'hold', { operationId, lessonId: operationId })).toBe(held);
  });

  it('never falls back to legacy writes when the financial database capability is absent', async () => {
    const { service, prisma } = fixture();
    prisma.$transaction.mockRejectedValue({ code: '42883' });
    const error = await service.command(actor, 'hold', { operationId, lessonId: operationId }).catch(e => e);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect(error.getResponse()).toMatchObject({ code: 'PAYMENT_DATABASE_CAPABILITY_UNAVAILABLE' });
    expect(prisma.$transaction).toHaveBeenCalledOnce();
  });

  it('does not allow a tutor to turn a funded hold into settlement without learner confirmation', async () => {
    const { service, prisma } = fixture();
    await expect(service.command(actor, 'settle', { operationId })).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('retains the provider environment guard before any financial write', async () => {
    const { service, prisma } = fixture(false);
    await expect(service.command(actor, 'hold', { operationId, lessonId: operationId })).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    ['TF009','FUNDING_EXPIRED'],['TF010','INVALID_REQUEST_STATE'],
    ['TF011','LESSON_FUNDING_REQUIRED'],['TF012','DISPUTE_NOT_ALLOWED'],
    ['TF013','DISPUTE_WINDOW_CLOSED'],['TF014','ATTENDANCE_REVIEW_REQUIRED'],['TF015','ATTENDANCE_REQUIRED'],
  ])('maps %s to the stable %s contract without a fallback write',async(sqlCode,code)=>{
    const {service,prisma}=fixture();prisma.$transaction.mockRejectedValue({code:sqlCode});
    await expect(service.command(actor,'hold',{operationId,lessonId:operationId})).rejects.toMatchObject({response:{code},status:409});
    expect(prisma.$transaction).toHaveBeenCalledOnce();
  });
});
