/** Module overview and configuration for a company. */
import { CORE_MODULE_KEY, MODULES, P, getModule, moduleConfigSchema } from '@biz/shared';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { currentSubscription, platformActiveModules } from '../../core/access';
import { audit } from '../../core/audit';
import { schema, withTenant } from '../../core/db';
import { badRequest, forbidden, notFound } from '../../core/errors';
import { parse } from '../../core/validate';
import { requirePermission, requireUser, userCtx } from '../../plugins/guards';

const { tenantModules, planModules, branchModules, branches } = schema;

export default async function moduleRoutes(app: FastifyInstance) {
  // Open to every company user: the Apps page is shown to all roles by default.
  app.get('/', { preHandler: [requireUser] }, async (req) => {
    const a = userCtx(req);
    return withTenant(a.tenantId, async (tx) => {
      const sub = await currentSubscription(tx, a.tenantId);
      const inPlan = new Set(sub ? (await tx.select().from(planModules).where(eq(planModules.planId, sub.planId))).map((r) => r.moduleKey) : []);
      const tm = await tx.select().from(tenantModules).where(eq(tenantModules.tenantId, a.tenantId));
      const bm = await tx.select().from(branchModules).where(eq(branchModules.tenantId, a.tenantId));
      // Companies only see the apps a platform admin has activated on the admin Apps page.
      const active = await platformActiveModules(tx);
      return {
        items: MODULES.filter((m) => active.has(m.key)).map((m) => {
          const t = tm.find((x) => x.moduleKey === m.key);
          return {
            key: m.key, name: m.name, icon: m.icon, description: m.description, category: m.category, status: m.status,
            version: m.version, placeholder: !!m.placeholder, branchScoped: m.branchScoped, tenantAvailable: m.tenantAvailable,
            permissionCount: m.permissions.length,
            includedInPlan: m.key === CORE_MODULE_KEY || inPlan.has(m.key),
            enabled: m.key === CORE_MODULE_KEY || a.enabledModules.has(m.key),
            tenantEnabled: m.key === CORE_MODULE_KEY || !!t?.enabled,
            restrictToBranches: !!t?.restrictToBranches,
            branchIds: bm.filter((b) => b.moduleKey === m.key && b.enabled).map((b) => b.branchId),
          };
        }),
      };
    });
  });

  app.put('/:key', { preHandler: [requirePermission(P.modules.configure)] }, async (req) => {
    const a = userCtx(req);
    const key = String((req.params as any).key);
    const m = getModule(key);
    if (!m) throw notFound('Module');
    if (m.key === CORE_MODULE_KEY) throw badRequest('The core platform cannot be turned off.');
    if (!a.allBranches) throw forbidden('Only company-wide users can configure modules.');
    const body = parse(moduleConfigSchema, req.body);
    return withTenant(a.tenantId, async (tx) => {
      if (body.enabled) {
        if (!m.tenantAvailable) throw badRequest(`${m.name} is not available yet.`);
        if (!(await platformActiveModules(tx)).has(key)) throw badRequest(`${m.name} is not available yet.`);
        const sub = await currentSubscription(tx, a.tenantId);
        const ok = sub && (await tx.select().from(planModules).where(and(eq(planModules.planId, sub.planId), eq(planModules.moduleKey, key)))).length;
        if (!ok) throw forbidden(`${m.name} is not included in your plan.`);
      }
      const restrict = !!body.branchIds && m.branchScoped;
      await tx
        .insert(tenantModules)
        .values({ tenantId: a.tenantId, moduleKey: key, enabled: body.enabled, restrictToBranches: restrict })
        .onConflictDoUpdate({ target: [tenantModules.tenantId, tenantModules.moduleKey], set: { enabled: body.enabled, restrictToBranches: restrict, updatedAt: new Date() } });
      if (m.branchScoped) {
        await tx.delete(branchModules).where(and(eq(branchModules.tenantId, a.tenantId), eq(branchModules.moduleKey, key)));
        if (restrict && body.branchIds!.length) {
          const valid = await tx.select({ id: branches.id }).from(branches).where(and(eq(branches.tenantId, a.tenantId), inArray(branches.id, body.branchIds!), isNull(branches.deletedAt)));
          if (valid.length !== new Set(body.branchIds).size) throw badRequest('One or more branches are invalid.');
          await tx.insert(branchModules).values(valid.map((b) => ({ tenantId: a.tenantId, branchId: b.id, moduleKey: key, enabled: true })));
        }
      }
      await audit(tx, req, { action: body.enabled ? 'module.enable' : 'module.disable', entityType: 'module', entityId: key, summary: `${body.enabled ? 'Enabled' : 'Disabled'} module ${m.name}`, after: body });
      return { ok: true };
    });
  });
}
