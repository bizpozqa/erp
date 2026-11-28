/** Companies / tenants: list, create, view, edit, activate / deactivate / suspend. */
import { PLATFORM_PERMISSIONS as PP, companyProfileSchema, createTenantSchema, paginationQuery, tenantStatusSchema } from '@biz/shared';
import { and, asc, count, desc, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { currentSubscription } from '../../core/access';
import { audit } from '../../core/audit';
import { schema, withSystem } from '../../core/db';
import { conflict, notFound } from '../../core/errors';
import { effectiveSubscriptionStatus } from '../../core/subscription-state';
import { idParam, parse } from '../../core/validate';
import { requirePlatformPermission } from '../../plugins/guards';
import { revokeTenantSessions } from '../auth/session.service';
import { presentUser } from '../users/users.service';
import { provisionTenant } from './provisioning';

const { tenants, subscriptions, subscriptionPlans, users, branches } = schema;

export default async function platformTenants(app: FastifyInstance) {
  app.get('/', { preHandler: [requirePlatformPermission(PP.tenantsView)] }, async (req) => {
    const q = parse(paginationQuery, req.query);
    return withSystem(async (tx) => {
      const where = and(
        isNull(tenants.deletedAt),
        q.search ? or(ilike(tenants.name, `%${q.search}%`), ilike(tenants.code, `%${q.search}%`), ilike(tenants.email, `%${q.search}%`)) : undefined,
        q.status ? eq(tenants.status, q.status) : undefined,
      );
      const rows = await tx
        .select({
          tenant: tenants, sub: subscriptions, planName: subscriptionPlans.name,
          userCount: sql<number>`(select count(*)::int from users u where u.tenant_id = ${tenants.id} and u.deleted_at is null)`,
          branchCount: sql<number>`(select count(*)::int from branches b where b.tenant_id = ${tenants.id} and b.deleted_at is null)`,
        })
        .from(tenants)
        .leftJoin(subscriptions, and(eq(subscriptions.tenantId, tenants.id), eq(subscriptions.isCurrent, true)))
        .leftJoin(subscriptionPlans, eq(subscriptionPlans.id, subscriptions.planId))
        .where(where)
        .orderBy(asc(tenants.name))
        .limit(q.pageSize)
        .offset((q.page - 1) * q.pageSize);
      const [{ total }] = await tx.select({ total: count() }).from(tenants).where(where);
      return {
        items: rows.map((r) => ({
          ...r.tenant, planName: r.planName, userCount: r.userCount, branchCount: r.branchCount,
          subscriptionStatus: effectiveSubscriptionStatus(r.sub), subscriptionEnd: r.sub ? (r.sub.status === 'trial' ? r.sub.trialEndsAt : r.sub.currentPeriodEnd) : null,
        })),
        total, page: q.page, pageSize: q.pageSize,
      };
    });
  });

  app.post('/', { preHandler: [requirePlatformPermission(PP.tenantsManage)] }, async (req, reply) => {
    const body = parse(createTenantSchema, req.body);
    const result = await withSystem(async (tx) => {
      const dup = await tx.select({ id: tenants.id }).from(tenants).where(and(isNull(tenants.deletedAt), sql`lower(${tenants.code}) = ${body.code.toLowerCase()}`));
      if (dup.length) throw conflict('Another company already uses this code.');
      const r = await provisionTenant(tx, body);
      await audit(tx, req, { action: 'tenant.create', entityType: 'tenant', entityId: r.tenant.id, summary: `Created company ${r.tenant.name}`, tenantId: r.tenant.id, after: r.tenant });
      return r.tenant;
    });
    reply.status(201);
    return result;
  });

  app.get('/:id', { preHandler: [requirePlatformPermission(PP.tenantsView)] }, async (req) => {
    const id = idParam((req.params as any).id, 'Company');
    return withSystem(async (tx) => {
      const [t] = await tx.select().from(tenants).where(and(eq(tenants.id, id), isNull(tenants.deletedAt)));
      if (!t) throw notFound('Company');
      const sub = await currentSubscription(tx, id);
      const [plan] = sub ? await tx.select().from(subscriptionPlans).where(eq(subscriptionPlans.id, sub.planId)) : [];
      const userRows = await tx.select().from(users).where(and(eq(users.tenantId, id), isNull(users.deletedAt))).orderBy(desc(users.isOwner), asc(users.fullName));
      const branchRows = await tx.select().from(branches).where(and(eq(branches.tenantId, id), isNull(branches.deletedAt))).orderBy(asc(branches.name));
      return {
        ...t,
        subscription: sub ? { ...sub, effectiveStatus: effectiveSubscriptionStatus(sub), plan } : null,
        users: userRows.map(presentUser),
        branches: branchRows,
      };
    });
  });

  app.put('/:id', { preHandler: [requirePlatformPermission(PP.tenantsManage)] }, async (req) => {
    const id = idParam((req.params as any).id, 'Company');
    const body = parse(companyProfileSchema, req.body);
    return withSystem(async (tx) => {
      const [before] = await tx.select().from(tenants).where(and(eq(tenants.id, id), isNull(tenants.deletedAt)));
      if (!before) throw notFound('Company');
      const [after] = await tx.update(tenants).set(body).where(eq(tenants.id, id)).returning();
      await audit(tx, req, { action: 'tenant.update', entityType: 'tenant', entityId: id, tenantId: id, summary: `Updated company ${after.name}`, before, after });
      return after;
    });
  });

  app.patch('/:id/status', { preHandler: [requirePlatformPermission(PP.tenantsStatus)] }, async (req) => {
    const id = idParam((req.params as any).id, 'Company');
    const body = parse(tenantStatusSchema, req.body);
    return withSystem(async (tx) => {
      const [before] = await tx.select().from(tenants).where(and(eq(tenants.id, id), isNull(tenants.deletedAt)));
      if (!before) throw notFound('Company');
      const [after] = await tx.update(tenants).set({ status: body.status, statusReason: body.reason }).where(eq(tenants.id, id)).returning();
      // Anyone signed in to a company that is no longer active is signed out immediately.
      if (body.status !== 'active') await revokeTenantSessions(tx, id);
      await audit(tx, req, {
        action: `tenant.${body.status === 'active' ? 'activate' : body.status === 'suspended' ? 'suspend' : 'deactivate'}`,
        entityType: 'tenant', entityId: id, tenantId: id, summary: `Set company ${after.name} to ${body.status}`,
        before: { status: before.status }, after: { status: body.status, reason: body.reason },
      });
      return after;
    });
  });
}
