/** Company profile of the signed-in user's tenant. The tenant ID is taken from the session. */
import { P, companyProfileSchema } from '@biz/shared';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { currentSubscription } from '../../core/access';
import { audit } from '../../core/audit';
import { schema, withTenant } from '../../core/db';
import { notFound } from '../../core/errors';
import { saveImage } from '../../core/uploads';
import { parse } from '../../core/validate';
import { requirePermission, userCtx } from '../../plugins/guards';

const { tenants, subscriptionPlans } = schema;

function present(t: typeof tenants.$inferSelect) {
  const { deletedAt, ...rest } = t;
  return rest;
}

export default async function companyRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: [requirePermission(P.company.view)] }, async (req) => {
    const a = userCtx(req);
    return withTenant(a.tenantId, async (tx) => {
      const [t] = await tx.select().from(tenants).where(eq(tenants.id, a.tenantId));
      if (!t) throw notFound('Company');
      const sub = await currentSubscription(tx, a.tenantId);
      const [plan] = sub ? await tx.select().from(subscriptionPlans).where(eq(subscriptionPlans.id, sub.planId)) : [];
      return {
        ...present(t),
        subscription: sub
          ? { planName: plan?.name ?? null, status: a.subscriptionStatus, expiresAt: sub.status === 'trial' ? sub.trialEndsAt : sub.currentPeriodEnd }
          : null,
      };
    });
  });

  app.put('/', { preHandler: [requirePermission(P.company.edit)] }, async (req) => {
    const a = userCtx(req);
    const body = parse(companyProfileSchema, req.body);
    return withTenant(a.tenantId, async (tx) => {
      const [before] = await tx.select().from(tenants).where(eq(tenants.id, a.tenantId));
      const [after] = await tx.update(tenants).set(body).where(eq(tenants.id, a.tenantId)).returning();
      await audit(tx, req, { action: 'company.update', entityType: 'tenant', entityId: a.tenantId, summary: 'Updated company profile', before, after });
      return present(after);
    });
  });

  app.post('/logo', { preHandler: [requirePermission(P.company.edit)] }, async (req) => {
    const a = userCtx(req);
    const url = await saveImage(await req.file());
    return withTenant(a.tenantId, async (tx) => {
      await tx.update(tenants).set({ logoUrl: url }).where(eq(tenants.id, a.tenantId));
      await audit(tx, req, { action: 'company.logo', entityType: 'tenant', entityId: a.tenantId, summary: 'Changed company logo' });
      return { logoUrl: url };
    });
  });
}
