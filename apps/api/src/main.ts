import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';

const DEFAULT_API_PORT = 3001;

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const port = Number(process.env.API_PORT ?? DEFAULT_API_PORT);

  // Also mounts the API docs when API_DOCS_ENABLED (default: off in production).
  configureApp(app);

  await app.listen(port);
  console.log(`NUVORA API listening at http://localhost:${port}`);
}

void bootstrap();
