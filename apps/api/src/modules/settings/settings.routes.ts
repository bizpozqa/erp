/** Company settings: general, localization, security. */
import { P, generalSettingsSchema, localizationSettingsSchema, securitySettingsSchema } from '@biz/shared';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { audit } from '../../core/audit';
import { schema, withTenant } from '../../core/db';
import { parse } from '../../core/validate';
import { requirePermission, userCtx } from '../../plugins/guards';

const { tenantSettings, tenants } = schema;

async function load(tenantId: string) {
  return withTenant(tenantId, async (tx) => {
    const [s] = await tx.select().from(tenantSettings).where(eq(tenantSettings.tenantId, tenantId));
    if (s) return s;
    const [created] = await tx.insert(tenantSettings).values({ tenantId }).returning();
    return created;
  });
}

export default async function settingsRoutes(app: FastifyInstance) {
  app.get('/general', { preHandler: [requirePermission(P.settingsGeneral.view)] }, async (req) => {
    const s = await load(userCtx(req).tenantId);
    return { dateFormat: s.dateFormat, timeFormat: s.timeFormat, weekStart: s.weekStart, defaultPageSize: s.defaultPageSize, tipDefault: s.tipDefault };
  });
  app.put('/general', { preHandler: [requirePermission(P.settingsGeneral.edit)] }, async (req) => {
    const a = userCtx(req);
    const body = parse(generalSettingsSchema, req.body);
    const before = await load(a.tenantId);
    return withTenant(a.tenantId, async (tx) => {
      await tx.update(tenantSettings).set(body).where(eq(tenantSettings.tenantId, a.tenantId));
      await audit(tx, req, { action: 'settings.general', entityType: 'settings', entityId: 'general', summary: 'Updated general settings', before: pick(before, body), after: body });
      return body;
    });
  });

  app.get('/localization', { preHandler: [requirePermission(P.settingsLocalization.view)] }, async (req) => {
    const a = userCtx(req);
    const s = await load(a.tenantId);
    const [t] = await withTenant(a.tenantId, (tx) => tx.select().from(tenants).where(eq(tenants.id, a.tenantId)));
    return { language: s.language, numberFormat: s.numberFormat, currency: t.currency, timezone: t.timezone, country: t.country };
  });
  app.put('/localization', { preHandler: [requirePermission(P.settingsLocalization.edit)] }, async (req) => {
    const a = userCtx(req);
    const body = parse(localizationSettingsSchema, req.body);
    return withTenant(a.tenantId, async (tx) => {
      const [s] = await tx.select().from(tenantSettings).where(eq(tenantSettings.tenantId, a.tenantId));
      const [t] = await tx.select().from(tenants).where(eq(tenants.id, a.tenantId));
      await tx.update(tenantSettings).set({ language: body.language, numberFormat: body.numberFormat }).where(eq(tenantSettings.tenantId, a.tenantId));
      await tx.update(tenants).set({ currency: body.currency, timezone: body.timezone, country: body.country }).where(eq(tenants.id, a.tenantId));
      await audit(tx, req, {
        action: 'settings.localization', entityType: 'settings', entityId: 'localization', summary: 'Updated localization',
        before: { language: s?.language, numberFormat: s?.numberFormat, currency: t.currency, timezone: t.timezone, country: t.country }, after: body,
      });
      return body;
    });
  });

  app.get('/security', { preHandler: [requirePermission(P.settingsSecurity.view)] }, async (req) => {
    const s = await load(userCtx(req).tenantId);
    return {
      passwordMinLength: s.passwordMinLength, passwordRequireMixed: s.passwordRequireMixed,
      sessionTimeoutMinutes: s.sessionTimeoutMinutes, maxLoginAttempts: s.maxLoginAttempts, lockoutMinutes: s.lockoutMinutes,
    };
  });
  app.put('/security', { preHandler: [requirePermission(P.settingsSecurity.edit)] }, async (req) => {
    const a = userCtx(req);
    const body = parse(securitySettingsSchema, req.body);
    const before = await load(a.tenantId);
    return withTenant(a.tenantId, async (tx) => {
      await tx.update(tenantSettings).set(body).where(eq(tenantSettings.tenantId, a.tenantId));
      await audit(tx, req, { action: 'settings.security', entityType: 'settings', entityId: 'security', summary: 'Updated security settings', before: pick(before, body), after: body });
      return body;
    });
  });
}

function pick(obj: Record<string, any>, keysOf: Record<string, unknown>) {
  return Object.fromEntries(Object.keys(keysOf).map((k) => [k, obj[k]]));
}
