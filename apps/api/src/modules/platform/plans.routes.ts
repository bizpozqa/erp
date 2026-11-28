/** Plans & packages. */
import { PLATFORM_PERMISSIONS as PP, MODULES, planSchema } from '@biz/shared';
import { asc, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { audit } from '../../core/audit';
import { schema, withSystem, type Tx } from '../../core/db';
import { badRequest, conflict, notFound } from '../../core/errors';
import { idParam, parse } from '../../core/validate';
import { requirePlatformPermission } from '../../plugins/guards';

const { subscriptionPlans, planModules } = schema;

async function setModules(tx: Tx, planId: string, keys: string[]) {
  const valid = new Set(MODULES.filter((m) => m.key !== 'core').map((m) => m.key));
  if (keys.some((k) => !valid.has(k))) throw badRequest('Unknown module in the list.');
  await tx.delete(planModules).where(eq(planModules.planId, planId));
  const uniq = [...new Set(keys)];
  if (uniq.length) await tx.insert(planModules).values(uniq.map((moduleKey) => ({ planId, moduleKey })));
}

export default async function platformPlans(app: FastifyInstance) {
  app.get('/', { preHandler: [requirePlatformPermission(PP.plansView)] }, async () =>
    withSystem(async (tx) => {
      const plans = await tx
        .select({ plan: subscriptionPlans, tenantCount: sql<number>`(select count(*)::int from subscriptions s where s.plan_id = ${subscriptionPlans.id} and s.is_current)` })
        .from(subscriptionPlans)
        .orderBy(asc(subscriptionPlans.sortOrder), asc(subscriptionPlans.monthlyPrice));
      const mods = await tx.select().from(planModules);
      return {
        items: plans.map(({ plan, tenantCount }) => ({ ...plan, tenantCount, moduleKeys: mods.filter((m) => m.planId === plan.id).map((m) => m.moduleKey) })),
        availableModules: MODULES.filter((m) => m.key !== 'core').map((m) => ({ key: m.key, name: m.name, status: m.status })),
      };
    }),
  );

  const save = (id: string | null) => async (req: any) => {
    const body = parse(planSchema, req.body);
    const { moduleKeys, ...fields } = body;
    const values = { ...fields, code: fields.code.toUpperCase(), monthlyPrice: String(fields.monthlyPrice), annualPrice: String(fields.annualPrice) };
    return withSystem(async (tx) => {
      const dup = await tx.select({ id: subscriptionPlans.id }).from(subscriptionPlans).where(eq(subscriptionPlans.code, values.code));
      if (dup.some((d) => d.id !== id)) throw conflict('Another plan already uses this code.');
      let plan;
      if (id) {
        const [before] = await tx.select().from(subscriptionPlans).where(eq(subscriptionPlans.id, id));
        if (!before) throw notFound('Plan');
        [plan] = await tx.update(subscriptionPlans).set(values).where(eq(subscriptionPlans.id, id)).returning();
        await audit(tx, req, { action: 'plan.update', entityType: 'plan', entityId: id, summary: `Updated plan ${plan.name}`, before, after: plan });
      } else {
        [plan] = await tx.insert(subscriptionPlans).values(values).returning();
        await audit(tx, req, { action: 'plan.create', entityType: 'plan', entityId: plan.id, summary: `Created plan ${plan.name}`, after: plan });
      }
      await setModules(tx, plan.id, moduleKeys);
      return { ...plan, moduleKeys };
    });
  };
  app.post('/', { preHandler: [requirePlatformPermission(PP.plansManage)] }, save(null));
  app.put('/:id', { preHandler: [requirePlatformPermission(PP.plansManage)] }, (req) => save(idParam((req.params as any).id, 'Plan'))(req));
}
