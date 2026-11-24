import {
  Controller,
  ForbiddenException,
  Get,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PermissionKey } from '@nuvora/contracts';
import type { AuthenticatedUser } from '../../../common/auth/authenticated-user.js';
import { Public, RequirePermissions } from '../../../common/auth/decorators.js';
import { PermissionsGuard } from './permissions.guard.js';

@Controller('fixtures')
@RequirePermissions('users.read')
class FixtureController {
  @Get('read')
  read(): void {}

  @Get('write')
  @RequirePermissions('users.write')
  write(): void {}

  @Get('open')
  @Public()
  open(): void {}
}

@Controller('plain')
class PlainController {
  @Get()
  any(): void {}
}

const userWith = (
  permissions: readonly PermissionKey[],
): AuthenticatedUser => ({
  id: 'u',
  email: 'u@nuvora.test',
  fullName: 'U',
  sessionId: 's',
  role: { id: 'r', key: 'custom', name: 'Custom' },
  isOwner: false,
  permissions: new Set(permissions),
});

const contextFor = (
  controller: new () => object,
  handler: string,
  user: AuthenticatedUser | undefined,
): ExecutionContext => {
  const prototype: unknown = controller.prototype;
  const method = (prototype as Record<string, () => void>)[handler]; // test fixture lookup by name
  return {
    getHandler: () => method,
    getClass: () => controller,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext; // minimal ExecutionContext for a unit test
};

describe('PermissionsGuard', () => {
  const guard = new PermissionsGuard(new Reflector());

  it('allows when the class-level permission is held', () => {
    expect(
      guard.canActivate(
        contextFor(FixtureController, 'read', userWith(['users.read'])),
      ),
    ).toBe(true);
  });

  it('combines class and method requirements (both needed)', () => {
    const onlyWrite = contextFor(
      FixtureController,
      'write',
      userWith(['users.write']),
    );
    expect(() => guard.canActivate(onlyWrite)).toThrow(ForbiddenException);

    const both = contextFor(
      FixtureController,
      'write',
      userWith(['users.read', 'users.write']),
    );
    expect(guard.canActivate(both)).toBe(true);
  });

  it('names the missing permission in the error', () => {
    const context = contextFor(FixtureController, 'read', userWith([]));
    expect(() => guard.canActivate(context)).toThrow(
      'Missing permission(s): users.read',
    );
  });

  it('skips public routes', () => {
    expect(
      guard.canActivate(contextFor(FixtureController, 'open', undefined)),
    ).toBe(true);
  });

  it('lets any authenticated user through routes without requirements', () => {
    expect(
      guard.canActivate(contextFor(PlainController, 'any', userWith([]))),
    ).toBe(true);
  });
});
