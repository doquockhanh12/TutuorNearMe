import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter } from 'node:events';
import type { Request, Response } from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LatencyHistogram } from './latency-histogram.js';
import { RuntimeMetricsService } from './runtime-metrics.service.js';
import { databasePoolOptions, measureDatabaseQueries, type PrismaService } from '../prisma/prisma.service.js';

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });
describe('bounded private runtime metrics', () => {
  it('keeps fixed histogram buckets and resets the reporting window', () => {
    const histogram = new LatencyHistogram();
    for (const value of [0, 5, 5001]) histogram.observe(value);
    histogram.observe(100, true);
    histogram.observe(NaN);
    const snapshot = histogram.take();
    expect(snapshot).toMatchObject({ count: 4, errors: 1, maximumMs: 5001 });
    expect(snapshot.buckets).toHaveLength(11);
    expect(snapshot.buckets.reduce((sum, count) => sum + count, 0)).toBe(4);
    expect(histogram.take().count).toBe(0);
  });

  it('uses one bounded default pool configuration and rejects unsafe overrides', () => {
    expect(databasePoolOptions(new ConfigService({}))).toEqual({ max: 10, connectionTimeoutMillis: 5000, idleTimeoutMillis: 30000 });
    expect(databasePoolOptions(new ConfigService({ DB_POOL_MAX: '4' })).max).toBe(4);
    for (const value of ['0', '31', '-1', '2.5', '', 'secret-canary']) {
      expect(() => databasePoolOptions(new ConfigService({ DB_POOL_MAX: value }))).toThrow('Invalid DB_POOL_MAX configuration');
    }
    expect(() => databasePoolOptions(new ConfigService({ DB_POOL_CONNECTION_TIMEOUT_MS: '0' }))).toThrow();
  });

  it('observes driver successes and failures while preserving results and errors', async () => {
    const histogram = new LatencyHistogram();
    const failure = new Error('secret-query-canary');
    const driver = { queryRaw: vi.fn(async () => ({ columnNames: [], columnTypes: [], rows: [] })),
      executeRaw: vi.fn(async () => { throw failure; }) };
    measureDatabaseQueries(driver, histogram);
    await expect(driver.queryRaw()).resolves.toMatchObject({ rows: [] });
    await expect(driver.executeRaw()).rejects.toBe(failure);
    expect(histogram.take()).toMatchObject({ count: 2, errors: 1 });
  });

  it('reports private aggregates without request data and cleans its timer on shutdown', () => {
    vi.useFakeTimers();
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    const prisma = { takeDatabaseMetrics: () => ({ count: 0, pool: { total: 0, waiting: 0 } }) } as unknown as PrismaService;
    const metrics = new RuntimeMetricsService(prisma);
    const response = new EventEmitter() as unknown as Response;
    response.statusCode = 200;
    Object.defineProperty(response, 'writableFinished', { value: true });
    metrics.onModuleInit();
    metrics.observeRequest({ url: '/secret-canary' } as Request, response, () => {});
    response.emit('finish'); response.emit('close');
    metrics.report();
    const serialized = String(log.mock.calls[0][0]);
    expect(JSON.parse(serialized)).toMatchObject({ kind: 'runtime_metrics', activeRequests: 0, http: { count: 1, errors: 0 } });
    expect(serialized).not.toContain('secret-canary');
    metrics.onModuleDestroy();
    expect(vi.getTimerCount()).toBe(0);
  });
});
