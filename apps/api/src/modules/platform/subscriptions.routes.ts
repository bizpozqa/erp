/**
 * Tenant subscriptions. Changing a subscription closes the current row and opens a new one,
 * so the history is kept. Ready for a future payment gateway to call the same service.
 */
import { PLATFORM_PERMISSIONS as PP, paginationQuery, subscriptionUpdateSchema, getModule } from '@biz/shared';
import { and, asc, desc, eq, ilike, isNull, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { audit } from '../../core/audit';
import { schema, withSystem } from '../../core/db';
import { notFound } from '../../core/errors';
import { effectiveSubscriptionStatus } from '../../core/subscription-state';
import { idParam, parse } from '../../core/validate';
import { requirePlatformPermission } from '../../plugins/guards';

const { subscriptions, subscriptionPlans, tenants, planModules, tenantModules } = schema;

export default async function platformSubscriptions(app: FastifyInstance) {
  app.get('/', { preHandler: [requirePlatformPermission(PP.subscriptionsView)] }, async (req) => {
    const q = parse(paginationQuery, req.query);
    return withSystem(async (tx) => {
      const rows = await tx
        .select({ sub: subscriptions, tenantName: tenants.name, tenantCode: tenants.code, tenantStatus: tenants.status, planName: subscriptionPlans.name })
        .from(subscriptions)
        .innerJoin(tenants, eq(tenants.id, subscriptions.tenantId))
        .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, subscriptions.planId))
        .where(and(eq(subscriptions.isCurrent, true), isNull(tenants.deletedAt), q.search ? or(ilike(tenants.name, `%${q.search}%`), ilike(tenants.code, `%${q.search}%`)) : undefined))
        .orderBy(asc(subscriptions.currentPeriodEnd));
      const items = rows
        .map((r) => ({ ...r.sub, tenantName: r.tenantName, tenantCode: r.tenantCode, tenantStatus: r.tenantStatus, planName: r.planName, effectiveStatus: effectiveSubscriptionStatus(r.sub) }))
        .filter((r) => !q.status || r.effectiveStatus === q.status);
      return { items: items.slice((q.page - 1) * q.pageSize, q.page * q.pageSize), total: items.length, page: q.page, pageSize: q.pageSize };
    });
  });

  app.get('/tenant/:tenantId', { preHandler: [requirePlatformPermission(PP.subscriptionsView)] }, async (req) => {
    const tenantId = idParam((req.params as any).tenantId, 'Company');
    return withSystem(async (tx) => ({
      items: await tx
        .select({ sub: subscriptions, planName: subscriptionPlans.name })
        .from(subscriptions)
        .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, subscriptions.planId))
        .where(eq(subscriptions.tenantId, tenantId))
        .orderBy(desc(subscriptions.createdAt))
        .then((r) => r.map((x) => ({ ...x.sub, planName: x.planName }))),
    }));
  });

  app.put('/tenant/:tenantId', { preHandler: [requirePlatformPermission(PP.subscriptionsManage)] }, async (req) => {
    const tenantId = idParam((req.params as any).tenantId, 'Company');
    const body = parse(subscriptionUpdateSchema, req.body);
    return withSystem(async (tx) => {
      const [t] = await tx.select().from(tenants).where(and(eq(tenants.id, tenantId), isNull(tenants.deletedAt)));
      if (!t) throw notFound('Company');
      const [plan] = await tx.select().from(subscriptionPlans).where(eq(subscriptionPlans.id, body.planId));
      if (!plan) throw notFound('Plan');
      const [before] = await tx.select().from(subscriptions).where(and(eq(subscriptions.tenantId, tenantId), eq(subscriptions.isCurrent, true)));
      await tx.update(subscriptions).set({ isCurrent: false }).where(and(eq(subscriptions.tenantId, tenantId), eq(subscriptions.isCurrent, true)));
      const end = new Date(`${body.currentPeriodEnd}T23:59:59Z`);
      const [after] = await tx
        .insert(subscriptions)
        .values({
          tenantId, planId: plan.id, status: body.status, billingCycle: body.billingCycle, notes: body.notes,
          trialEndsAt: body.status === 'trial' ? end : null, currentPeriodStart: new Date(), currentPeriodEnd: end,
          cancelledAt: body.status === 'cancelled' ? new Date() : null,
        })
        .returning();
      // Make sure every module of the new plan has a tenant switch (enabled by default).
      const mods = await tx.select().from(planModules).where(eq(planModules.planId, plan.id));
      if (mods.length) await tx.insert(tenantModules).values(mods.map((m) => ({ tenantId, moduleKey: m.moduleKey, enabled: !getModule(m.moduleKey)?.optIn }))).onConflictDoNothing();
      await audit(tx, req, {
        action: 'subscription.update', entityType: 'subscription', entityId: after.id, tenantId,
        summary: `Set ${t.name} subscription to ${plan.name} (${body.status})`,
        before: before ? { planId: before.planId, status: before.status, end: before.currentPeriodEnd } : null,
        after: { planId: plan.id, status: body.status, end },
      });
      return after;
    });
  });
}
