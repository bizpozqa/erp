/** A company's view of its own subscription. Changes are made by the platform (no payment gateway yet). */
import { MODULES, P } from '@biz/shared';
import { and, count, desc, eq, isNull } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { currentSubscription } from '../../core/access';
import { schema, withTenant } from '../../core/db';
import { requirePermission, userCtx } from '../../plugins/guards';

const { subscriptionPlans, planModules, subscriptions, branches, users } = schema;

export default async function subscriptionRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: [requirePermission(P.subscription.view)] }, async (req) => {
    const a = userCtx(req);
    return withTenant(a.tenantId, async (tx) => {
      const sub = await currentSubscription(tx, a.tenantId);
      const [plan] = sub ? await tx.select().from(subscriptionPlans).where(eq(subscriptionPlans.id, sub.planId)) : [];
      const mods = plan ? (await tx.select().from(planModules).where(eq(planModules.planId, plan.id))).map((m) => m.moduleKey) : [];
      const [{ b }] = await tx.select({ b: count() }).from(branches).where(and(eq(branches.tenantId, a.tenantId), isNull(branches.deletedAt)));
      const [{ u }] = await tx.select({ u: count() }).from(users).where(and(eq(users.tenantId, a.tenantId), isNull(users.deletedAt)));
      const history = await tx
        .select({ id: subscriptions.id, status: subscriptions.status, billingCycle: subscriptions.billingCycle, start: subscriptions.currentPeriodStart, end: subscriptions.currentPeriodEnd, planName: subscriptionPlans.name, isCurrent: subscriptions.isCurrent, createdAt: subscriptions.createdAt })
        .from(subscriptions)
        .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, subscriptions.planId))
        .where(eq(subscriptions.tenantId, a.tenantId))
        .orderBy(desc(subscriptions.createdAt));
      return {
        status: a.subscriptionStatus,
        subscription: sub,
        plan: plan ?? null,
        modules: MODULES.filter((m) => mods.includes(m.key)).map((m) => ({ key: m.key, name: m.name, icon: m.icon, placeholder: !!m.placeholder })),
        usage: { branches: b, users: u },
        history,
      };
    });
  });
}
