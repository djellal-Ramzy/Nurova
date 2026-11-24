import type { Prisma, PrismaClient } from '@prisma/client';
import {
  OWNER_ROLE_KEY,
  PERMISSION_DEFINITIONS,
  SYSTEM_ROLES,
  type PermissionKey,
} from '@nuvora/contracts';

export type AccessControlSeedResult = {
  createdPermissions: PermissionKey[];
  createdRoles: string[];
  grantedPairs: number;
};

type RoleGrant = { roleId: string; permissionKey: PermissionKey };

/**
 * Idempotent RBAC seed.
 *
 * - Permissions missing from the database are created; existing ones are kept.
 * - System roles missing from the database are created with their default
 *   permissions. Existing roles keep whatever an administrator configured:
 *   only permissions introduced by *this* run are added to their defaults.
 * - The owner role is always re-synchronised to hold every permission.
 * - Nothing is ever revoked or deleted by the seed.
 */
export const seedAccessControl = async (prisma: PrismaClient): Promise<AccessControlSeedResult> =>
  prisma.$transaction(async (tx) => {
    const existingPermissionKeys = new Set(
      (await tx.permission.findMany({ select: { key: true } })).map(({ key }) => key),
    );
    const missingPermissions = PERMISSION_DEFINITIONS.filter(
      ({ key }) => !existingPermissionKeys.has(key),
    );
    await tx.permission.createMany({
      data: missingPermissions.map(({ key, group }) => ({ key, group })),
      skipDuplicates: true,
    });
    const createdPermissions = missingPermissions.map(({ key }) => key);

    const existingRoleKeys = new Set(
      (await tx.role.findMany({ select: { key: true } })).map(({ key }) => key),
    );
    const roles = await Promise.all(
      SYSTEM_ROLES.map(async (definition) => ({
        definition,
        isNew: !existingRoleKeys.has(definition.key),
        role: await tx.role.upsert({
          where: { key: definition.key },
          create: { key: definition.key, name: definition.name, isSystem: true },
          update: { isSystem: true },
        }),
      })),
    );

    const grants: RoleGrant[] = roles.flatMap(({ definition, isNew, role }) => {
      const keys =
        definition.key === OWNER_ROLE_KEY || isNew
          ? definition.defaultPermissions
          : definition.defaultPermissions.filter((key) => createdPermissions.includes(key));
      return keys.map((permissionKey) => ({ roleId: role.id, permissionKey }));
    });

    const grantedPairs = await grantPermissions(tx, grants);

    return {
      createdPermissions,
      createdRoles: roles.filter(({ isNew }) => isNew).map(({ role }) => role.key),
      grantedPairs,
    };
  });

const grantPermissions = async (
  tx: Prisma.TransactionClient,
  grants: readonly RoleGrant[],
): Promise<number> => {
  if (!grants.length) return 0;
  const permissions = await tx.permission.findMany({ select: { id: true, key: true } });
  const permissionIdByKey = new Map(permissions.map(({ id, key }) => [key, id]));
  const { count } = await tx.rolePermission.createMany({
    data: grants.flatMap(({ roleId, permissionKey }) => {
      const permissionId = permissionIdByKey.get(permissionKey);
      return permissionId ? [{ roleId, permissionId }] : [];
    }),
    skipDuplicates: true,
  });
  return count;
};

export type OwnerBootstrapInput = {
  email: string;
  fullName: string;
  /** Argon2id hash. The plain password never reaches this module. */
  passwordHash: string;
};

export type OwnerBootstrapResult =
  { status: 'created'; userId: string } | { status: 'owner_exists' } | { status: 'email_taken' };

export const hasActiveOwner = async (prisma: PrismaClient): Promise<boolean> =>
  Boolean(
    await prisma.user.findFirst({
      where: { deletedAt: null, role: { key: OWNER_ROLE_KEY } },
      select: { id: true },
    }),
  );

/**
 * Creates the first owner account, once. Never modifies an existing account
 * and never runs when an owner already exists, so re-running the seed cannot
 * reset production credentials.
 */
export const bootstrapOwner = async (
  prisma: PrismaClient,
  input: OwnerBootstrapInput,
): Promise<OwnerBootstrapResult> =>
  prisma.$transaction(async (tx) => {
    const existingOwner = await tx.user.findFirst({
      where: { deletedAt: null, role: { key: OWNER_ROLE_KEY } },
      select: { id: true },
    });
    if (existingOwner) return { status: 'owner_exists' };

    const emailTaken = await tx.user.findUnique({
      where: { email: input.email },
      select: { id: true },
    });
    if (emailTaken) return { status: 'email_taken' };

    const ownerRole = await tx.role.findUniqueOrThrow({ where: { key: OWNER_ROLE_KEY } });
    const user = await tx.user.create({
      data: {
        email: input.email,
        fullName: input.fullName,
        passwordHash: input.passwordHash,
        roleId: ownerRole.id,
      },
      select: { id: true },
    });
    await tx.auditLog.create({
      data: {
        actorType: 'system',
        action: 'user.owner_bootstrapped',
        entityType: 'user',
        entityId: user.id,
        after: { email: input.email, fullName: input.fullName, roleKey: OWNER_ROLE_KEY },
      },
    });
    return { status: 'created', userId: user.id };
  });
