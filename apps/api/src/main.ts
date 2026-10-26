import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { ekycNfcBodyParser } from './identity/ekyc-nfc-body-parser.js';

import { AppModule } from './app.module.js';
import { httpLogging } from './common/http-logging.middleware.js';
import { applicationCorsOptions, trustedProxyConfig } from './auth/auth-security.config.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule,{rawBody:true});
  const config = app.get(ConfigService);
  const isProduction = config.get('NODE_ENV') === 'production';
  // Fail closed until the deployment supplies its exact trusted proxy IPs/CIDRs.
  app.getHttpAdapter().getInstance().set('trust proxy', trustedProxyConfig(config));
  app.setGlobalPrefix('api');
  app.use('/api/identity/verification/nfc/complete', ekycNfcBodyParser());

  app.use(helmet({
    hsts: isProduction,
  }));
  app.use(cookieParser());
  app.use(httpLogging);

  app.enableCors(applicationCorsOptions(config));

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
