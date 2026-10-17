import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { backendEnvironment } from './runtime.mjs';
import { resolve } from 'node:path';

// This runner never loads application connection settings from the working tree's .env.
export async function startApi(ctx, port = 0, { browserOrigin } = {}) {
  if (process.cwd() !== resolve(ctx.artifactDir)) throw new Error('Start the isolated API through test:local:start or test:local:security');
  if (browserOrigin) {
    const origin = new URL(browserOrigin);
    if (origin.protocol !== 'http:' || origin.hostname !== '127.0.0.1' || origin.href !== `${origin.origin}/`) throw new Error('Browser test origin must be loopback HTTP');
  }
  const origin = browserOrigin || 'https://127.0.0.1:3300';
  Object.assign(process.env, await backendEnvironment(ctx), {
    NODE_ENV: browserOrigin ? 'development' : 'production',
    APP_ORIGIN: origin, FRONTEND_URL: origin,
  });
  const { AppModule } = await import('../../dist/app.module.js');
  const app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix('api');
  app.use(helmet());
  app.use(cookieParser());
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.enableCors({ origin, credentials: true });
  await app.listen(port, '127.0.0.1');
  return { app, base: await app.getUrl() };
}
