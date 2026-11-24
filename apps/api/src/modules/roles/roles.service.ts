import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  isPermissionKey,
  OWNER_ROLE_KEY,
  PERMISSION_DEFINITIONS,
  type PermissionKey,
  type PermissionResponse,
  type RoleResponse,
} from '@nuvora/contracts';
import type { Prisma } from '@nuvora/database';
import {
  actorDominatesRole,
  missingPermissions,
} from '../../common/auth/access-policy.js';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import type { RequestMetadata } from '../../common/auth/decorators.js';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { UpdateRolePermissionsDto } from './dto/update-role-permissions.dto.js';

const ROLE_SELECT = {
  id: true,
  key: true,
  name: true,
  isSystem: true,
  createdAt: true,
  updatedAt: true,
  permissions: { select: { permission: { select: { key: true } } } },
  _count: { select: { users: { where: { deletedAt: null } } } },
} as const satisfies Prisma.RoleSelect;

type RoleRecord = Prisma.RoleGetPayload<{ select: typeof ROLE_SELECT }>;

const DESCRIPTION_BY_KEY = new Map(
  PERMISSION_DEFINITIONS.map((entry) => [entry.key, entry.description]),
);

const permissionKeysOf = (role: RoleRecord): PermissionKey[] =>
  role.permissions
    .map(({ permission }) => permission.key)
    .filter(isPermissionKey)
    .sort();

const toRoleResponse = (role: RoleRecord): RoleResponse => ({
  id: role.id,
  key: role.key,
  name: role.name,
  isSystem: role.isSystem,
  isProtected: role.key === OWNER_ROLE_KEY,
  permissions: permissionKeysOf(role),
  userCount: role._count.users,
  createdAt: role.createdAt.toISOString(),
  updatedAt: role.updatedAt.toISOString(),
});

/** Explicit bound for the permission-change write transaction. */
const TRANSACTION_TIMEOUT_MS = 10_000;
const TRANSACTION_OPTIONS = { timeout: TRANSACTION_TIMEOUT_MS } as const;

@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(): Promise<RoleResponse[]> {
    const roles = await this.prisma.role.findMany({
      select: ROLE_SELECT,
      orderBy: { createdAt: 'asc' },
    });
    return roles.map(toRoleResponse);
  }

  async get(roleId: string): Promise<RoleResponse> {
    return toRoleResponse(await this.findRole(roleId));
  }

  async listPermissions(): Promise<PermissionResponse[]> {
    const permissions = await this.prisma.permission.findMany({
      orderBy: [{ group: 'asc' }, { key: 'asc' }],
    });
    return permissions.flatMap(({ id, key, group }) =>
      isPermissionKey(key)
        ? [{ id, key, group, description: DESCRIPTION_BY_KEY.get(key) ?? key }]
        : [],
    );
  }

  /** Permissions of a role as stored, for privilege checks elsewhere. */
  async permissionKeys(
    roleId: string,
  ): Promise<{ key: string; permissions: PermissionKey[] } | null> {
    const role = await this.prisma.role.findUnique({
      where: { id: roleId },
      select: ROLE_SELECT,
    });
    return role ? { key: role.key, permissions: permissionKeysOf(role) } : null;
  }

  async updatePermissions(
    actor: AuthenticatedUser,
    roleId: string,
    change: UpdateRolePermissionsDto,
    meta: RequestMetadata,
  ): Promise<RoleResponse> {
    const role = await this.findRole(roleId);
    const grant = [...new Set(change.grant ?? [])];
    const revoke = [...new Set(change.revoke ?? [])];
    this.assertCanEdit(actor, role, grant, revoke);

    const permissions = await this.prisma.permission.findMany({
      where: { key: { in: [...grant, ...revoke] } },
      select: { id: true, key: true },
    });
    const idByKey = new Map(permissions.map(({ id, key }) => [key, id]));
    const unknown = [...grant, ...revoke].filter((key) => !idByKey.has(key));
    if (unknown.length) {
      throw new BadRequestException(
        `Permission(s) not provisioned: ${unknown.join(', ')}`,
      );
    }
    const idsOf = (keys: readonly PermissionKey[]): string[] =>
      keys.flatMap((key) => idByKey.get(key) ?? []);

    const before = permissionKeysOf(role);
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.rolePermission.createMany({
        data: idsOf(grant).map((permissionId) => ({ roleId, permissionId })),
        skipDuplicates: true,
      });
      await tx.rolePermission.deleteMany({
        where: { roleId, permissionId: { in: idsOf(revoke) } },
      });
      // Touch the role so updatedAt reflects the permission change.
      await tx.role.update({
        where: { id: roleId },
        data: { name: role.name },
      });
      const result = await tx.role.findUniqueOrThrow({
        where: { id: roleId },
        select: ROLE_SELECT,
      });
      await this.audit.record(
        {
          actorId: actor.id,
          action: 'role.permissions_changed',
          entityType: 'role',
          entityId: roleId,
          before: { permissions: before },
          after: {
            permissions: permissionKeysOf(result),
            granted: grant,
            revoked: revoke,
          },
          ipAddress: meta.ipAddress,
        },
        tx,
      );
      return result;
    }, TRANSACTION_OPTIONS);
    return toRoleResponse(updated);
  }

  private assertCanEdit(
    actor: AuthenticatedUser,
    role: RoleRecord,
    grant: readonly PermissionKey[],
    revoke: readonly PermissionKey[],
  ): void {
    if (role.key === OWNER_ROLE_KEY) {
      throw new ForbiddenException(
        'The owner role is protected and always holds every permission',
      );
    }
    if (actor.role.id === role.id) {
      throw new ForbiddenException(
        'You cannot change the permissions of your own role',
      );
    }
    if (
      !actorDominatesRole(actor, {
        key: role.key,
        permissions: permissionKeysOf(role),
      })
    ) {
      throw new ForbiddenException(
        'This role holds permissions you do not have',
      );
    }
    const notHeld = missingPermissions(actor, grant);
    if (notHeld.length) {
      throw new ForbiddenException(
        `You cannot grant permissions you do not hold: ${notHeld.join(', ')}`,
      );
    }
    const overlap = grant.filter((key) => revoke.includes(key));
    if (overlap.length) {
      throw new BadRequestException(
        `Cannot grant and revoke the same permission: ${overlap.join(', ')}`,
      );
    }
    if (!grant.length && !revoke.length) {
      throw new BadRequestException(
        'Nothing to change: provide "grant" and/or "revoke"',
      );
    }
  }

  private async findRole(roleId: string): Promise<RoleRecord> {
    const role = await this.prisma.role.findUnique({
      where: { id: roleId },
      select: ROLE_SELECT,
    });
    if (!role) throw new NotFoundException('Role not found');
    return role;
  }
}
