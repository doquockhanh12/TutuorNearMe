import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { PageQueryDto } from '../../common/read-api.js';
import type { AuthPrincipal } from '../../auth/supabase-auth.guard.js';
import { AdminFinanceService } from './admin-finance.service.js';

describe('Admin ledger entry filtering', () => {
  it.each(['from', 'to'] as const)('rejects unsupported %s instead of returning unfiltered entries', field => {
    const run = vi.fn();
    const service = new AdminFinanceService({ run } as never);
    expect(() => service.entries({ role: 'admin' } as AuthPrincipal, 'transaction',
      Object.assign(new PageQueryDto(), { [field]: '2026-10-01T00:00:00Z' }))).toThrow(BadRequestException);
    expect(run).not.toHaveBeenCalled();
  });
});
