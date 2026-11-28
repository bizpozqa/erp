/** Platform-wide settings stored as key/value pairs. */
import { PLATFORM_PERMISSIONS as PP, platformSettingsSchema } from '@biz/shared';
import type { FastifyInstance } from 'fastify';
import { audit } from '../../core/audit';
import { schema, withSystem } from '../../core/db';
import { parse } from '../../core/validate';
import { requirePlatformPermission } from '../../plugins/guards';

export const PLATFORM_DEFAULTS = {
  platformName: 'Biz ERP',
  supportEmail: 'support@example.com',
  supportPhone: null as string | null,
  defaultTrialDays: 14,
  allowSelfSignup: false,
  maintenanceMessage: null as string | null,
};

export default async function platformSettings(app: FastifyInstance) {
  app.get('/', { preHandler: [requirePlatformPermission(PP.settingsView)] }, async () =>
    withSystem(async (tx) => {
      const rows = await tx.select().from(schema.platformSettings);
      return { ...PLATFORM_DEFAULTS, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) };
    }),
  );
  app.put('/', { preHandler: [requirePlatformPermission(PP.settingsEdit)] }, async (req) => {
    const body = parse(platformSettingsSchema, req.body);
    return withSystem(async (tx) => {
      const rows = await tx.select().from(schema.platformSettings);
      const before = { ...PLATFORM_DEFAULTS, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) };
      for (const [key, value] of Object.entries(body)) {
        await tx.insert(schema.platformSettings).values({ key, value: value as never }).onConflictDoUpdate({ target: schema.platformSettings.key, set: { value: value as never, updatedAt: new Date() } });
      }
      await audit(tx, req, { action: 'platform.settings', entityType: 'platform_settings', summary: 'Updated platform settings', before, after: body, tenantId: null });
      return body;
    });
  });
}
