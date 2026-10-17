import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';

import { AppModule } from './app.module.js';
import { httpLogging } from './common/http-logging.middleware.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule,{rawBody:true});
  const config = app.get(ConfigService);
  const isProduction = config.get('NODE_ENV') === 'production';
  app.setGlobalPrefix('api');

  app.use(helmet({
    hsts: isProduction,
  }));
  app.use(cookieParser());
  app.use(httpLogging);

    app.enableCors({
      origin: config.getOrThrow<string>('FRONTEND_URL'),
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'Authorization', 'Idempotency-Key'],
      exposedHeaders: ['X-Request-Id'],
    });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  const port = config.getOrThrow<number>('PORT') ?? 3000;
  await app.listen(port);
}

await bootstrap();
