import { BadRequestException, createParamDecorator, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsISO8601, IsOptional, Matches, Max, Min } from 'class-validator';
import type { AuthenticatedRequest, AuthPrincipal } from '../auth/supabase-auth.guard.js';

export const CurrentUser = createParamDecorator((_data: unknown, context: ExecutionContext): AuthPrincipal => {
  const auth = context.switchToHttp().getRequest<AuthenticatedRequest>().auth;
  if (!auth) throw new UnauthorizedException('Authentication required');
  return auth;
});

const integerQuery = ({ value }: { value: unknown }) =>
  typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;

// Empty DTO intentionally rejects unknown query parameters on self/detail GETs.
export class NoQueryDto {}

export class PageQueryDto {
  @Transform(integerQuery)
  @IsInt()
  @Min(1)
  @Max(10000)
  page = 1;

  @Transform(integerQuery)
  @IsInt()
  @Min(1)
  @Max(50)
  limit = 20;

  @IsIn(['asc', 'desc'])
  order: 'asc' | 'desc' = 'desc';

  @IsOptional()
  @IsISO8601({ strict: true })
  @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/)
  from?: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/)
  to?: string;
}

export function dateRange(query: PageQueryDto) {
  const gte = query.from ? new Date(query.from) : undefined;
  const lte = query.to ? new Date(query.to) : undefined;
  if (gte && lte && (gte > lte || lte.getTime() - gte.getTime() > 366 * 86400000)) {
    throw new BadRequestException('Date range must be ordered and at most 366 days');
  }
  return gte || lte ? { ...(gte ? { gte } : {}), ...(lte ? { lte } : {}) } : undefined;
}

export function pagination(query: PageQueryDto) {
  return { skip: (query.page - 1) * query.limit, take: query.limit + 1 };
}

export function pageResult<T>(rows: T[], query: PageQueryDto) {
  return { data: rows.slice(0, query.limit), meta: {
    page: query.page, limit: query.limit, hasMore: rows.length > query.limit,
  } };
}
