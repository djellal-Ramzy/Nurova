import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  isPermissionKey,
  OWNER_ROLE_KEY,
  type PaginatedResponse,
  type PermissionKey,
  type UserResponse,
} from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { normalizeEmail } from '@nuvora/validation';
import { actorDominatesRole } from '../../common/auth/access-policy.js';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import type { RequestMetadata } from '../../common/auth/decorators.js';
import { PasswordHasherService } from '../../common/security/password-hasher.service.js';
import { PasswordPolicyService } from '../../common/security/password-policy.service.js';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { SessionsService } from '../sessions/sessions.service.js';
import type {
  CreateUserDto,
  ListUsersQueryDto,
  UpdateUserDto,
} from './dto/users.dto.js';
import { toUserResponse, USER_PUBLIC_SELECT } from './user.presenter.js';

const UNIQUE_VIOLATION = 'P2002';
/** Serialises every change that could remove the last active owner. */
const OWNER_GUARD_LOCK = 'nuvora:last-owner-guard';
/** Explicit bound for the multi-step write transactions below (change + sessions + audit). */
const TRANSACTION_TIMEOUT_MS = 10_000;
const TRANSACTION_OPTIONS = { timeout: TRANSACTION_TIMEOUT_MS } as const;

const ROLE_WITH_PERMISSIONS_SELECT = {
  id: true,
  key: true,
  permissions: { select: { permission: { select: { key: true } } } },
} as const satisfies Prisma.RoleSelect;

type RoleWithPermissionsRecord = Prisma.RoleGetPayload<{
  select: typeof ROLE_WITH_PERMISSIONS_SELECT;
}>;

type ManagedUser = {
  id: string;
  email: string;
  fullName: string;
  isActive: boolean;
  role: { id: string; key: string; permissions: PermissionKey[] };
};

type Transaction = Prisma.TransactionClient;

const toRoleWithPermissions = (
  role: RoleWithPermissionsRecord,
): ManagedUser['role'] => ({
  id: role.id,
  key: role.key,
  permissions: role.permissions
    .map(({ permission }) => permission.key)
    .filter(isPermissionKey),
});

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === UNIQUE_VIOLATION;

const emailTaken = (): ConflictException =>
  new ConflictException({
    message: 'A user with this e-mail already exists',
    code: 'email_taken',
  });

/**
 * Back-office account management. Every mutation enforces, in order:
 *  1. no self-service through admin endpoints (role, status, delete, reset);
 *  2. the actor dominates the target's current role (no acting on a more
 *     privileged account; owners only by owners);
 *  3. the actor dominates any role being assigned (no escalation);
 *  4. at least one active owner always remains.
 */
