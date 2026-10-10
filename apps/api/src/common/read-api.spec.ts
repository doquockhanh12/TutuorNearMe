import { BadRequestException } from '@nestjs/common';
import { dateRange, PageQueryDto, pageResult, pagination } from './read-api.js';

describe('Read API pagination/date contract', () => {
  it('uses bounded defaults and one lookahead without exposing that row', () => {
    const query = new PageQueryDto();
    expect(pagination(query)).toEqual({ skip: 0, take: 21 });
    const rows = Array.from({ length: 21 }, (_, i) => ({ id: i }));
    const result = pageResult(rows, query);
    expect(result.data).toHaveLength(20);
    expect(result.meta.hasMore).toBe(true);
    expect(rows).toHaveLength(21);
  });
  it('supports empty and final pages without fabricated totals', () => {
    const query = Object.assign(new PageQueryDto(), { page: 3, limit: 2 });
    expect(pagination(query)).toEqual({ skip: 4, take: 3 });
    expect(pageResult([], query)).toEqual({ data: [], meta: { page: 3, limit: 2, hasMore: false } });
  });
  it('normalizes explicit ISO offsets to the same absolute date', () => {
    const query = Object.assign(new PageQueryDto(), { from: '2026-10-10T07:00:00+07:00' });
    expect(dateRange(query)).toEqual({ gte: new Date('2026-10-10T00:00:00Z') });
  });
  it('rejects reversed or excessively wide windows', () => {
    const query = Object.assign(new PageQueryDto(), { from: '2026-10-11T00:00:00Z', to: '2026-10-10T00:00:00Z' });
    expect(() => dateRange(query)).toThrow(BadRequestException);
    query.from = '2024-01-01T00:00:00Z'; query.to = '2026-01-01T00:00:00Z';
    expect(() => dateRange(query)).toThrow(BadRequestException);
  });
});
