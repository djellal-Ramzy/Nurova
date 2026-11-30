import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { requestContextMiddleware } from './common/request-context/request-context.js';
import { NodeEnv, type ValidatedEnvironment } from './config/env.config.js';
import { setupApiDocs } from './config/swagger.config.js';
import { WEBHOOK_PATH_PREFIX } from './modules/shipments/shipping-webhooks.controller.js';

/** Carrier webhook calls are small status messages. */
const WEBHOOK_BODY_LIMIT = '256kb';

export type AppSetupOptions = {
  /** Overrides API_DOCS_ENABLED (tests). */
  apiDocsEnabled?: boolean;
};

/**
 * HTTP pipeline shared by main.ts and the e2e tests, so tests exercise the
 * exact production configuration (prefix, cookies, validation, proxy trust).
 */
export const configureApp = (
  app: NestExpressApplication,
  options: AppSetupOptions = {},
): void => {
  const config =
    app.get<ConfigService<ValidatedEnvironment, true>>(ConfigService);
  const isProduction =
    config.get('NODE_ENV', { infer: true }) === NodeEnv.Production;
  const apiDocsEnabled =
    options.apiDocsEnabled ??
    config.get('API_DOCS_ENABLED', { infer: true }) ??
    !isProduction;

  const trustProxy = config.get('TRUST_PROXY', { infer: true });
  if (trustProxy) app.set('trust proxy', trustProxy);
  else if (isProduction) {
    // Behind a reverse proxy every client would share the proxy's IP: one
    // rate-limit budget and one lockout counter for all staff and visitors.
    new Logger('Bootstrap').warn(
      'TRUST_PROXY is not set: client IPs come from the TCP connection. Set it when running behind a reverse proxy or load balancer.',
    );
  }

  app.setGlobalPrefix('api');
  app.enableVersioning();
  app.enableCors({
    origin: config
      .get('WEB_ORIGIN', { infer: true })
      .split(',')
      .map((origin) => origin.trim()),
    credentials: true,
  });

  // Carrier webhooks keep their exact bytes (signatures are computed on them); registered before
  // Nest's JSON parser, which then leaves these requests alone.
  app.useBodyParser('raw', { type: (request) => (request.url ?? '').startsWith(WEBHOOK_PATH_PREFIX), limit: WEBHOOK_BODY_LIMIT });

  // First, so everything after it (guards, services, the audit log) sees the request id.
  app.use(requestContextMiddleware);
  app.use(cookieParser());
  app.use(helmet());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  if (apiDocsEnabled) setupApiDocs(app);
};
