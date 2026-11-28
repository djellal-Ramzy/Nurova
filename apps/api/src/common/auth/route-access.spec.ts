import { METHOD_METADATA, MODULE_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { Reflector } from '@nestjs/core';
import { resolveRouteAccess } from './route-access.js';

/**
 * Whole-application check: every route must declare exactly one kind of
 * access. PermissionsGuard already refuses undeclared routes at runtime; this
 * test catches them before they ship. It walks the real module graph of
 * AppModule from Nest metadata, without starting the app.
 */

type Constructor = abstract new (...args: never[]) => unknown;
type DynamicModuleRef = { module: Constructor; imports?: unknown[]; controllers?: unknown[] };
type ModuleRef = Constructor | DynamicModuleRef;

/** Values the app's env validation requires; real ones are never needed to read decorator metadata. */
/** Importing the whole AppModule is slow when every spec file loads at once. */
const APP_IMPORT_TIMEOUT_MS = 60_000;

const PLACEHOLDER_ENV: Readonly<Record<string, string>> = {
  DATABASE_URL: 'postgresql://placeholder@localhost:5432/placeholder',
  JWT_ACCESS_SECRET: 'placeholder-access-secret-at-least-32-chars',
  JWT_REFRESH_SECRET: 'placeholder-refresh-pepper-at-least-32-chars',
};

const isConstructor = (value: unknown): value is Constructor => typeof value === 'function';

const isDynamicModule = (value: unknown): value is DynamicModuleRef =>
  typeof value === 'object' && value !== null && 'module' in value && isConstructor(value.module);

const isForwardRef = (value: unknown): value is { forwardRef: () => unknown } =>
  typeof value === 'object' && value !== null && 'forwardRef' in value && typeof value.forwardRef === 'function';

/** Resolves one entry of a module's `imports`; fails loudly on a shape it does not know. */
const resolveImport = async (entry: unknown): Promise<ModuleRef> => {
  const value: unknown = entry instanceof Promise ? await entry : entry;
  if (isForwardRef(value)) return resolveImport(value.forwardRef());
  if (isConstructor(value) || isDynamicModule(value)) return value;
  throw new Error(`Unrecognised module import: ${String(value)}`);
};

const metadataList = (key: string, target: Constructor): unknown[] => {
  const value: unknown = Reflect.getMetadata(key, target);
  return Array.isArray(value) ? value : [];
};

const collectControllers = async (ref: ModuleRef, seen: Set<Constructor>): Promise<Constructor[]> => {
  const moduleClass = isConstructor(ref) ? ref : ref.module;
  if (seen.has(moduleClass)) return [];
  seen.add(moduleClass);
  const dynamic: Partial<DynamicModuleRef> = isConstructor(ref) ? {} : ref;
  const imports = await Promise.all(
    [...metadataList(MODULE_METADATA.IMPORTS, moduleClass), ...(dynamic.imports ?? [])].map(resolveImport),
  );
  const controllers = [...metadataList(MODULE_METADATA.CONTROLLERS, moduleClass), ...(dynamic.controllers ?? [])].filter(
    isConstructor,
  );
  const nested = await Promise.all(imports.map((entry) => collectControllers(entry, seen)));
  return [...controllers, ...nested.flat()];
};

/** A prototype and its ancestors, stopping before Object.prototype. */
const prototypeChain = (prototype: unknown): object[] =>
  typeof prototype !== 'object' || prototype === null || prototype === Object.prototype
    ? []
    : [prototype, ...prototypeChain(Object.getPrototypeOf(prototype))];

/** Own and inherited route handlers. */
const routeHandlers = (controller: Constructor): Array<{ name: string; handler: object }> => {
  const prototypes = prototypeChain(controller.prototype);
  const names = [...new Set(prototypes.flatMap((prototype) => Object.getOwnPropertyNames(prototype)))];
  return names
    .filter((name) => name !== 'constructor')
    .map((name): { name: string; handler: unknown } => ({ name, handler: Reflect.get(controller.prototype, name) }))
    .filter((entry): entry is { name: string; handler: object } => typeof entry.handler === 'function')
    .filter(({ handler }) => Reflect.getMetadata(METHOD_METADATA, handler) !== undefined);
};

describe('route access declarations', () => {
  const reflector = new Reflector();
  let controllers: Constructor[];

  beforeAll(async () => {
    Object.entries(PLACEHOLDER_ENV).forEach(([key, value]) => {
      process.env[key] ??= value;
    });
    const { AppModule } = await import('../../app.module.js');
    controllers = await collectControllers(AppModule, new Set());
  }, APP_IMPORT_TIMEOUT_MS);

  it('finds the application controllers', () => {
    expect(controllers.map((controller) => controller.name)).toEqual(
      expect.arrayContaining([
        'AppController',
        'AuthController',
        'HealthController',
        'PermissionsController',
        'ProductsController',
        'RolesController',
        'SessionsController',
        'UsersController',
      ]),
    );
  });

  it('gives every route exactly one of @Public(), @RequirePermissions() or @Authenticated()', () => {
    const invalid = controllers.flatMap((controller) =>
      routeHandlers(controller)
        .map(({ name, handler }) => ({ name, handler, access: resolveRouteAccess(reflector, handler, controller) }))
        .filter(({ access }) => access.kind === 'undeclared' || access.kind === 'conflicting')
        .map(({ name, handler, access }) => {
          const path: unknown = Reflect.getMetadata(PATH_METADATA, handler);
          return `${controller.name}.${name} (${String(path)}): ${access.kind}`;
        }),
    );
    expect(invalid).toEqual([]);
  });
});
