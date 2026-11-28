/**
 * Branch management. Company-wide users see every branch; branch-restricted users
 * (e.g. Branch Managers) only see and edit the branches assigned to them.
 */
import { P, branchSchema, paginationQuery } from '@biz/shared';
import { and, asc, count, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { currentSubscription } from '../../core/access';
import { audit } from '../../core/audit';
import type { TenantUserContext } from '../../core/context';
import { schema, withTenant, type Tx } from '../../core/db';
import { badRequest, conflict, forbidden, limitReached, notFound } from '../../core/errors';
import { idParam, parse } from '../../core/validate';
import { canAccessBranch, requirePermission, userCtx } from '../../plugins/guards';

const { branches, users, userBranchAccess, subscriptionPlans } = schema;

/** WHERE clause limiting branches to what the user may see. */
function scope(a: TenantUserContext) {
  const base = and(eq(branches.tenantId, a.tenantId), isNull(branches.deletedAt));
  if (a.allBranches) return base;
  const ids = a.branches.map((b) => b.id);
  return and(base, ids.length ? inArray(branches.id, ids) : sql`false`);
}

async function getBranch(tx: Tx, a: TenantUserContext, id: string) {
  const [b] = await tx.select().from(branches).where(and(scope(a), eq(branches.id, id)));
  if (!b) throw notFound('Branch');
  return b;
}

async function assertManager(tx: Tx, tenantId: string, managerUserId: string | null | undefined) {
  if (!managerUserId) return;
  const [u] = await tx.select({ id: users.id }).from(users).where(and(eq(users.tenantId, tenantId), eq(users.id, managerUserId), isNull(users.deletedAt)));
  if (!u) throw badRequest('Choose a valid branch manager.', { fields: { managerUserId: 'Unknown user' } });
}

export default async function branchRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: [requirePermission(P.branches.view)] }, async (req) => {
    const a = userCtx(req);
    const q = parse(paginationQuery, req.query);
    return withTenant(a.tenantId, async (tx) => {
      const where = and(
        scope(a),
        q.search ? or(ilike(branches.name, `%${q.search}%`), ilike(branches.code, `%${q.search}%`)) : undefined,
        q.status ? eq(branches.status, q.status) : undefined,
      );
      const manager = sql<string | null>`(select full_name from users u where u.id = ${branches.managerUserId})`;
      const userCount = sql<number>`(select count(*)::int from user_branch_access x where x.branch_id = ${branches.id})`;
      const items = await tx
        .select({
          id: branches.id, name: branches.name, code: branches.code, phone: branches.phone, email: branches.email,
          status: branches.status, openingDate: branches.openingDate, address: branches.address,
          managerUserId: branches.managerUserId, managerName: manager, userCount,
        })
        .from(branches)
        .where(where)
        .orderBy(asc(branches.name))
        .limit(q.pageSize)
        .offset((q.page - 1) * q.pageSize);
      const [{ total }] = await tx.select({ total: count() }).from(branches).where(where);
      return { items, total, page: q.page, pageSize: q.pageSize };
    });
  });

  app.get('/:id', { preHandler: [requirePermission(P.branches.view)] }, async (req) => {
    const a = userCtx(req);
    const id = idParam((req.params as any).id, 'Branch');
    return withTenant(a.tenantId, async (tx) => {
      const b = await getBranch(tx, a, id);
      const assigned = await tx
        .select({ id: users.id, fullName: users.fullName, username: users.username, status: users.status })
        .from(userBranchAccess)
        .innerJoin(users, eq(users.id, userBranchAccess.userId))
        .where(and(eq(userBranchAccess.branchId, id), isNull(users.deletedAt)))
        .orderBy(asc(users.fullName));
      return { ...b, users: assigned };
    });
  });

  app.post('/', { preHandler: [requirePermission(P.branches.create)] }, async (req, reply) => {
    const a = userCtx(req);
    // Creating branches is a company-level action.
    if (!a.allBranches) throw forbidden('Only company-wide users can create branches.');
    const body = parse(branchSchema, req.body);
    const created = await withTenant(a.tenantId, async (tx) => {
      const sub = await currentSubscription(tx, a.tenantId);
      if (sub) {
        const [plan] = await tx.select().from(subscriptionPlans).where(eq(subscriptionPlans.id, sub.planId));
        const [{ n }] = await tx.select({ n: count() }).from(branches).where(and(eq(branches.tenantId, a.tenantId), isNull(branches.deletedAt)));
        if (plan && n >= plan.maxBranches) throw limitReached(`Your ${plan.name} plan allows up to ${plan.maxBranches} branches. Upgrade to add more.`);
      }
      await assertManager(tx, a.tenantId, body.managerUserId);
      const dup = await tx.select({ id: branches.id }).from(branches).where(and(eq(branches.tenantId, a.tenantId), isNull(branches.deletedAt), sql`lower(${branches.code}) = ${body.code.toLowerCase()}`));
      if (dup.length) throw conflict('Another branch already uses this code.');
      const [b] = await tx.insert(branches).values({ ...body, tenantId: a.tenantId }).returning();
      if (body.managerUserId) {
        await tx.insert(userBranchAccess).values({ tenantId: a.tenantId, userId: body.managerUserId, branchId: b.id }).onConflictDoNothing();
      }
      await audit(tx, req, { action: 'branch.create', entityType: 'branch', entityId: b.id, summary: `Created branch ${b.name}`, after: b });
      return b;
    });
    reply.status(201);
    return created;
  });

  app.put('/:id', { preHandler: [requirePermission(P.branches.edit)] }, async (req) => {
    const a = userCtx(req);
    const id = idParam((req.params as any).id, 'Branch');
    const body = parse(branchSchema, req.body);
    return withTenant(a.tenantId, async (tx) => {
      const before = await getBranch(tx, a, id);
      if (!canAccessBranch(a, id)) throw notFound('Branch');
      await assertManager(tx, a.tenantId, body.managerUserId);
      const dup = await tx
        .select({ id: branches.id })
        .from(branches)
        .where(and(eq(branches.tenantId, a.tenantId), isNull(branches.deletedAt), sql`lower(${branches.code}) = ${body.code.toLowerCase()}`, sql`${branches.id} <> ${id}`));
      if (dup.length) throw conflict('Another branch already uses this code.');
      const [after] = await tx.update(branches).set(body).where(and(eq(branches.tenantId, a.tenantId), eq(branches.id, id))).returning();
      if (body.managerUserId) {
        await tx.insert(userBranchAccess).values({ tenantId: a.tenantId, userId: body.managerUserId, branchId: id }).onConflictDoNothing();
      }
      await audit(tx, req, { action: 'branch.update', entityType: 'branch', entityId: id, summary: `Updated branch ${after.name}`, before, after });
      return after;
    });
  });

  app.delete('/:id', { preHandler: [requirePermission(P.branches.delete)] }, async (req) => {
    const a = userCtx(req);
    if (!a.allBranches) throw forbidden('Only company-wide users can delete branches.');
    const id = idParam((req.params as any).id, 'Branch');
    return withTenant(a.tenantId, async (tx) => {
      const b = await getBranch(tx, a, id);
      const [{ n }] = await tx.select({ n: count() }).from(branches).where(and(eq(branches.tenantId, a.tenantId), isNull(branches.deletedAt)));
      if (n <= 1) throw badRequest('A company needs at least one branch.');
      // Soft delete; access rows are removed so nobody can switch to it.
      await tx.update(branches).set({ deletedAt: new Date(), status: 'inactive' }).where(eq(branches.id, id));
      await tx.delete(userBranchAccess).where(eq(userBranchAccess.branchId, id));
      await audit(tx, req, { action: 'branch.delete', entityType: 'branch', entityId: id, summary: `Deleted branch ${b.name}`, before: b });
      return { ok: true };
    });
  });
}
