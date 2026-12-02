import { Controller, Get } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Authenticated, CustomerAuthenticated, Public, RequirePermissions } from './decorators.js';
import { resolveRouteAccess } from './route-access.js';

@Controller('declared')
class DeclaredController {
  @Get('open')
  @Public()
  open(): void {}

  @Get('needs')
  @RequirePermissions('users.read')
  needs(): void {}

  @Get('mine')
  @Authenticated()
  mine(): void {}

  @Get('nothing')
  nothing(): void {}

  @Get('both')
  @Public()
  @RequirePermissions('users.read')
  both(): void {}

  @Get('shopper')
  @CustomerAuthenticated()
  shopper(): void {}

  @Get('shopper-and-staff')
  @CustomerAuthenticated()
  @Authenticated()
  shopperAndStaff(): void {}
}

@Controller('guarded')
@RequirePermissions('roles.read')
class GuardedController {
  @Get('list')
  list(): void {}

  @Get('edit')
  @RequirePermissions('roles.manage')
  edit(): void {}

  @Get('me')
  @Authenticated()
  me(): void {}
}

const reflector = new Reflector();

const accessOf = (controller: new () => object, method: string) => {
  const handler: unknown = Reflect.get(controller.prototype, method);
  if (typeof handler !== 'function') throw new Error(`no handler ${method}`);
  return resolveRouteAccess(reflector, handler, controller);
};

describe('resolveRouteAccess', () => {
  it.each([
    { method: 'open', expected: { kind: 'public' } },
    { method: 'needs', expected: { kind: 'permissions', required: ['users.read'] } },
    { method: 'mine', expected: { kind: 'authenticated' } },
    { method: 'nothing', expected: { kind: 'undeclared' } },
    { method: 'both', expected: { kind: 'conflicting' } },
    { method: 'shopper', expected: { kind: 'customer' } },
    { method: 'shopperAndStaff', expected: { kind: 'conflicting' } },
  ])('DeclaredController.$method → $expected.kind', ({ method, expected }) => {
    expect(accessOf(DeclaredController, method)).toEqual(expected);
  });

  it('inherits a class-level requirement', () => {
    expect(accessOf(GuardedController, 'list')).toEqual({ kind: 'permissions', required: ['roles.read'] });
  });

  it('combines class and method requirements (both needed)', () => {
    expect(accessOf(GuardedController, 'edit')).toEqual({
      kind: 'permissions',
      required: expect.arrayContaining(['roles.read', 'roles.manage']),
    });
  });

  it('flags @Authenticated() under a class-level permission as conflicting', () => {
    expect(accessOf(GuardedController, 'me')).toEqual({ kind: 'conflicting' });
  });
});
