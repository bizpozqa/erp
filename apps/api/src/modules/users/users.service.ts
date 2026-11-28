/**
 * Rules that stop privilege escalation and cross-branch access in user management.
 */
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { TenantUserContext } from '../../core/context';
import { schema, type Tx } from '../../core/db';
import { badRequest, forbidden, notFound } from '../../core/errors';

const { users, userBranchAccess, roles, rolePermissions } = schema;

/**
 * SQL condition for the users an actor may see. Company-wide actors see everyone in the tenant.
 * Branch-restricted actors see themselves plus non-owner, non-company-wide users who share at
 * least one of their branches.
 */
export function userScope(a: TenantUserContext) {
  const base = and(eq(users.tenantId, a.tenantId), isNull(users.deletedAt));
  if (a.allBranches) return base;
  const ids = a.branches.map((b) => b.id);
  if (!ids.length) return and(base, eq(users.id, a.userId));
  return and(
    base,
    sql`(${users.id} = ${a.userId} OR (${users.isOwner} = false AND ${users.allBranches} = false AND EXISTS (
      SELECT 1 FROM user_branch_access x WHERE x.user_id = ${users.id} AND x.branch_id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})
    )))`,
  );
}

export async function getScopedUser(tx: Tx, a: TenantUserContext, id: string) {
  const [u] = await tx.select().from(users).where(and(userScope(a), eq(users.id, id)));
  if (!u) throw notFound('User');
  return u;
}

/** The owner account can only be changed by the owner. */
export function assertCanManage(a: TenantUserContext, target: typeof users.$inferSelect) {
  if (target.isOwner && !a.user.isOwner) throw forbidden('Only the company owner can change the owner account.');
}

/**
 * Every role being assigned must exist in this tenant, and a non-owner may only assign roles
 * whose permissions they hold themselves.
 */
export async function assertAssignableRoles(tx: Tx, a: TenantUserContext, roleIds: string[]) {
  if (!roleIds.length) return;
  const found = await tx
    .select({ id: roles.id })
    .from(roles)
    .where(and(eq(roles.tenantId, a.tenantId), inArray(roles.id, roleIds), isNull(roles.deletedAt)));
  if (found.length !== new Set(roleIds).size) throw badRequest('One or more roles are invalid.', { fields: { roleIds: 'Invalid role' } });
  if (a.user.isOwner) return;
  const perms = await tx.select({ key: rolePermissions.permissionKey }).from(rolePermissions).where(inArray(rolePermissions.roleId, roleIds));
  const missing = perms.filter((p) => !a.permissions.has(p.key));
  if (missing.length) throw forbidden('You cannot assign a role with permissions you do not have yourself.');
}

/** Branch IDs must belong to this tenant and, for branch-restricted actors, to their own branches. */
export async function assertAssignableBranches(tx: Tx, a: TenantUserContext, branchIds: string[], allBranches: boolean) {
  if (allBranches && !a.allBranches) throw forbidden('Only company-wide users can grant company-wide access.');
  if (!branchIds.length) return;
  const found = await tx
    .select({ id: schema.branches.id })
    .from(schema.branches)
    .where(and(eq(schema.branches.tenantId, a.tenantId), inArray(schema.branches.id, branchIds), isNull(schema.branches.deletedAt)));
  if (found.length !== new Set(branchIds).size) throw badRequest('One or more branches are invalid.', { fields: { branchIds: 'Invalid branch' } });
  if (!a.allBranches) {
    const mine = new Set(a.branches.map((b) => b.id));
    if (branchIds.some((id) => !mine.has(id))) throw forbidden('You can only assign branches you have access to.');
  }
}

/**
 * Replaces a user's branch list. Branches outside a restricted actor's own scope are kept,
 * so a Branch Manager editing a user never silently removes access they cannot see.
 */
export async function setUserBranches(tx: Tx, a: TenantUserContext, userId: string, branchIds: string[]) {
  const existing = await tx.select({ id: userBranchAccess.branchId }).from(userBranchAccess).where(eq(userBranchAccess.userId, userId));
  const mine = new Set(a.branches.map((b) => b.id));
  const keep = a.allBranches ? [] : existing.map((e) => e.id).filter((id) => !mine.has(id));
  const next = [...new Set([...keep, ...branchIds])];
  await tx.delete(userBranchAccess).where(eq(userBranchAccess.userId, userId));
  if (next.length) await tx.insert(userBranchAccess).values(next.map((branchId) => ({ tenantId: a.tenantId, userId, branchId })));
  return next;
}

export async function setUserRoles(tx: Tx, tenantId: string, userId: string, roleIds: string[]) {
  await tx.delete(schema.userRoles).where(eq(schema.userRoles.userId, userId));
  const uniq = [...new Set(roleIds)];
  if (uniq.length) await tx.insert(schema.userRoles).values(uniq.map((roleId) => ({ tenantId, userId, roleId })));
}

export function presentUser(u: typeof users.$inferSelect) {
  const { passwordHash, deletedAt, failedLoginCount, ...rest } = u;
  return { ...rest, locked: !!(u.lockedUntil && u.lockedUntil > new Date()) };
}
