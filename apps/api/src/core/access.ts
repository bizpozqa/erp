/**
 * Computes what a tenant user may do: effective permissions, enabled modules and branch access.
 * Called once per request (inside the tenant transaction) by the auth plugin.
 */
import { CORE_MODULE_KEY, MODULES, P, moduleOfPermission } from '@biz/shared';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { schema, type Tx } from './db';
import { effectiveSubscriptionStatus, isSubscriptionUsable } from './subscription-state';

const { users, tenants, subscriptions, planModules, tenantModules, userRoles, rolePermissions, roles, branches, userBranchAccess, branchModules, modules } = schema;

export type UserRow = typeof users.$inferSelect;
export type TenantRow = typeof tenants.$inferSelect;

export interface BranchRef {
  id: string;
  name: string;
  code: string;
}

export interface UserAccess {
  permissions: Set<string>;
  enabledModules: Set<string>;
  /** Branches this user may work in (active branches only). */
  branches: BranchRef[];
  allBranches: boolean;
  subscriptionStatus: string;
  /** True when the subscription is not usable: only the owner can sign in, with a minimal set of pages. */
  restricted: boolean;
}

/** Pages an owner can still open while the subscription is expired or suspended. */
const RESTRICTED_PERMISSIONS = [P.dashboard.view, P.company.view, P.subscription.view];

/** Keys of the apps a platform admin has activated on the Apps page (core is always active). */
export async function platformActiveModules(tx: Tx): Promise<Set<string>> {
  const rows = await tx.select({ key: modules.key }).from(modules).where(eq(modules.platformActive, true));
  return new Set([CORE_MODULE_KEY, ...rows.map((r) => r.key)]);
}

/** Modules the tenant can use right now: core + (activated by the platform AND in plan AND enabled by tenant AND released). */
export async function enabledModulesFor(tx: Tx, tenantId: string, planId: string | null): Promise<Set<string>> {
  const result = new Set<string>([CORE_MODULE_KEY]);
  if (!planId) return result;
  const rows = await tx
    .select({ key: tenantModules.moduleKey })
    .from(tenantModules)
    .innerJoin(planModules, and(eq(planModules.moduleKey, tenantModules.moduleKey), eq(planModules.planId, planId)))
    .innerJoin(modules, and(eq(modules.key, tenantModules.moduleKey), eq(modules.platformActive, true)))
    .where(and(eq(tenantModules.tenantId, tenantId), eq(tenantModules.enabled, true)));
  const released = new Set(MODULES.filter((m) => m.status === 'available' || m.status === 'beta').map((m) => m.key));
  for (const r of rows) if (released.has(r.key)) result.add(r.key);
  return result;
}

export async function currentSubscription(tx: Tx, tenantId: string) {
  const [sub] = await tx
    .select()
    .from(subscriptions)
    .where(and(eq(subscriptions.tenantId, tenantId), eq(subscriptions.isCurrent, true)))
    .limit(1);
  return sub ?? null;
}

export async function loadUserAccess(tx: Tx, user: UserRow): Promise<UserAccess> {
  const sub = await currentSubscription(tx, user.tenantId);
  const subscriptionStatus = effectiveSubscriptionStatus(sub);
  const restricted = !isSubscriptionUsable(subscriptionStatus);
  const enabledModules = restricted ? new Set([CORE_MODULE_KEY]) : await enabledModulesFor(tx, user.tenantId, sub?.planId ?? null);

  let permissions: Set<string>;
  if (user.isOwner) {
    permissions = new Set(MODULES.filter((m) => enabledModules.has(m.key)).flatMap((m) => m.permissions.map((p) => p.key)));
  } else {
    const rows = await tx
      .select({ key: rolePermissions.permissionKey })
      .from(userRoles)
      .innerJoin(roles, and(eq(roles.id, userRoles.roleId), isNull(roles.deletedAt)))
      .innerJoin(rolePermissions, eq(rolePermissions.roleId, userRoles.roleId))
      .where(eq(userRoles.userId, user.id));
    // A permission only counts when its module is enabled for the tenant.
    permissions = new Set(rows.map((r) => r.key).filter((k) => enabledModules.has(moduleOfPermission(k))));
  }
  if (restricted) permissions = new Set(user.isOwner ? RESTRICTED_PERMISSIONS : []);

  const allBranches = user.isOwner || user.allBranches;
  const branchList = allBranches
    ? await tx
        .select({ id: branches.id, name: branches.name, code: branches.code })
        .from(branches)
        .where(and(eq(branches.tenantId, user.tenantId), eq(branches.status, 'active'), isNull(branches.deletedAt)))
        .orderBy(asc(branches.name))
    : await tx
        .select({ id: branches.id, name: branches.name, code: branches.code })
        .from(userBranchAccess)
        .innerJoin(branches, eq(branches.id, userBranchAccess.branchId))
        .where(and(eq(userBranchAccess.userId, user.id), eq(branches.status, 'active'), isNull(branches.deletedAt)))
        .orderBy(asc(branches.name));

  return { permissions, enabledModules, branches: branchList, allBranches, subscriptionStatus, restricted };
}

/**
 * Module availability for a specific branch (for branch-scoped modules restricted to some
 * branches). Future business modules call this before serving branch data.
 */
export async function isModuleEnabledForBranch(tx: Tx, tenantId: string, moduleKey: string, branchId: string) {
  const [tm] = await tx.select().from(tenantModules).where(and(eq(tenantModules.tenantId, tenantId), eq(tenantModules.moduleKey, moduleKey)));
  if (!tm?.enabled) return false;
  if (!tm.restrictToBranches) return true;
  const rows = await tx
    .select()
    .from(branchModules)
    .where(and(eq(branchModules.branchId, branchId), eq(branchModules.moduleKey, moduleKey), eq(branchModules.enabled, true)));
  return rows.length > 0;
}

export async function loadTenant(tx: Tx, tenantId: string) {
  const [t] = await tx.select().from(tenants).where(and(eq(tenants.id, tenantId), isNull(tenants.deletedAt)));
  return t ?? null;
}

export { inArray };
