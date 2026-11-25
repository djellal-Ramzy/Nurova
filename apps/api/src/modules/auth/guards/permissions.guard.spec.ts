import {
  Controller,
  ForbiddenException,
  Get,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PermissionKey } from '@nuvora/contracts';
import type { AuthenticatedUser } from '../../../common/auth/authenticated-user.js';
import {
  Authenticated,
  Public,
  RequirePermissions,
} from '../../../common/auth/decorators.js';
import type { PrismaService } from '../../../database/prisma.service.js';
import type { AuditService } from '../../audit/audit.service.js';
import { PermissionsGuard } from './permissions.guard.js';

@Controller('fixtures')
@RequirePermissions('users.read')
class FixtureController {
  @Get('read')
  read(): void {}

  @Get('write')
  @RequirePermissions('users.write')
  write(): void {}
}

@Controller('open')
class OpenController {
  @Get()
  @Public()
  open(): void {}
}

@Controller('account')
class AccountController {
  @Get()
  @Authenticated()
  mine(): void {}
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
  const request = {
    user,
    method: 'GET',
    path: `/api/fixtures/${handler}`,
    ip: '203.0.113.7',
    route: { path: `/api/fixtures/${handler}` },
  };
  return {
    getHandler: () => method,
    getClass: () => controller,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext; // minimal ExecutionContext for a unit test
};

describe('PermissionsGuard', () => {
  const recordSafely = vi.fn(async () => undefined);
  // Only recordSafely is used by the guard.
  const audit = { recordSafely } as unknown as AuditService;
  // No recent denial on record: every refusal in these tests is a first one.
  const prisma = { auditLog: { findFirst: vi.fn(async () => null) } } as unknown as PrismaService;
  const guard = new PermissionsGuard(new Reflector(), audit, prisma);

  beforeEach(() => {
    recordSafely.mockClear();
  });

  it('allows when the class-level permission is held', async () => {
    await expect(
      guard.canActivate(
        contextFor(FixtureController, 'read', userWith(['users.read'])),
      ),
    ).resolves.toBe(true);
  });

  it('combines class and method requirements (both needed)', async () => {
    const onlyWrite = contextFor(
      FixtureController,
      'write',
      userWith(['users.write']),
    );
    await expect(guard.canActivate(onlyWrite)).rejects.toThrow(
      ForbiddenException,
    );

    const both = contextFor(
      FixtureController,
      'write',
      userWith(['users.read', 'users.write']),
    );
    await expect(guard.canActivate(both)).resolves.toBe(true);
  });

  it('names the missing permission in the error', async () => {
    const context = contextFor(FixtureController, 'read', userWith([]));
    await expect(guard.canActivate(context)).rejects.toThrow(
      'Missing permission(s): users.read',
    );
  });

  it('audits a refusal with the route pattern and the missing permissions', async () => {
    const context = contextFor(FixtureController, 'read', userWith([]));
    await expect(guard.canActivate(context)).rejects.toThrow(
      ForbiddenException,
    );
    expect(recordSafely).toHaveBeenCalledWith({
      actorId: 'u',
      action: 'auth.access_denied',
      entityType: 'route',
      entityId: 'GET /api/fixtures/read',
      after: { missing: ['users.read'], sessionId: 's' },
      ipAddress: '203.0.113.7',
    });
  });

  it('still refuses with 403 when the audit lookup fails', async () => {
    const brokenPrisma = {
      auditLog: { findFirst: vi.fn(async () => Promise.reject(new Error('database down'))) },
    } as unknown as PrismaService; // only the dedup lookup is used
    const guardWithBrokenDb = new PermissionsGuard(new Reflector(), audit, brokenPrisma);
    await expect(
      guardWithBrokenDb.canActivate(contextFor(FixtureController, 'read', userWith([]))),
    ).rejects.toThrow(ForbiddenException);
  });

  it('does not audit allowed requests', async () => {
    await guard.canActivate(
      contextFor(FixtureController, 'read', userWith(['users.read'])),
    );
    expect(recordSafely).not.toHaveBeenCalled();
  });

  it('skips public routes', async () => {
    await expect(
      guard.canActivate(contextFor(OpenController, 'open', undefined)),
    ).resolves.toBe(true);
  });

  it('lets any signed-in user through @Authenticated() routes', async () => {
    await expect(
      guard.canActivate(contextFor(AccountController, 'mine', userWith([]))),
    ).resolves.toBe(true);
  });

  it('fails closed on a route that declares no access at all', async () => {
    await expect(
      guard.canActivate(contextFor(PlainController, 'any', userWith([]))),
    ).rejects.toThrow(ForbiddenException);
  });
});
