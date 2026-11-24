import { METHOD_METADATA, MODULE_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { AUTHENTICATED_KEY, IS_PUBLIC_KEY, REQUIRED_PERMISSIONS_KEY } from './decorators.js';

/**
 * Fail-safe check over the whole application: every route must say who may
 * call it. A route with none of the three markers would be reachable by any
 * signed-in staff member, which is how POST /products slipped through.
 */

type Constructor = abstract new (...args: never[]) => unknown;
type ModuleRef = Constructor | { module: Constructor; imports?: unknown[]; controllers?: Constructor[] };

const ACCESS_MARKERS = [IS_PUBLIC_KEY, REQUIRED_PERMISSIONS_KEY, AUTHENTICATED_KEY] as const;

/** Values the app's env validation requires; real ones are never needed to read decorator metadata. */
const PLACEHOLDER_ENV: Readonly<Record<string, string>> = {
  DATABASE_URL: 'postgresql://placeholder@localhost:5432/placeholder',
  JWT_ACCESS_SECRET: 'placeholder-access-secret-at-least-32-chars',
  JWT_REFRESH_SECRET: 'placeholder-refresh-pepper-at-least-32-chars',
};

const isConstructor = (value: unknown): value is Constructor => typeof value === 'function';

const asModuleRef = (value: unknown): ModuleRef | null => {
  if (isConstructor(value)) return value;
  if (typeof value === 'object' && value !== null && 'module' in value && isConstructor(value.module)) {
    return value as ModuleRef; // narrowed: an object carrying a module class (a DynamicModule)
  }
  return null;
};

const metadataList = (key: string, target: Constructor): unknown[] => {
  const value: unknown = Reflect.getMetadata(key, target);
  return Array.isArray(value) ? value : [];
};

const collectControllers = (ref: ModuleRef, seen: Set<Constructor>): Constructor[] => {
  const moduleClass = isConstructor(ref) ? ref : ref.module;
  if (seen.has(moduleClass)) return [];
  seen.add(moduleClass);
  const dynamicImports = isConstructor(ref) ? [] : (ref.imports ?? []);
  const dynamicControllers = isConstructor(ref) ? [] : (ref.controllers ?? []);
  const imports = [...metadataList(MODULE_METADATA.IMPORTS, moduleClass), ...dynamicImports]
    .map(asModuleRef)
    .filter((entry): entry is ModuleRef => entry !== null);
  const controllers = [...metadataList(MODULE_METADATA.CONTROLLERS, moduleClass), ...dynamicControllers].filter(
    isConstructor,
  );
  return [...controllers, ...imports.flatMap((entry) => collectControllers(entry, seen))];
};

const hasAccessMarker = (target: object): boolean =>
  ACCESS_MARKERS.some((key) => Reflect.getMetadata(key, target) !== undefined);

const routeHandlers = (controller: Constructor): Array<{ name: string; handler: object }> =>
  Object.getOwnPropertyNames(controller.prototype)
    .filter((name) => name !== 'constructor')
    .map((name) => ({ name, handler: Object.getOwnPropertyDescriptor(controller.prototype, name)?.value }))
    .filter((entry): entry is { name: string; handler: object } => typeof entry.handler === 'function')
    .filter(({ handler }) => Reflect.getMetadata(METHOD_METADATA, handler) !== undefined);

describe('route access declarations', () => {
  let controllers: Constructor[];

  beforeAll(async () => {
    Object.entries(PLACEHOLDER_ENV).forEach(([key, value]) => {
      process.env[key] ??= value;
    });
    const { AppModule } = await import('../../app.module.js');
    controllers = collectControllers(AppModule, new Set());
  });

  it('finds the application controllers', () => {
    expect(controllers.map((controller) => controller.name)).toEqual(
      expect.arrayContaining(['AuthController', 'UsersController', 'RolesController', 'ProductsController']),
    );
  });

  it('gives every route @Public(), @RequirePermissions() or @Authenticated()', () => {
    const undeclared = controllers.flatMap((controller) =>
      hasAccessMarker(controller)
        ? []
        : routeHandlers(controller)
            .filter(({ handler }) => !hasAccessMarker(handler))
            .map(({ name, handler }) => {
              const path: unknown = Reflect.getMetadata(PATH_METADATA, handler);
              return `${controller.name}.${name} (${String(path)})`;
            }),
    );
    expect(undeclared).toEqual([]);
  });
});