@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly hasher: PasswordHasherService,
    private readonly passwordPolicy: PasswordPolicyService,
    private readonly sessions: SessionsService,
    private readonly audit: AuditService,
  ) {}

  async list(
    query: ListUsersQueryDto,
  ): Promise<PaginatedResponse<UserResponse>> {
    const where: Prisma.UserWhereInput = {
      deletedAt: null,
      ...(query.roleId ? { roleId: query.roleId } : {}),
      ...(query.isActive === undefined ? {} : { isActive: query.isActive }),
      ...(query.search
        ? {
            OR: [
              { email: { contains: query.search, mode: 'insensitive' } },
              { fullName: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [totalItems, users] = await this.prisma.$transaction([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        select: USER_PUBLIC_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return {
      items: users.map(toUserResponse),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        totalItems,
        totalPages: Math.ceil(totalItems / query.pageSize),
      },
    };
  }

  async get(userId: string): Promise<UserResponse> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: USER_PUBLIC_SELECT,
    });
    if (!user) throw new NotFoundException('User not found');
    return toUserResponse(user);
  }

  async create(
    actor: AuthenticatedUser,
    input: CreateUserDto,
    meta: RequestMetadata,
  ): Promise<UserResponse> {
    const email = normalizeEmail(input.email);
    const role = await this.findAssignableRole(actor, input.roleId);
    this.passwordPolicy.assertAcceptable(input.password, {
      email,
      fullName: input.fullName,
    });
    const passwordHash = await this.hasher.hash(input.password);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            email,
            fullName: input.fullName,
            phone: input.phone ?? null,
            locale: input.locale ?? 'fr',
            roleId: role.id,
            passwordHash,
          },
          select: USER_PUBLIC_SELECT,
        });
        await this.audit.record(
          {
            actorId: actor.id,
            action: 'user.created',
            entityType: 'user',
            entityId: user.id,
            after: {
              email,
              fullName: user.fullName,
              roleKey: role.key,
              locale: user.locale,
            },
            ipAddress: meta.ipAddress,
          },
          tx,
        );
        return toUserResponse(user);
      }, TRANSACTION_OPTIONS);
    } catch (error: unknown) {
      if (isUniqueViolation(error)) throw emailTaken();
      throw error;
    }
  }

  /** Profile fields. Changing the e-mail (the login identifier) revokes the user's other sessions. */
  async update(
    actor: AuthenticatedUser,
    userId: string,
    input: UpdateUserDto,
    meta: RequestMetadata,
  ): Promise<UserResponse> {
    const target = await this.findManagedUser(userId);
    if (actor.id !== target.id) this.assertCanManage(actor, target);

    const changes: Prisma.UserUpdateInput = {
      ...(input.email === undefined
        ? {}
        : { email: normalizeEmail(input.email) }),
      ...(input.fullName === undefined ? {} : { fullName: input.fullName }),
      ...(input.phone === undefined ? {} : { phone: input.phone }),
      ...(input.locale === undefined ? {} : { locale: input.locale }),
    };
    if (!Object.keys(changes).length)
      throw new BadRequestException('Nothing to update');
    try {
      return await this.prisma.$transaction(async (tx) => {
        const current = await this.lockManagedUser(tx, userId);
        if (actor.id !== current.id) this.assertCanManage(actor, current);
        const before = await tx.user.findUniqueOrThrow({
          where: { id: userId },
          select: { email: true, fullName: true, phone: true, locale: true },
        });
        // Judged on the locked row: an e-mail changed meanwhile by another
        // request must not hide this change (and its session revocation).
        const emailChanged =
          changes.email !== undefined && changes.email !== before.email;
        const user = await tx.user.update({
          where: { id: userId },
          data: changes,
          select: USER_PUBLIC_SELECT,
        });
        const revokedSessions = emailChanged
          ? await this.sessions.revokeAllForUser(
              userId,
              actor.id === userId
                ? { exceptSessionId: actor.sessionId, reason: 'email_changed' }
                : { reason: 'email_changed' },
              tx,
            )
          : 0;
        await this.audit.record(
          {
            actorId: actor.id,
            action: 'user.updated',
            entityType: 'user',
            entityId: userId,
            before,
            after: {
              email: user.email,
              fullName: user.fullName,
              phone: user.phone,
              locale: user.locale,
              revokedSessions,
            },
            ipAddress: meta.ipAddress,
          },
          tx,
        );
        return toUserResponse(user);
      });
    } catch (error: unknown) {
      if (isUniqueViolation(error)) throw emailTaken();
      throw error;
    }
  }

  async setStatus(
    actor: AuthenticatedUser,
    userId: string,
    isActive: boolean,
    meta: RequestMetadata,
  ): Promise<UserResponse> {
    this.assertNotSelf(actor, userId, 'change your own status');
    const target = await this.findManagedUser(userId);
    this.assertCanManage(actor, target);

    return this.prisma.$transaction(async (tx) => {
      const current = await this.lockManagedUser(tx, userId);
      this.assertCanManage(actor, current);
      if (!isActive) await this.assertOwnerRemains(tx, current);
      const user = await tx.user.update({
        where: { id: userId },
        data: { isActive },
        select: USER_PUBLIC_SELECT,
      });
      const revokedSessions = isActive
        ? 0
        : await this.sessions.revokeAllForUser(
            userId,
            { reason: 'deactivated' },
            tx,
          );
      await this.audit.record(
        {
          actorId: actor.id,
          action: isActive ? 'user.activated' : 'user.deactivated',
          entityType: 'user',
          entityId: userId,
          before: { isActive: current.isActive },
          after: { isActive, revokedSessions },
          ipAddress: meta.ipAddress,
        },
        tx,
      );
      return toUserResponse(user);
    }, TRANSACTION_OPTIONS);
  }

  async changeRole(
    actor: AuthenticatedUser,
    userId: string,
    roleId: string,
    meta: RequestMetadata,
  ): Promise<UserResponse> {
    this.assertNotSelf(actor, userId, 'change your own role');
    const target = await this.findManagedUser(userId);
    this.assertCanManage(actor, target);
    const role = await this.findAssignableRole(actor, roleId);

    return this.prisma.$transaction(async (tx) => {
      const current = await this.lockManagedUser(tx, userId);
      this.assertCanManage(actor, current);
      if (role.key !== OWNER_ROLE_KEY)
        await this.assertOwnerRemains(tx, current);
      const user = await tx.user.update({
        where: { id: userId },
        data: { roleId: role.id },
        select: USER_PUBLIC_SELECT,
      });
      await this.audit.record(
        {
          actorId: actor.id,
          action: 'user.role_changed',
          entityType: 'user',
          entityId: userId,
          before: { roleId: current.role.id, roleKey: current.role.key },
          after: { roleId: role.id, roleKey: role.key },
          ipAddress: meta.ipAddress,
        },
        tx,
      );
      return toUserResponse(user);
    }, TRANSACTION_OPTIONS);
  }

  /** Administrative reset: sets a new password and signs the user out everywhere. */
  async resetPassword(
    actor: AuthenticatedUser,
    userId: string,
    newPassword: string,
    meta: RequestMetadata,
  ): Promise<void> {
    this.assertNotSelf(
      actor,
      userId,
      'reset your own password here; use /auth/change-password',
    );
    const target = await this.findManagedUser(userId);
    this.assertCanManage(actor, target);
    this.passwordPolicy.assertAcceptable(newPassword, {
      email: target.email,
      fullName: target.fullName,
    });
    const passwordHash = await this.hasher.hash(newPassword);

    await this.prisma.$transaction(async (tx) => {
      this.assertCanManage(actor, await this.lockManagedUser(tx, userId));
      await tx.user.update({ where: { id: userId }, data: { passwordHash } });
      const revokedSessions = await this.sessions.revokeAllForUser(
        userId,
        { reason: 'password_reset' },
        tx,
      );
      await this.audit.record(
        {
          actorId: actor.id,
          action: 'user.password_reset',
          entityType: 'user',
          entityId: userId,
          after: { revokedSessions },
          ipAddress: meta.ipAddress,
        },
        tx,
      );
    }, TRANSACTION_OPTIONS);
  }

  /**
   * Soft delete: the row stays (audit trail, order history and the
   * append-only audit_logs FK depend on it), the account can no longer sign
   * in and all its sessions are revoked.
   */
  async softDelete(
    actor: AuthenticatedUser,
    userId: string,
    meta: RequestMetadata,
  ): Promise<void> {
    this.assertNotSelf(actor, userId, 'delete your own account');
    const target = await this.findManagedUser(userId);
    this.assertCanManage(actor, target);

    await this.prisma.$transaction(async (tx) => {
      const current = await this.lockManagedUser(tx, userId);
      this.assertCanManage(actor, current);
      await this.assertOwnerRemains(tx, current);
      await tx.user.update({
        where: { id: userId },
        data: { deletedAt: new Date(), isActive: false },
      });
      const revokedSessions = await this.sessions.revokeAllForUser(
        userId,
        { reason: 'deleted' },
        tx,
      );
      await this.audit.record(
        {
          actorId: actor.id,
          action: 'user.deleted',
          entityType: 'user',
          entityId: userId,
          before: {
            email: current.email,
            roleKey: current.role.key,
            isActive: current.isActive,
          },
          after: { revokedSessions },
          ipAddress: meta.ipAddress,
        },
        tx,
      );
    }, TRANSACTION_OPTIONS);
  }

  async revokeSessions(
    actor: AuthenticatedUser,
    userId: string,
    meta: RequestMetadata,
  ): Promise<number> {
    const target = await this.findManagedUser(userId);
    if (actor.id !== target.id) this.assertCanManage(actor, target);
    return this.prisma.$transaction(async (tx) => {
      const current = await this.lockManagedUser(tx, userId);
      if (actor.id !== current.id) this.assertCanManage(actor, current);
      const revokedSessions = await this.sessions.revokeAllForUser(
        userId,
        { reason: 'admin_revoked' },
        tx,
      );
      await this.audit.record(
        {
          actorId: actor.id,
          action: 'user.sessions_revoked',
          entityType: 'user',
          entityId: userId,
          after: { revokedSessions },
          ipAddress: meta.ipAddress,
        },
        tx,
      );
      return revokedSessions;
    }, TRANSACTION_OPTIONS);
  }

  private assertNotSelf(
    actor: AuthenticatedUser,
    userId: string,
    what: string,
  ): void {
    if (actor.id === userId) throw new ForbiddenException(`You cannot ${what}`);
  }

  private assertCanManage(actor: AuthenticatedUser, target: ManagedUser): void {
    if (!actorDominatesRole(actor, target.role)) {
      throw new ForbiddenException(
        'This account is more privileged than yours',
      );
    }
  }

  /**
   * Must run inside the mutating transaction. The advisory lock makes two
   * concurrent "demote the other owner" requests serialise, so they cannot
   * both see another owner and both succeed.
   */
  private async assertOwnerRemains(
    tx: Transaction,
    target: ManagedUser,
  ): Promise<void> {
    if (target.role.key !== OWNER_ROLE_KEY || !target.isActive) return;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${OWNER_GUARD_LOCK}))`;
    const otherActiveOwners = await tx.user.count({
      where: {
        id: { not: target.id },
        isActive: true,
        deletedAt: null,
        role: { key: OWNER_ROLE_KEY },
      },
    });
    if (!otherActiveOwners) {
      throw new ConflictException({
        message: 'At least one active owner must remain',
        code: 'last_active_owner',
      });
    }
  }

  /**
   * Locks the target row for the rest of the transaction and returns it as it
   * is now. Privilege checks run again on this fresh copy: a concurrent
   * promotion or demotion either completes first (and is seen) or waits.
   */
  private async lockManagedUser(
    tx: Transaction,
    userId: string,
  ): Promise<ManagedUser> {
    // NO KEY UPDATE, not UPDATE: it still serialises concurrent changes to this
    // row, but does not block the KEY SHARE locks that foreign-key checks take
    // (e.g. an audit row whose actor_id is this user), which would deadlock.
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid AND deleted_at IS NULL FOR NO KEY UPDATE`;
    const user = await tx.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: {
        id: true,
        email: true,
        fullName: true,
        isActive: true,
        role: { select: ROLE_WITH_PERMISSIONS_SELECT },
      },
    });
    if (!user) throw new NotFoundException('User not found');
    return { ...user, role: toRoleWithPermissions(user.role) };
  }

  private async findManagedUser(userId: string): Promise<ManagedUser> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: {
        id: true,
        email: true,
        fullName: true,
        isActive: true,
        role: { select: ROLE_WITH_PERMISSIONS_SELECT },
      },
    });
    if (!user) throw new NotFoundException('User not found');
    return { ...user, role: toRoleWithPermissions(user.role) };
  }

  private async findAssignableRole(
    actor: AuthenticatedUser,
    roleId: string,
  ): Promise<ManagedUser['role']> {
    const record = await this.prisma.role.findUnique({
      where: { id: roleId },
      select: ROLE_WITH_PERMISSIONS_SELECT,
    });
    if (!record)
      throw new BadRequestException({
        message: 'Unknown role',
        code: 'unknown_role',
      });
    const role = toRoleWithPermissions(record);
    if (!actorDominatesRole(actor, role)) {
      throw new ForbiddenException(
        'You cannot assign a role with permissions you do not hold',
      );
    }
    return role;
  }
}
