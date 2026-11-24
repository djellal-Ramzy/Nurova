import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import type { ValidatedEnvironment } from './config/env.config.js';

/**
 * HTTP pipeline shared by main.ts and the e2e tests, so tests exercise the
 * exact production configuration (prefix, cookies, validation, proxy trust).
 */
export const configureApp = (app: NestExpressApplication): void => {
  const config =
    app.get<ConfigService<ValidatedEnvironment, true>>(ConfigService);

  const trustProxy = config.get('TRUST_PROXY', { infer: true });
  if (trustProxy) app.set('trust proxy', trustProxy);

  app.setGlobalPrefix('api');
  app.enableVersioning();
  app.enableCors({
    origin: config
      .get('WEB_ORIGIN', { infer: true })
      .split(',')
      .map((origin) => origin.trim()),
    credentials: true,
  });

  app.use(cookieParser());
  app.use(helmet());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
};
