/** User management for company administrators and (scoped) branch managers. */
import {
  P, USER_IMPORT_MAX_ROWS, adminResetPasswordSchema, bulkIdsSchema, bulkImportSchema, paginationQuery, userCreateSchema, userStatusSchema, userUpdateSchema,
} from '@biz/shared';
import { and, asc, count, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { currentSubscription } from '../../core/access';
import { audit } from '../../core/audit';
import { hashPassword } from '../../core/crypto';
import { runBulk, summarize } from '../../core/bulk';
import type { TenantUserContext } from '../../core/context';
import { schema, withTenant, type Tx } from '../../core/db';
import { badRequest, conflict, forbidden, limitReached } from '../../core/errors';
import { assertPasswordPolicy } from '../../core/password-policy';
import { saveImage } from '../../core/uploads';
import { idParam, parse } from '../../core/validate';
import { requirePermission, userCtx } from '../../plugins/guards';
import { revokeUserSessions } from '../auth/session.service';
import {
  assertAssignableBranches, assertAssignableRoles, assertCanManage, getScopedUser, presentUser,
  setUserBranches, setUserRoles, userScope,
} from './users.service';

const { users, userRoles, roles, userBranchAccess, branches, tenantSettings, loginHistory, subscriptionPlans } = schema;

const userOrderSchema = z.object({ ids: z.array(z.string().uuid()).min(1).max(500) });

const listQuery = paginationQuery.extend({
  roleId: z.string().uuid().optional(),
  branchId: z.string().uuid().optional(),
});

export default async function userRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: [requirePermission(P.users.view)] }, async (req) => {
    const a = userCtx(req);
    const q = parse(listQuery, req.query);
    return withTenant(a.tenantId, async (tx) => {
      const where = and(
        userScope(a),
        q.search ? or(ilike(users.fullName, `%${q.search}%`), ilike(users.username, `%${q.search}%`), ilike(users.email, `%${q.search}%`)) : undefined,
        q.status === 'locked' ? sql`${users.lockedUntil} > now()` : q.status ? eq(users.status, q.status) : undefined,
        q.roleId ? sql`exists (select 1 from user_roles r where r.user_id = ${users.id} and r.role_id = ${q.roleId})` : undefined,
        q.branchId ? sql`(${users.allBranches} or ${users.isOwner} or exists (select 1 from user_branch_access b where b.user_id = ${users.id} and b.branch_id = ${q.branchId}))` : undefined,
      );
      const rows = await tx.select().from(users).where(where).orderBy(asc(users.sortOrder), asc(users.fullName)).limit(q.pageSize).offset((q.page - 1) * q.pageSize);
      const [{ total }] = await tx.select({ total: count() }).from(users).where(where);
      const ids = rows.map((r) => r.id);
      const roleRows = ids.length
        ? await tx.select({ userId: userRoles.userId, id: roles.id, name: roles.name }).from(userRoles).innerJoin(roles, eq(roles.id, userRoles.roleId)).where(and(inArray(userRoles.userId, ids), isNull(roles.deletedAt)))
        : [];
      const branchRows = ids.length
        ? await tx.select({ userId: userBranchAccess.userId, id: branches.id, name: branches.name }).from(userBranchAccess).innerJoin(branches, eq(branches.id, userBranchAccess.branchId)).where(and(inArray(userBranchAccess.userId, ids), isNull(branches.deletedAt)))
        : [];
      return {
        items: rows.map((u) => ({
          ...presentUser(u),
          roles: roleRows.filter((r) => r.userId === u.id).map(({ id, name }) => ({ id, name })),
          branches: branchRows.filter((b) => b.userId === u.id).map(({ id, name }) => ({ id, name })),
        })),
        total,
        page: q.page,
        pageSize: q.pageSize,
      };
    });
  });

  /**
   * Staff order (drag and drop on Masters → Users). Takes the users in their new order and
   * hands them the order slots they already hold between them, so a page or a branch can be
   * rearranged without moving anyone outside it.
   */
  app.put('/order', { preHandler: [requirePermission(P.users.edit)] }, async (req) => {
    const a = userCtx(req);
    const { ids } = parse(userOrderSchema, req.body);
    if (new Set(ids).size !== ids.length) throw badRequest('Each user can appear only once.');
    return withTenant(a.tenantId, async (tx) => {
      const rows = await tx.select({ id: users.id, sortOrder: users.sortOrder }).from(users).where(and(userScope(a), inArray(users.id, ids)));
      if (rows.length !== ids.length) throw badRequest('Some of these users were not found. Reload the list and try again.');
      const current = new Map(rows.map((r) => [r.id, r.sortOrder]));
      let slots = ids.map((id) => current.get(id)!).sort((x, y) => x - y);
      // Older rows can share a slot; spread them out so the new order sticks.
      if (new Set(slots).size !== slots.length) slots = slots.map((s, i) => slots[0] + i);
      for (const [i, id] of ids.entries()) {
        if (current.get(id) !== slots[i]) await tx.update(users).set({ sortOrder: slots[i] }).where(eq(users.id, id));
      }
      await audit(tx, req, { action: 'user.reorder', entityType: 'user', summary: `Rearranged the order of ${ids.length} users` });
      return { ok: true };
    });
  });

  app.get('/:id', { preHandler: [requirePermission(P.users.view)] }, async (req) => {
    const a = userCtx(req);
    const id = idParam((req.params as any).id, 'User');
    return withTenant(a.tenantId, async (tx) => {
      const u = await getScopedUser(tx, a, id);
      const r = await tx.select({ id: roles.id, name: roles.name }).from(userRoles).innerJoin(roles, eq(roles.id, userRoles.roleId)).where(and(eq(userRoles.userId, id), isNull(roles.deletedAt)));
      const b = await tx.select({ id: branches.id, name: branches.name, code: branches.code }).from(userBranchAccess).innerJoin(branches, eq(branches.id, userBranchAccess.branchId)).where(and(eq(userBranchAccess.userId, id), isNull(branches.deletedAt)));
      return { ...presentUser(u), roles: r, branches: b };
    });
  });

  app.get('/:id/login-history', { preHandler: [requirePermission(P.users.view)] }, async (req) => {
    const a = userCtx(req);
    const id = idParam((req.params as any).id, 'User');
    return withTenant(a.tenantId, async (tx) => {
      await getScopedUser(tx, a, id);
      const items = await tx.select().from(loginHistory).where(eq(loginHistory.userId, id)).orderBy(desc(loginHistory.createdAt)).limit(50);
      return { items };
    });
  });

  app.post('/', { preHandler: [requirePermission(P.users.create)] }, async (req, reply) => {
    const a = userCtx(req);
    const body = parse(userCreateSchema, req.body);
    const created = await withTenant(a.tenantId, (tx) => createUser(tx, req, a, body));
    reply.status(201);
    return created;
  });

  app.put('/:id', { preHandler: [requirePermission(P.users.edit)] }, async (req) => {
    const a = userCtx(req);
    const id = idParam((req.params as any).id, 'User');
    const body = parse(userUpdateSchema, req.body);
    return withTenant(a.tenantId, async (tx) => {
      const before = await getScopedUser(tx, a, id);
      assertCanManage(a, before);
      const self = id === a.userId;
      const patch: Partial<typeof users.$inferInsert> = {};
      if (body.fullName !== undefined) patch.fullName = body.fullName;
      if (body.phone !== undefined) patch.phone = body.phone;
      if (body.username !== undefined || body.email !== undefined) {
        const dup = await tx.select({ id: users.id }).from(users).where(and(eq(users.tenantId, a.tenantId), isNull(users.deletedAt), sql`${users.id} <> ${id}`, or(eq(users.username, body.username ?? before.username), eq(users.email, body.email ?? before.email))));
        if (dup.length) throw conflict('That username or email is already used in this company.');
        if (body.username !== undefined) patch.username = body.username;
        if (body.email !== undefined) patch.email = body.email;
      }
      if (body.status !== undefined && body.status !== before.status) {
        if (self) throw forbidden('You cannot change your own status.');
        if (before.isOwner) throw forbidden('The owner account cannot be deactivated.');
        patch.status = body.status;
      }

      let rolesChanged = false;
      if (body.roleIds !== undefined) {
        const current = (await tx.select({ id: userRoles.roleId }).from(userRoles).where(eq(userRoles.userId, id))).map((r) => r.id).sort();
        const next = [...new Set(body.roleIds)].sort();
        if (JSON.stringify(current) !== JSON.stringify(next)) {
          if (!a.permissions.has(P.users.assignRoles)) throw forbidden('You cannot assign roles.');
          if (self && !a.user.isOwner) throw forbidden('You cannot change your own roles.');
          await assertAssignableRoles(tx, a, next);
          // A restricted actor must also hold the permissions of roles being removed.
          await assertAssignableRoles(tx, a, current.filter((r) => !next.includes(r)));
          await setUserRoles(tx, a.tenantId, id, next);
          rolesChanged = true;
        }
      }
      if (body.branchIds !== undefined || body.allBranches !== undefined) {
        const allBranches = body.allBranches ?? before.allBranches;
        if (!a.permissions.has(P.users.assignBranches)) throw forbidden('You cannot assign branches.');
        if (self && !a.user.isOwner) throw forbidden('You cannot change your own branch access.');
        await assertAssignableBranches(tx, a, body.branchIds ?? [], allBranches && !before.allBranches);
        if (!a.allBranches && before.allBranches !== allBranches) throw forbidden('Only company-wide users can change company-wide access.');
        patch.allBranches = allBranches;
        if (body.branchIds !== undefined) await setUserBranches(tx, a, id, allBranches ? [] : body.branchIds);
      }

      const [after] = Object.keys(patch).length ? await tx.update(users).set(patch).where(eq(users.id, id)).returning() : [before];
      if (patch.status === 'inactive') await revokeUserSessions(tx, id);
      await audit(tx, req, {
        action: 'user.update', entityType: 'user', entityId: id, summary: `Updated user ${after.fullName}${rolesChanged ? ' (roles changed)' : ''}`,
        before: presentUser(before), after: { ...presentUser(after), ...(body.roleIds ? { roleIds: body.roleIds } : {}), ...(body.branchIds ? { branchIds: body.branchIds } : {}) },
      });
      return presentUser(after);
    });
  });

  app.patch('/:id/status', { preHandler: [requirePermission(P.users.edit)] }, async (req) => {
    const a = userCtx(req);
    const id = idParam((req.params as any).id, 'User');
    const { status } = parse(userStatusSchema, req.body);
    return withTenant(a.tenantId, async (tx) => {
      const before = await getScopedUser(tx, a, id);
      if (id === a.userId) throw forbidden('You cannot change your own status.');
      if (before.isOwner) throw forbidden('The owner account cannot be deactivated.');
      const [after] = await tx.update(users).set({ status, lockedUntil: null, failedLoginCount: 0 }).where(eq(users.id, id)).returning();
      if (status === 'inactive') await revokeUserSessions(tx, id);
      await audit(tx, req, { action: status === 'active' ? 'user.activate' : 'user.deactivate', entityType: 'user', entityId: id, summary: `${status === 'active' ? 'Activated' : 'Deactivated'} user ${after.fullName}`, before: { status: before.status }, after: { status } });
      return presentUser(after);
    });
  });

  app.post('/:id/reset-password', { preHandler: [requirePermission(P.users.resetPassword)] }, async (req) => {
    const a = userCtx(req);
    const id = idParam((req.params as any).id, 'User');
    const { newPassword } = parse(adminResetPasswordSchema, req.body);
    return withTenant(a.tenantId, async (tx) => {
      const target = await getScopedUser(tx, a, id);
      assertCanManage(a, target);
      if (id === a.userId) throw forbidden('Use "Change password" for your own account.');
      const [settings] = await tx.select().from(tenantSettings).where(eq(tenantSettings.tenantId, a.tenantId));
      if (settings) assertPasswordPolicy(newPassword, settings, 'newPassword');
      await tx.update(users).set({ passwordHash: await hashPassword(newPassword), mustChangePassword: true, lockedUntil: null, failedLoginCount: 0 }).where(eq(users.id, id));
      await revokeUserSessions(tx, id);
      await audit(tx, req, { action: 'user.reset_password', entityType: 'user', entityId: id, summary: `Reset password for ${target.fullName}` });
      return { ok: true };
    });
  });

  app.post('/:id/avatar', { preHandler: [requirePermission(P.users.edit)] }, async (req) => {
    const a = userCtx(req);
    const id = idParam((req.params as any).id, 'User');
    await withTenant(a.tenantId, async (tx) => assertCanManage(a, await getScopedUser(tx, a, id)));
    const url = await saveImage(await req.file());
    return withTenant(a.tenantId, async (tx) => {
      await tx.update(users).set({ avatarUrl: url }).where(eq(users.id, id));
      await audit(tx, req, { action: 'user.avatar', entityType: 'user', entityId: id, summary: 'Changed profile image' });
      return { avatarUrl: url };
    });
  });

  app.delete('/:id', { preHandler: [requirePermission(P.users.delete)] }, async (req) => {
    const a = userCtx(req);
    const id = idParam((req.params as any).id, 'User');
    await withTenant(a.tenantId, (tx) => deleteUser(tx, req, a, id));
    return { ok: true };
  });

  /** Deletes several users; each one is checked by the same rules as a single delete. */
  app.post('/bulk-delete', { preHandler: [requirePermission(P.users.delete)] }, async (req) => {
    const a = userCtx(req);
    const { ids } = parse(bulkIdsSchema, req.body);
    const results = await runBulk(a.tenantId, [...new Set(ids)], {}, async (tx, id) => {
      await deleteUser(tx, req, a, id);
      return { id };
    });
    return summarize(results);
  });

  /**
   * Excel import of users. Rows carry fullName, username, email, phone, password, status,
   * roles (role names, comma separated) and branches (branch codes, comma separated, or
   * "all"). Every row goes through the same checks as creating one user by hand.
   */
  app.post('/import', { preHandler: [requirePermission(P.users.create)] }, async (req) => {
    const a = userCtx(req);
    const body = parse(bulkImportSchema, req.body);
    if (body.rows.length > USER_IMPORT_MAX_ROWS) throw badRequest(`Import at most ${USER_IMPORT_MAX_ROWS} users at a time.`);
    const lookups = await withTenant(a.tenantId, async (tx) => ({
      roles: await tx.select({ id: roles.id, name: roles.name }).from(roles).where(and(eq(roles.tenantId, a.tenantId), isNull(roles.deletedAt))),
      branches: await tx.select({ id: branches.id, code: branches.code, name: branches.name }).from(branches).where(and(eq(branches.tenantId, a.tenantId), isNull(branches.deletedAt))),
    }));
    const roleByName = new Map(lookups.roles.map((r) => [r.name.trim().toLowerCase(), r.id]));
    const branchByKey = new Map<string, string>();
    for (const b of lookups.branches) {
      branchByKey.set(b.code.toLowerCase(), b.id);
      branchByKey.set(b.name.trim().toLowerCase(), b.id);
    }
    const list = (v: unknown) => (v === null || v === undefined ? [] : String(v).split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean));
    const results = await runBulk(a.tenantId, body.rows, { dryRun: body.dryRun }, async (tx, row) => {
      const roleNames = list(row.roles);
      const unknownRoles = roleNames.filter((n) => !roleByName.has(n.toLowerCase()));
      if (unknownRoles.length) throw badRequest(`Unknown role: ${unknownRoles.join(', ')}`);
      const branchKeys = list(row.branches);
      const allBranches = branchKeys.some((k) => k.toLowerCase() === 'all');
      const unknownBranches = branchKeys.filter((k) => k.toLowerCase() !== 'all' && !branchByKey.has(k.toLowerCase()));
      if (unknownBranches.length) throw badRequest(`Unknown branch: ${unknownBranches.join(', ')}`);
      const input = parse(userCreateSchema, {
        fullName: row.fullName ?? undefined,
        username: row.username ?? undefined,
        email: row.email ?? undefined,
        phone: row.phone === null || row.phone === undefined ? undefined : String(row.phone),
        password: row.password === null || row.password === undefined ? undefined : String(row.password),
        status: typeof row.status === 'string' && row.status.trim() ? row.status.trim().toLowerCase() : undefined,
        roleIds: roleNames.map((n) => roleByName.get(n.toLowerCase())!),
        allBranches,
        branchIds: allBranches ? [] : [...new Set(branchKeys.map((k) => branchByKey.get(k.toLowerCase())!))],
      });
      const u = await createUser(tx, req, a, input);
      return { action: 'created', id: u.id };
    });
    return summarize(results, body.dryRun);
  });
}

