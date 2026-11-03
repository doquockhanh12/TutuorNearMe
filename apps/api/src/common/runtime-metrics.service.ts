import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import type { NextFunction, Request, Response } from 'express';
import { PrismaService } from '../prisma/prisma.service.js';
import { LatencyHistogram } from './latency-histogram.js';

@Injectable()
export class RuntimeMetricsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RuntimeMetricsService.name);
  private readonly http = new LatencyHistogram();
  private readonly lag = monitorEventLoopDelay({ resolution: 20 });
  private timer?: ReturnType<typeof setInterval>;
  private previousCpu = process.cpuUsage();
  private previousTime = performance.now();
  private activeRequests = 0;
  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    this.lag.enable();
    this.timer = setInterval(() => this.report(), 60_000);
    this.timer.unref();
  }

  observeRequest(_req: Request, res: Response, next: NextFunction) {
    const started = performance.now();
    this.activeRequests++;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      this.activeRequests--;
      this.http.observe(performance.now() - started, res.statusCode >= 500 || !res.writableFinished);
    };
    res.once('finish', finish);
    res.once('close', finish);
    next();
  }

  report() {
    const now = performance.now(), cpu = process.cpuUsage(), memory = process.memoryUsage();
    const intervalMs = Math.max(now - this.previousTime, 1);
    const cpuPercent = (cpu.user - this.previousCpu.user + cpu.system - this.previousCpu.system) / (intervalMs * 10);
    this.previousCpu = cpu;
    this.previousTime = now;
    this.logger.log(JSON.stringify({ kind: 'runtime_metrics', intervalMs,
      cpuPercent, rssBytes: memory.rss, heapUsedBytes: memory.heapUsed, externalBytes: memory.external,
      eventLoopP95Ms: this.lag.percentile(95) / 1e6, eventLoopMaxMs: this.lag.max / 1e6,
      activeRequests: this.activeRequests, http: this.http.take(), database: this.prisma.takeDatabaseMetrics() }));
    this.lag.reset();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    this.lag.disable();
  }
}
