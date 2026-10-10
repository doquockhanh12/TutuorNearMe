import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';

import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);
  const isProduction = config.get('NODE_ENV') === 'production';
  app.setGlobalPrefix('api');

  app.use(helmet({
    hsts: isProduction,
  }));
  app.use(cookieParser());

   if (!isProduction) {
    app.enableCors({
      origin: config.getOrThrow<string>('FRONTEND_URL'),
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
    });
  }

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