type CreateBody = z.output<typeof userCreateSchema>;

async function createUser(tx: Tx, req: FastifyRequest, a: TenantUserContext, body: CreateBody) {
  if (body.roleIds.length && !a.permissions.has(P.users.assignRoles)) throw forbidden('You cannot assign roles.');
  if ((body.branchIds.length || body.allBranches) && !a.permissions.has(P.users.assignBranches)) throw forbidden('You cannot assign branches.');
  const [settings] = await tx.select().from(tenantSettings).where(eq(tenantSettings.tenantId, a.tenantId));
  if (settings) assertPasswordPolicy(body.password, settings);
  const sub = await currentSubscription(tx, a.tenantId);
  if (sub) {
    const [plan] = await tx.select().from(subscriptionPlans).where(eq(subscriptionPlans.id, sub.planId));
    const [{ n }] = await tx.select({ n: count() }).from(users).where(and(eq(users.tenantId, a.tenantId), isNull(users.deletedAt)));
    if (plan && n >= plan.maxUsers) throw limitReached(`Your ${plan.name} plan allows up to ${plan.maxUsers} users. Upgrade to add more.`);
  }
  await assertAssignableRoles(tx, a, body.roleIds);
  await assertAssignableBranches(tx, a, body.branchIds, body.allBranches);
  // A branch-restricted creator's new users must be in at least one of their branches.
  if (!a.allBranches && !body.branchIds.length) throw forbidden('Assign the user to at least one of your branches.');
  const dup = await tx.select({ id: users.id }).from(users).where(and(eq(users.tenantId, a.tenantId), isNull(users.deletedAt), or(eq(users.username, body.username), eq(users.email, body.email))));
  if (dup.length) throw conflict('That username or email is already used in this company.');
  // New users join the end of the staff order.
  const [{ last }] = await tx.select({ last: sql<number>`coalesce(max(${users.sortOrder}), 0)` }).from(users).where(and(eq(users.tenantId, a.tenantId), isNull(users.deletedAt)));
  const [u] = await tx
    .insert(users)
    .values({
      tenantId: a.tenantId,
      sortOrder: Number(last) + 1,
      fullName: body.fullName,
      username: body.username,
      email: body.email,
      phone: body.phone,
      status: body.status,
      allBranches: body.allBranches,
      passwordHash: await hashPassword(body.password),
      mustChangePassword: true,
    })
    .returning();
  await setUserRoles(tx, a.tenantId, u.id, body.roleIds);
  await setUserBranches(tx, a, u.id, body.allBranches ? [] : body.branchIds);
  await audit(tx, req, { action: 'user.create', entityType: 'user', entityId: u.id, summary: `Created user ${u.fullName}`, after: { ...presentUser(u), roleIds: body.roleIds, branchIds: body.branchIds } });
  return presentUser(u);
}

async function deleteUser(tx: Tx, req: FastifyRequest, a: TenantUserContext, id: string) {
  const target = await getScopedUser(tx, a, id);
  if (id === a.userId) throw forbidden('You cannot delete your own account.');
  if (target.isOwner) throw forbidden('The owner account cannot be deleted.');
  await tx.update(users).set({ deletedAt: new Date(), status: 'inactive' }).where(eq(users.id, id));
  await tx.update(branches).set({ managerUserId: null }).where(and(eq(branches.tenantId, a.tenantId), eq(branches.managerUserId, id)));
  await revokeUserSessions(tx, id);
  await audit(tx, req, { action: 'user.delete', entityType: 'user', entityId: id, summary: `Deleted user ${target.fullName}`, before: presentUser(target) });
}
