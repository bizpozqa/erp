/**
 * Apps: the platform admin's catalogue of every app (module) the platform knows about.
 * Activating an app makes it appear on every company's Apps page, where store admins can
 * then switch it on (subject to their plan). Deactivating hides it and turns it off for all.
 */
import { CORE_MODULE_KEY, MODULES, PLATFORM_PERMISSIONS as PP, getModule } from '@biz/shared';
import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../../core/audit';
import { schema, withSystem } from '../../core/db';
import { badRequest, notFound } from '../../core/errors';
import { parse } from '../../core/validate';
import { requirePlatformPermission } from '../../plugins/guards';

const { modules, planModules, tenantModules } = schema;

const activeSchema = z.object({ active: z.boolean() });

export default async function platformApps(app: FastifyInstance) {
  app.get('/', { preHandler: [requirePlatformPermission(PP.appsView)] }, async () =>
    withSystem(async (tx) => {
      const rows = await tx.select({ key: modules.key, active: modules.platformActive }).from(modules);
      const plans = await tx.select({ key: planModules.moduleKey, n: sql<number>`count(*)::int` }).from(planModules).groupBy(planModules.moduleKey);
      const companies = await tx
        .select({ key: tenantModules.moduleKey, n: sql<number>`count(*)::int` })
        .from(tenantModules)
        .where(eq(tenantModules.enabled, true))
        .groupBy(tenantModules.moduleKey);
      const count = (list: { key: string; n: number }[], key: string) => list.find((r) => r.key === key)?.n ?? 0;
      return {
        items: MODULES.map((m) => ({
          key: m.key,
          name: m.name,
          icon: m.icon,
          description: m.description,
          category: m.category,
          status: m.status,
          version: m.version,
          placeholder: !!m.placeholder,
          core: m.key === CORE_MODULE_KEY,
          active: m.key === CORE_MODULE_KEY || !!rows.find((r) => r.key === m.key)?.active,
          planCount: count(plans, m.key),
          companyCount: count(companies, m.key),
        })),
      };
    }),
  );

  app.put('/:key', { preHandler: [requirePlatformPermission(PP.appsManage)] }, async (req) => {
    const key = String((req.params as any).key);
    const m = getModule(key);
    if (!m) throw notFound('App');
    if (m.key === CORE_MODULE_KEY) throw badRequest('The core platform is always active.');
    const { active } = parse(activeSchema, req.body);
    return withSystem(async (tx) => {
      const [before] = await tx.select({ active: modules.platformActive }).from(modules).where(eq(modules.key, key));
      if (!before) throw notFound('App');
      await tx.update(modules).set({ platformActive: active, updatedAt: new Date() }).where(eq(modules.key, key));
      await audit(tx, req, {
        action: active ? 'app.activate' : 'app.deactivate',
        entityType: 'module',
        entityId: key,
        summary: `${active ? 'Activated' : 'Deactivated'} app ${m.name}`,
        before,
        after: { active },
      });
      return { ok: true, active };
    });
  });
}
