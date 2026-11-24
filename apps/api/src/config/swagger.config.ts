import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

export const API_DOCS_PATH = 'docs';

export const swaggerConfig = new DocumentBuilder()
  .setTitle('NUVORA API')
  .setDescription('REST API for the NUVORA single-store e-commerce platform.')
  .setVersion('1.0')
  .addServer('http://localhost:3001', 'Local development')
  .addBearerAuth()
  .build();

/**
 * Serves Swagger UI at /docs. Must run before app.init(): Nest installs its
 * 404 handler during init, and routes added afterwards are never reached.
 */
export const setupApiDocs = (app: INestApplication): void => {
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup(API_DOCS_PATH, app, document);
};
