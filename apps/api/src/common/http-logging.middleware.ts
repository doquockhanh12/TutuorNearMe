import { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

const logger = new Logger('HTTP');

export function httpLogging(req: Request, res: Response, next: NextFunction) {
  const requestId = randomUUID();
  const started = process.hrtime.bigint();
  res.setHeader('X-Request-Id', requestId);
  res.once('finish', () => {
    const route: unknown = req.route;
    const path = route && typeof route === 'object' && 'path' in route && typeof route.path === 'string'
      ? route.path.slice(0, 160) : 'unmatched';
    // Log declared route patterns only; never bodies, query strings, headers or raw errors.
    logger.log(JSON.stringify({ requestId, method: req.method.slice(0, 16), route: path, statusCode: res.statusCode,
      durationMs: Number(process.hrtime.bigint() - started) / 1e6 }));
  });
  next();
}
