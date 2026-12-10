import { MediaStorage } from '../../src/modules/media/media-storage.js';
import { FakeMediaStorage } from './fake-media-storage.js';
import { HttpStatus, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { hash } from '@node-rs/argon2';
import {
  AUTH_CSRF_HEADER,
  type AccessTokenResponse,
  type SystemRoleKey,
} from '@nuvora/contracts';
import { ARGON2ID_PARAMS, seedAccessControl } from '@nuvora/database';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { configureApp, type AppSetupOptions } from '../../src/app.setup.js';
import { AuthSettings } from '../../src/common/security/auth-settings.js';
import type { ValidatedEnvironment } from '../../src/config/env.config.js';
import { PrismaService } from '../../src/database/prisma.service.js';
import { EmailTransport } from '../../src/modules/email/email-transport.js';
import { GoogleOidc } from '../../src/modules/google/google-oidc.js';
import { MemoryEmailTransport } from './memory-email.transport.js';
import { ownerPrisma } from './owner-prisma.js';

export const DEFAULT_PASSWORD = 'Sturdy-Lantern-2026!';

export { ownerPrisma } from './owner-prisma.js';

export type TestContext = {
  app: INestApplication<App>;
  prisma: PrismaService;
  /** Every e-mail the dispatcher delivered during the test. */
  mail: MemoryEmailTransport;
};

/** Settings are read once at bootstrap, so per-test tweaks go through a provider override. */
export const createTestApp = async (
  settingsOverrides: Partial<AuthSettings> = {},
  appOptions: AppSetupOptions = {},
  /** Test doubles for external providers; Google stays off (404) unless one is given. */
  doubles: { google?: GoogleOidc; media?: MediaStorage } = {},
): Promise<TestContext> => {
  const mail = new MemoryEmailTransport();
  const moduleRef = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(AuthSettings)
    .useFactory({
      factory: (config: ConfigService<ValidatedEnvironment, true>) =>
        Object.assign(new AuthSettings(config), settingsOverrides),
      inject: [ConfigService],
    })
    .overrideProvider(EmailTransport)
    .useValue(mail)
    // Never a real Cloudinary account: the in-memory fake unless the test brings its own.
    .overrideProvider(MediaStorage)
    .useValue(doubles.media ?? new FakeMediaStorage());
  const withDoubles = doubles.google ? moduleRef.overrideProvider(GoogleOidc).useValue(doubles.google) : moduleRef;
  const compiled = await withDoubles.compile();
  const app = compiled.createNestApplication<NestExpressApplication>();
  configureApp(app, appOptions);
  await app.init();
  return {
    app: app as unknown as INestApplication<App>,
    prisma: app.get(PrismaService),
    mail,
  }; // NestExpressApplication is an INestApplication
};

/**
 * Wipes identity tables and re-seeds RBAC. audit_logs refuses TRUNCATE by
 * trigger (migration 0003); only the table owner may suspend that trigger,
 * which is why this runs on the owner connection and never in the app.
 */
export const resetDatabase = async (_appClient?: PrismaService): Promise<void> => {
  const prisma = ownerPrisma();
  const toggle = (action: 'DISABLE' | 'ENABLE') =>
    APPEND_ONLY_TABLES.map((table) =>
      prisma.$executeRawUnsafe(`ALTER TABLE ${table} ${action} TRIGGER ${table}_no_truncate`),
    );
  await prisma.$transaction([
    ...toggle('DISABLE'),
    // CASCADE also empties what references users or customer accounts (stock movements, order history,
    // customer sessions, addresses, consents, account tokens, orders).
    prisma.$executeRawUnsafe(
      'TRUNCATE TABLE audit_logs, sessions, role_permissions, users, roles, permissions, customer_accounts, customers, products, categories, attribute_definitions, tags, carts, cloudinary_uploads, integration_credentials, outbox_messages, pages, homepage_sections, discounts RESTART IDENTITY CASCADE',
    ),
    ...toggle('ENABLE'),
  ]);
  await seedAccessControl(prisma);
};

/** Tables guarded against TRUNCATE by migration 0003. */
const APPEND_ONLY_TABLES = ['audit_logs', 'stock_movements', 'order_status_history', 'account_consents'] as const;

const passwordHashCache = new Map<string, Promise<string>>();
const hashOnce = async (password: string): Promise<string> => {
  const cached =
    passwordHashCache.get(password) ?? hash(password, ARGON2ID_PARAMS);
  passwordHashCache.set(password, cached);
  return cached;
};

export type TestUser = {
  id: string;
  email: string;
  password: string;
  roleId: string;
};

export const createUser = async (
  prisma: PrismaService,
  input: {
    roleKey: SystemRoleKey;
    email: string;
    password?: string;
    isActive?: boolean;
    deletedAt?: Date | null;
    totpEnabled?: boolean;
  },
): Promise<TestUser> => {
  const password = input.password ?? DEFAULT_PASSWORD;
  const role = await prisma.role.findUniqueOrThrow({
    where: { key: input.roleKey },
  });
  const user = await prisma.user.create({
    data: {
      email: input.email,
      fullName: `Test ${input.roleKey}`,
      passwordHash: await hashOnce(password),
      roleId: role.id,
      isActive: input.isActive ?? true,
      deletedAt: input.deletedAt ?? null,
      totpEnabled: input.totpEnabled ?? false,
    },
  });
  return { id: user.id, email: user.email, password, roleId: role.id };
};

export const roleIdOf = async (
  prisma: PrismaService,
  key: SystemRoleKey,
): Promise<string> =>
  (await prisma.role.findUniqueOrThrow({ where: { key } })).id;

/** Cookies from Set-Cookie headers, keyed by name (last value wins). */
export const parseSetCookies = (
  response: request.Response,
): Map<string, string> => {
  const header: unknown = response.headers['set-cookie'];
  const lines = Array.isArray(header)
    ? header.filter((line): line is string => typeof line === 'string')
    : [];
  return new Map(
    lines.map((line) => {
      const [pair = ''] = line.split(';');
      const separator = pair.indexOf('=');
      return [
        pair.slice(0, separator),
        decodeURIComponent(pair.slice(separator + 1)),
      ];
    }),
  );
};

export type BrowserSession = {
  accessToken: string;
  refreshToken: string;
  csrfToken: string;
  body: AccessTokenResponse;
};

export const REFRESH_COOKIE = 'nv_rt';
export const CSRF_COOKIE = 'nv_csrf';

export const sessionFrom = (response: request.Response): BrowserSession => {
  const cookies = parseSetCookies(response);
  const body = response.body as AccessTokenResponse; // shape asserted by the calling test
  return {
    accessToken: body.accessToken,
    refreshToken: cookies.get(REFRESH_COOKIE) ?? '',
    csrfToken: cookies.get(CSRF_COOKIE) ?? '',
    body,
  };
};

export const login = async (
  app: INestApplication<App>,
  credentials: { email: string; password: string },
): Promise<BrowserSession> => {
  const response = await request(app.getHttpServer())
    .post('/api/auth/login')
    .send({ email: credentials.email, password: credentials.password })
    .expect(HttpStatus.OK);
  return sessionFrom(response);
};

/** POST /auth/refresh exactly as a browser would send it. */
export const refresh = (
  app: INestApplication<App>,
  session: Pick<BrowserSession, 'refreshToken' | 'csrfToken'>,
): request.Test =>
  request(app.getHttpServer())
    .post('/api/auth/refresh')
    .set('Cookie', [
      `${REFRESH_COOKIE}=${session.refreshToken}`,
      `${CSRF_COOKIE}=${session.csrfToken}`,
    ])
    .set(AUTH_CSRF_HEADER, session.csrfToken);

export const bearer = (session: Pick<BrowserSession, 'accessToken'>): string =>
  `Bearer ${session.accessToken}`;
